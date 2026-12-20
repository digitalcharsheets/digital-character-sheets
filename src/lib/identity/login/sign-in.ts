import { logFailure } from '@/lib/log';
import { withDataLock } from '@/lib/storage';

import { isLoginReserved } from '../../account-reservations';
import { normalizeLogin } from '../../ids';
import { getMailRuntimeConfig } from '../../mail';
import {
  hashPasswordAsync,
  verifyPasswordAsync,
} from '../../security/password';
import { availableSecondFactors } from '../../security/second-factors';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  resolveLogin,
} from '../../user-index';
import {
  readStoredUser,
  writeStoredUser,
  type StoredUser,
} from '../../user-schema';
import { getStoredUser } from '../account/profile';
import {
  persistNewAccount,
  touchLastLogin,
  type AuthResult,
} from '../internal';
import { verifyTotpForLogin } from '../second-factor/totp';
import { toLocalUser } from '../sessions/snapshot';

/**
 * Вход по паролю: поиск аккаунта, проверка пароля, блокировки и второго
 * фактора, миграция устаревшего хэша.
 *
 * Сессия здесь не создаётся: роут решает, выпускать cookie сразу или выдать
 * challenge на вторую ступень.
 */

export interface AuthenticateOptions {
  /**
   * `false` — режим «только вход»: свободный логин НЕ создаёт аккаунт, а
   * возвращает `reason: 'no_account'`. Так работает POST /api/auth; отдельная
   * регистрация — POST /api/auth/register.
   *
   * По умолчанию `true`, чтобы внутренние сценарии (миграция, тесты,
   * скрипты) могли по-прежнему создавать аккаунт первым входом.
   */
  allowRegistration?: boolean;
  /** Код TOTP или backup-код; проверяется только при включённом TOTP. */
  totpCode?: string;
}

/**
 * Перезаписать устаревший хэш пароля (sha256 → scrypt). Вызывается только
 * после успешной проверки, поэтому пароль уже известен.
 *
 * `locked` — вызывающий уже держит `withDataLock` (вход по «протухшему»
 * индексу рождается внутри лока): вложенный лок — это взаимоблокировка.
 */
async function rehashPassword(
  stored: StoredUser,
  password: string,
  options: { locked: boolean },
): Promise<StoredUser> {
  const write = async (): Promise<StoredUser> => {
    const fresh = (await readStoredUser(stored.uid)) ?? stored;
    // Пока проверялся пароль, его могли сменить: перезаписываем только если
    // на диске всё ещё старый хэш от этого же пароля.
    if (!(await verifyPasswordAsync(fresh.passwordHash, password)).needsRehash)
      return fresh;
    const updated: StoredUser = {
      ...fresh,
      passwordHash: await hashPasswordAsync(password),
      updatedAt: new Date().toISOString(),
    };
    await writeStoredUser(stored.uid, updated);
    return updated;
  };

  try {
    return options.locked ? await write() : await withDataLock(write);
  } catch (e) {
    // Вход не должен падать из-за оптимизации хранения: следующий вход
    // попробует миграцию снова.
    logFailure('auth.password_hash.migration.failed', e, {
      uid: stored.uid,
    });
    return stored;
  }
}

