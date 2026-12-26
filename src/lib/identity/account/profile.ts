import fs from 'fs/promises';

import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import {
  applyLoginChangeToContact,
  getMailRuntimeConfig,
  readEmailIndexForUpdate,
  writeEmailIndex,
} from '@/lib/mail';
import { afterDataLock, getUserFile, withDataLock } from '@/lib/storage';

import { normalizeLogin } from '../../ids';
import type { LocalUser } from '../../local-storage';
import {
  hashPasswordAsync,
  passwordPolicyError,
  verifyPasswordAsync,
} from '../../security/password';
import { hashRecoveryPhraseAsync } from '../../security/phrase';
import { phrasePolicyError } from '../../security/phrase-policy';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  writeLoginIndex,
} from '../../user-index';
import { normalizeUserRole } from '../../user-role';
import {
  readStoredUser,
  writeStoredUser,
  type StoredUser,
} from '../../user-schema';
import { toLocalUser } from '../sessions/snapshot';

/**
 * Профиль: чтение и обновление.
 *
 * Чтение (`getStoredUser`, `userExists`) и запись (`updateUserProfile`)
 * держатся рядом: смена логина меняет user.json и индекс, и обе стороны
 * должны видеть один и тот же формат.
 */

export async function userExists(uid: string): Promise<boolean> {
  try {
    await fs.access(getUserFile(uid));
    return true;
  } catch {
    return false;
  }
}

/**
 * Прочитать профиль по uid. Нормализация текущей версии живёт в
 * `user-schema.ts` (её же использует startup-проверка); профиль другой версии
 * возвращается как есть, без догадок о его полях.
 */
export async function getStoredUser(uid: string): Promise<StoredUser | null> {
  return readStoredUser(uid);
}

/**
 * Обновить профиль. `currentUserId` — неизменяемый uid из сессии.
 * Смена логина меняет только user.json и индекс; каталог с листами остаётся
 * на месте.
 */
export interface UpdateProfileOptions {
  /**
   * Текущий пароль. Обязателен при смене пароля: одной сессии для этого мало
   * (unlocked-устройство не должно терять аккаунт одним запросом).
   */
  currentPassword?: string;
  /**
   * Подтверждение личности уже выполнено маршрутом (sudo-cookie или
   * переходный пароль). Маршрут передаёт флаг только после requireSudo;
   * клиент не может прислать его в теле.
   */
  reauthenticated?: boolean;
}

export interface UpdateProfileResult {
  success: boolean;
  user?: LocalUser;
  error?: string;
  reason?:
    | 'not_found'
    | 'invalid_input'
    | 'invalid_phrase'
    | 'invalid_password'
    | 'email_unavailable';
}

