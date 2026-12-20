import { logFailure } from '@/lib/log';
import { normalizeEmail, readEmailIndexForUpdate } from '@/lib/mail';
import { withDataLock } from '@/lib/storage';

import { isEmailReserved, isLoginReserved } from '../account-reservations';
import { defaultDisplayName, newUid } from '../ids';
import type { LocalUser } from '../local-storage';
import { hashRecoveryPhraseAsync } from '../security/phrase';
import type { SecondFactorMethod } from '../security/second-factors';
import { readLoginIndexForUpdate, writeLoginIndex } from '../user-index';
import { normalizeUserRole, type UserRole } from '../user-role';
import {
  readStoredUser,
  USER_SCHEMA_VERSION,
  writeStoredUser,
  type StoredUser,
} from '../user-schema';
import { toLocalUser } from './sessions/snapshot';

/**
 * Общие внутренние помощники доменов личности.
 *
 * Лежат отдельно, чтобы регистрация, вход и создание служебного администратора
 * не дублировали запись нового профиля и отметку входа, а `AuthResult` был
 * один на все модули: иначе форма ответа разъедется между сценариями.
 */

export interface AuthResult {
  success: boolean;
  user?: LocalUser;
  error?: string;
  isNewUser?: boolean;
  /**
   * Машиночитаемая причина отказа (чтобы роуты выбирали HTTP-статус, а UI —
   * локализованный текст, не разбирая английскую строку ошибки):
   *   no_account       — логин свободен, но вход запрещён (регистрация отдельно);
   *   invalid_password — аккаунт есть, пароль не совпал;
   *   blocked          — аккаунт заблокирован администратором;
   *   exists           — регистрация отклонена: логин уже занят;
   *   invalid_phrase   — не прошла политика recovery-фразы;
   *   two_factor_required — пароль верный, но нужен второй фактор;
   *   totp_invalid     — код/backup-код не подошёл или уже использован;
   *   totp_unavailable — TOTP включён, но ключ `DCS_TOTP_KEY` недоступен;
   *   method_unavailable — второй фактор настроен, но сейчас недоступен
   *                        (почта выключена, адрес не подтверждён);
   *   invalid_input    — не прошли серверные проверки полей.
   */
  reason?:
    | 'no_account'
    | 'invalid_password'
    | 'blocked'
    | 'exists'
    | 'invalid_phrase'
    | 'two_factor_required'
    | 'totp_invalid'
    | 'totp_unavailable'
    | 'method_unavailable'
    | 'invalid_input';
  /**
   * Доступные способы второго фактора — только вместе с
   * `two_factor_required`: до верного пароля список не отдаётся, иначе он
   * рассказал бы о настройках чужого аккаунта.
   */
  methods?: SecondFactorMethod[];
}

interface NewAccountOptions {
  role?: UserRole;
  mustChangePassword?: boolean;
}

/**
 * Отметить успешный вход. Пишем без лока: это «activity», а не профиль, и
 * потеря отметки при гонке с админской правкой не критична. Лок здесь был бы
 * опасен: `authenticateExisting` вызывается и внутри уже взятого лока.
 *
 * Перед записью перечитываем профиль: пока шла проверка пароля, админ мог
 * сменить логин/роль/пароль, и запись устаревшего снимка откатила бы правку.
 * Атомарность «прочитал-записал» всё равно не гарантируется, но окно гонки
 * сужается до минимума, а чужие изменения не затираются снимком из начала
 * входа.
 */
export async function touchLastLogin(
  stored: StoredUser,
  options: { locked?: boolean } = {},
): Promise<StoredUser> {
  const write = async (): Promise<StoredUser> => {
    // Перечитывание под локом, а не поверх снимка из входа: параллельная
    // админская правка профиля иначе потерялась бы (read → write).
    const fresh = (await readStoredUser(stored.uid)) ?? stored;
    const updated: StoredUser = {
      ...fresh,
      lastLoginAt: new Date().toISOString(),
    };
    await writeStoredUser(stored.uid, updated);
    return updated;
  };
  try {
    return options.locked ? await write() : await withDataLock(write);
  } catch (error) {
    logFailure('auth.last_login_update.failed', error, { uid: stored.uid });
    return stored;
  }
}

/**
 * Создать профиль и запись в индексе. Вызывать только под `withDataLock`,
 * после проверки, что логин свободен.
 *
 * `options` нужен только служебному администратору (роль `admin` и флаг
 * «пароль сгенерирован»); обычная регистрация всегда создаёт `user`.
 */
export async function persistNewAccount(
  login: string,
  passwordHash: string,
  displayName?: string,
  recoveryPhrase?: string,
  options: NewAccountOptions = {},
): Promise<AuthResult> {
  const uid = newUid();
  const now = new Date().toISOString();
  // Логин и подтверждённый адрес удалённого аккаунта остаются занятыми, пока
  // каталог лежит в корзине: иначе восстановление упрётся в чужую запись.
  if (await isLoginReserved(login)) {
    return {
      success: false,
      error: 'This login is already registered.',
      reason: 'exists',
    };
  }

  // Email-логин сразу становится почтовым контактом, но без подтверждения.
  // Занятый подтверждённый адрес — нейтральный отказ, аккаунт не создаётся.
  const contactEmail = normalizeEmail(login);
  if (contactEmail) {
    const emailIndex = await readEmailIndexForUpdate();
    if (emailIndex.emails[contactEmail]) {
      return {
        success: false,
        error: 'This login is already registered.',
        reason: 'exists',
      };
    }
    if (await isEmailReserved(contactEmail)) {
      return {
        success: false,
        error: 'This login is already registered.',
        reason: 'exists',
      };
    }
  }

  const user: StoredUser = {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    username: login,
    displayName:
      (displayName && displayName.trim()) || defaultDisplayName(login),
    passwordHash,
    role: normalizeUserRole(options.role),
    isBlocked: false,
    createdAt: now,
    updatedAt: now,
  };
  if (contactEmail) {
    user.contactEmail = contactEmail;
    user.contactEmailSource = 'login-registration';
  }

  if (recoveryPhrase !== undefined && recoveryPhrase.trim() !== '') {
    // На диск — только хэш: фраза доказывает владение аккаунтом (см.
    // security/phrase.ts).
    user.recoveryPhrase = await hashRecoveryPhraseAsync(recoveryPhrase);
  }
  if (options.mustChangePassword) {
    user.mustChangePassword = true;
  }

  await writeStoredUser(uid, user);

  const index = await readLoginIndexForUpdate();
  index.logins[login] = uid;
  try {
    await writeLoginIndex(index);
  } catch (e) {
    // Источник истины — user.json; индекс пересоберётся при следующем входе.
    logFailure('auth.login_index.failed', e, { uid });
  }

  return { success: true, isNewUser: true, user: toLocalUser(user) };
}