async function authenticateExisting(
  uid: string,
  password: string,
  options: { locked?: boolean; totpCode?: string } = {},
): Promise<AuthResult> {
  let stored = await getStoredUser(uid);
  if (!stored) {
    // Индекс мог устареть (например, каталог удалили руками) — пересобираем.
    await rebuildLoginIndex();
    stored = await getStoredUser(uid);
  }
  if (!stored) {
    return {
      success: false,
      error: 'Failed to read user data.',
      reason: 'no_account',
    };
  }

  const check = await verifyPasswordAsync(stored.passwordHash, password);
  if (!check.valid) {
    return {
      success: false,
      error: 'Incorrect password.',
      reason: 'invalid_password',
    };
  }
  // Блокировку проверяем после пароля: иначе по ответу можно было бы узнать,
  // что аккаунт существует, не зная его пароля.
  if (stored.isBlocked) {
    return {
      success: false,
      error: 'This account is blocked by an administrator.',
      reason: 'blocked',
    };
  }
  /*
    Второй фактор проверяется только после верного пароля: иначе и сам ответ,
    и список способов выдавали бы существование аккаунта.

    Сессия здесь не создаётся. Вход двухступенчатый: роут выпускает короткий
    challenge, а способ и код проверяет `verifySecondFactor`. Исключение —
    старый клиент, который присылает TOTP-код сразу с паролем: он проходит
    в один шаг, пока TOTP доступен.
  */
  const methods = availableSecondFactors(stored, getMailRuntimeConfig());
  /*
    Второй фактор настроен, но ни один способ сейчас не работает (ключ TOTP
    пропал, почта выключена, адрес не подтверждён). Пароль в одиночку вход не
    открывает: молчаливое понижение до «только пароль» — это обход второго
    фактора, а не удобство. Восстановление доступа остаётся по фразе.
  */
  if (methods.length === 0) {
    if (stored.totp?.enabledAt) {
      return {
        success: false,
        error: 'Two-factor authentication is temporarily unavailable.',
        reason: 'totp_unavailable',
      };
    }
    if (stored.emailOtpEnabled) {
      return {
        success: false,
        error:
          'Sign-in by email is unavailable. Use your recovery phrase to restore access.',
        reason: 'method_unavailable',
      };
    }
  }
  if (methods.length > 0) {
    const inlineCode = (options.totpCode ?? '').trim();
    if (inlineCode && methods.includes('totp')) {
      const outcome = await verifyTotpForLogin(
        stored,
        inlineCode,
        options.locked,
      );
      if (!outcome.success) return outcome.failure;
      stored = outcome.user;
    } else {
      return {
        success: false,
        error: 'Two-factor authentication is required.',
        reason: 'two_factor_required',
        methods,
        /*
          Снимок нужен роуту: без него не прогнать гейты согласия и роли и не
          выпустить challenge. Наружу он не уходит — клиент получает только
          `twoFactorRequired` и список способов.
        */
        user: toLocalUser(stored),
      };
    }
  }

  if (check.needsRehash) {
    stored = await rehashPassword(stored, password, {
      locked: options.locked === true,
    });
  }
  return {
    success: true,
    isNewUser: false,
    user: toLocalUser(
      await touchLastLogin(stored, { locked: options.locked === true }),
    ),
  };
}

/** Есть ли аккаунт с таким логином (регистр/пробелы нормализуются). */
export async function accountExists(username: string): Promise<boolean> {
  return (
    (await resolveLogin(username)) !== null || (await isLoginReserved(username))
  );
}

/**
 * Вход или регистрация. Новый аккаунт создаётся только при первом входе с
 * этим логином; uid выдаётся здесь и больше не меняется.
 *
 * `options.allowRegistration: false` включает режим «только вход»: свободный
 * логин возвращает `reason: 'no_account'` и ничего не пишет на диск. Именно
 * так работает `POST /api/auth` — на странице /login регистрация отдельная.
 */
export async function authenticateUser(
  username: string,
  password: string,
  displayName?: string,
  options: AuthenticateOptions = {},
): Promise<AuthResult> {
  const login = normalizeLogin(username);

  if (!login) {
    return {
      success: false,
      error: 'Username/Email is required.',
      reason: 'invalid_input',
    };
  }

  const existingUid = await resolveLogin(login);
  if (existingUid) {
    return authenticateExisting(existingUid, password, {
      totpCode: options.totpCode,
    });
  }

  // Удалённый аккаунт ещё в корзине: логин зарезервирован, новый аккаунт на
  // него не создаём даже в режиме «первый вход создаёт профиль».
  if (await isLoginReserved(login)) {
    return {
      success: false,
      error:
        'No account found with this username/email. Create an account first.',
      reason: 'no_account',
    };
  }

  if (options.allowRegistration === false) {
    return {
      success: false,
      error:
        'No account found with this username/email. Create an account first.',
      reason: 'no_account',
    };
  }

  // Регистрация: проверка «логин свободен» и создание каталога — под локом,
  // иначе два параллельных запроса заведут два аккаунта с одним логином.
  return withDataLock(async () => {
    const index = await readLoginIndexForUpdate();
    const racedUid = index.logins[login];
    // Лок уже взят: миграция хэша должна писать без вложенного лока.
    if (racedUid)
      return authenticateExisting(racedUid, password, {
        locked: true,
        totpCode: options.totpCode,
      });

    return persistNewAccount(
      login,
      await hashPasswordAsync(password),
      displayName,
    );
  });
}