export async function updateUserProfile(
  currentUserId: string,
  newUsername: string,
  newDisplayName: string,
  newPassword?: string,
  newRecoveryPhrase?: string,
  options: UpdateProfileOptions = {},
): Promise<UpdateProfileResult> {
  const stored = await getStoredUser(currentUserId);
  if (!stored) {
    return { success: false, reason: 'not_found', error: 'User not found.' };
  }

  const changesPassword = !!newPassword && newPassword.trim() !== '';
  if (changesPassword) {
    const policyError = passwordPolicyError(newPassword);
    if (policyError) {
      return { success: false, reason: 'invalid_input', error: policyError };
    }
  }
  if (newRecoveryPhrase !== undefined && newRecoveryPhrase.trim() !== '') {
    const phraseError = phrasePolicyError(newRecoveryPhrase);
    if (phraseError) {
      return {
        success: false,
        reason: 'invalid_phrase',
        error: phraseError,
      };
    }
  }

  const newLogin = normalizeLogin(newUsername);
  if (!newLogin) {
    return {
      success: false,
      reason: 'invalid_input',
      error: 'Username is required.',
    };
  }

  const oldLogin = normalizeLogin(stored.username);
  const displayName = (newDisplayName || '').trim() || stored.displayName;

  try {
    return withDataLock(async (): Promise<UpdateProfileResult> => {
      // Перечитываем под локом: между проверкой и записью пароль мог сменить
      // администратор, и сверять текущий пароль нужно с актуальным файлом.
      const current = await getStoredUser(currentUserId);
      if (!current) {
        return {
          success: false,
          reason: 'not_found',
          error: 'User not found.',
        };
      }

      // Новый пароль или новая фраза — это смена секрета аккаунта: одной
      // живой cookie для неё мало (SEC-21). Логин/имя меняются без пароля.
      if (
        (changesPassword || newRecoveryPhrase !== undefined) &&
        !options.reauthenticated
      ) {
        const check = await verifyPasswordAsync(
          current.passwordHash,
          options.currentPassword ?? '',
        );
        if (!check.valid) {
          return {
            success: false,
            reason: 'invalid_password',
            error: 'Current password is incorrect.',
          };
        }
      }

      const index = await readLoginIndexForUpdate();

      if (newLogin !== oldLogin) {
        const owner = index.logins[newLogin];
        if (owner && owner !== currentUserId) {
          return { success: false, error: 'This login is already taken.' };
        }
      }

      // schemaVersion не переписываем: профиль другой версии не должен молча
      // повышаться при правке, а текущая версия остаётся из `current`.
      const updated: StoredUser = {
        ...current,
        uid: currentUserId,
        username: newLogin,
        displayName,
        role: normalizeUserRole(current.role),
        isBlocked: !!current.isBlocked,
        passwordHash: changesPassword
          ? await hashPasswordAsync(newPassword as string)
          : current.passwordHash,
        updatedAt: new Date().toISOString(),
      };

      // Сменили сгенерированный стартовый пароль — предупреждение больше не
      // нужно.
      if (changesPassword) {
        delete updated.mustChangePassword;
      }

      if (newRecoveryPhrase !== undefined) {
        if (newRecoveryPhrase.trim() === '') {
          delete updated.recoveryPhrase;
        } else {
          updated.recoveryPhrase =
            await hashRecoveryPhraseAsync(newRecoveryPhrase);
        }
      }

      if (newLogin !== oldLogin) {
        const mail = getMailRuntimeConfig();
        const emailIndex = await readEmailIndexForUpdate();
        const change = applyLoginChangeToContact({
          user: updated,
          oldLogin,
          newLogin,
          mailEnabled: mail.enabled,
          emailIndex,
          nowIso: updated.updatedAt ?? new Date().toISOString(),
        });
        if (change.kind === 'conflict') {
          return {
            success: false,
            reason: 'email_unavailable',
            error: 'This email is already in use.',
          };
        }
        if (change.kind === 'copied') await writeEmailIndex(emailIndex);
      }

      // user.json первым: он источник истины. Если запись индекса не удастся,
      // resolveLogin при промaхе пересоберёт индекс из этого файла.
      const profileChanged =
        updated.username !== current.username ||
        updated.displayName !== current.displayName;
      await writeStoredUser(currentUserId, updated);
      if (profileChanged) {
        afterDataLock(() =>
          publishChange({ type: 'profile', uid: currentUserId }),
        );
      }

      if (newLogin !== oldLogin) {
        delete index.logins[oldLogin];
        index.logins[newLogin] = currentUserId;
        try {
          await writeLoginIndex(index);
        } catch (e) {
          logFailure('account.profile.login_index.failed', e, {
            uid: currentUserId,
          });
          await rebuildLoginIndex();
        }
      }

      return { success: true, user: toLocalUser(updated) };
    });
  } catch (e) {
    logFailure('account.profile.update.failed', e, { uid: currentUserId });
    return {
      success: false,
      error: `Failed to update profile: ${e instanceof Error ? e.message : 'Unknown error'}`,
    };
  }
}
