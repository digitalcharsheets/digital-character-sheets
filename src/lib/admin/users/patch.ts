import { countCharacterFiles } from '@/lib/characters';
import { publishChange } from '@/lib/events';
import { findReservedLogin, isEmailReserved } from '@/lib/identity';
import { logFailure } from '@/lib/log';
import { afterDataLock, getCharactersDir, withDataLock } from '@/lib/storage';

import type {
  AdminActionResponse,
  AdminUserUpdatePatch,
} from '../../admin-types';
import type { StoredUser } from '../../identity';
import { isUid, normalizeLogin } from '../../ids';
import {
  applyLoginChangeToContact,
  getMailRuntimeConfig,
  normalizeEmail,
  readEmailIndexForUpdate,
  writeEmailIndex,
} from '../../mail';
import { revokeEmailOtpCode } from '../../security/email-otp-store';
import {
  hashPasswordAsync,
  passwordPolicyError,
} from '../../security/password';
import { revokeAllSessionsForUser } from '../../security/sessions';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  resolveLogin,
  writeLoginIndex,
} from '../../user-index';
import { isUserRole } from '../../user-role';
import { readStoredUser, writeStoredUser } from '../../user-schema';
import { invalid } from '../internal';
import { hasOtherActiveAdmin } from '../roles';
import { toSummary } from './summary';

/**
 * Правка полей пользователя администратором.
 *
 * `patch` приходит из JSON, поэтому каждое поле проверяется на тип. Пустой
 * `password` означает «не менять» (клиент не отправляет его без ввода), а
 * `role`/`isBlocked` — явные действия с проверкой инвариантов.
 */
export async function updateUserByAdmin(
  actorUid: string,
  targetUid: string,
  patch: AdminUserUpdatePatch,
): Promise<AdminActionResponse> {
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }
  if (!patch || typeof patch !== 'object') {
    return invalid('Nothing to update.');
  }

  try {
    // Флаг нужен снаружи лока: после записи профиля гасим сессии, уже не
    // держа файловый мьютекс.
    let passwordChanged = false;
    // Блокировка тоже снимает выданный код входа, а пишется код в другой файл:
    // делать это внутри лока нельзя (он не реентрантный).
    let blocked = false;
    const result = await withDataLock(
      async (): Promise<AdminActionResponse> => {
        const stored = await readStoredUser(targetUid);
        if (!stored) {
          return {
            success: false,
            error: 'User not found.',
            reason: 'not_found',
          };
        }

        const updated: StoredUser = { ...stored };
        let renamedFrom: string | null = null;
        let hasChanges = false;

        if (patch.displayName !== undefined) {
          if (
            typeof patch.displayName !== 'string' ||
            !patch.displayName.trim()
          ) {
            return invalid('Display name is required.');
          }
          updated.displayName = patch.displayName.trim();
          hasChanges = true;
        }

        if (patch.username !== undefined) {
          if (typeof patch.username !== 'string') {
            return invalid('Username is required.');
          }
          const login = normalizeLogin(patch.username);
          if (!login) return invalid('Username is required.');

          const oldLogin = normalizeLogin(stored.username);
          if (login !== oldLogin) {
            const owner = await resolveLogin(login);
            if (owner && owner !== targetUid) {
              return {
                success: false,
                error: 'This login is already taken.',
                reason: 'username_taken',
              } as AdminActionResponse;
            }
            const reserved = await findReservedLogin(login);
            if (reserved && reserved.uid !== targetUid) {
              return {
                success: false,
                error: 'This login belongs to an account awaiting deletion.',
                reason: 'username_taken',
              } as AdminActionResponse;
            }
            const nextEmail = normalizeEmail(login);
            if (nextEmail && (await isEmailReserved(nextEmail))) {
              return {
                success: false,
                error: 'This email belongs to an account awaiting deletion.',
                reason: 'email_unavailable',
              } as AdminActionResponse;
            }
            renamedFrom = oldLogin;
            updated.username = login;
            hasChanges = true;
          }
        }

        if (patch.password !== undefined) {
          if (typeof patch.password !== 'string') {
            return invalid('Password is required.');
          }
          const policyError = passwordPolicyError(patch.password);
          if (policyError) return invalid(policyError);
          updated.passwordHash = await hashPasswordAsync(patch.password);
          // Сброс пароля администратором отключает TOTP: иначе пользователь
          // без устройства не сможет войти даже с новым паролем.
          delete updated.totp;
          delete updated.totpBackupCodes;
          passwordChanged = true;
          hasChanges = true;
        }

        if (patch.mustChangePassword !== undefined) {
          if (typeof patch.mustChangePassword !== 'boolean') {
            return invalid('mustChangePassword must be a boolean.');
          }
          if (patch.mustChangePassword) updated.mustChangePassword = true;
          else delete updated.mustChangePassword;
          hasChanges = true;
        } else if (passwordChanged) {
          // Старое поведение для клиентов, которые не знают про флаг:
          // смена пароля снимает предупреждение. Админский UI присылает
          // явный true, когда пароль сгенерирован.
          delete updated.mustChangePassword;
        }

        if (patch.role !== undefined) {
          if (!isUserRole(patch.role)) {
            return invalid('Unknown role.');
          }
          // Снять с себя админа нельзя (в т.ч. переведя себя в tester).
          if (targetUid === actorUid && patch.role !== 'admin') {
            return {
              success: false,
              error: 'You cannot remove your own administrator role.',
              reason: 'self',
            } as AdminActionResponse;
          }
          if (
            patch.role !== 'admin' &&
            stored.role === 'admin' &&
            !(await hasOtherActiveAdmin(targetUid))
          ) {
            return {
              success: false,
              error: 'Cannot demote the last active administrator.',
              reason: 'last_admin',
            } as AdminActionResponse;
          }
          updated.role = patch.role;
          hasChanges = true;
        }

        if (patch.isBlocked !== undefined) {
          if (typeof patch.isBlocked !== 'boolean') {
            return invalid('Blocked must be a boolean.');
          }
          if (patch.isBlocked && targetUid === actorUid) {
            return {
              success: false,
              error: 'You cannot block your own account.',
              reason: 'self',
            } as AdminActionResponse;
          }
          if (
            patch.isBlocked &&
            stored.role === 'admin' &&
            !(await hasOtherActiveAdmin(targetUid))
          ) {
            return {
              success: false,
              error: 'Cannot block the last active administrator.',
              reason: 'last_admin',
            } as AdminActionResponse;
          }
          updated.isBlocked = patch.isBlocked;
          blocked = patch.isBlocked === true;
          if (patch.isBlocked) {
            updated.blockedAt = new Date().toISOString();
          } else {
            delete updated.blockedAt;
          }
          hasChanges = true;
        }

        if (!hasChanges) return invalid('Nothing to update.');

        // schemaVersion не переписываем: профиль другой версии не должен
        // молча повышаться при правке, а текущая версия остаётся из stored.
        updated.updatedAt = new Date().toISOString();

        if (renamedFrom !== null) {
          // Админская смена логина подчиняется тем же правилам почты, что и
          // пользовательская, только без пароля цели.
          const mail = getMailRuntimeConfig();
          const emailIndex = await readEmailIndexForUpdate();
          const change = applyLoginChangeToContact({
            user: updated,
            oldLogin: renamedFrom,
            newLogin: updated.username,
            mailEnabled: mail.enabled,
            emailIndex,
            nowIso: updated.updatedAt,
          });
          if (change.kind === 'conflict') {
            return {
              success: false,
              error: 'This email is already in use.',
              reason: 'email_unavailable',
            } as AdminActionResponse;
          }
          if (change.kind === 'copied') await writeEmailIndex(emailIndex);
        }

        // user.json — источник истины; индекс правим после него.
        const profileChanged =
          updated.displayName !== stored.displayName ||
          updated.username !== stored.username ||
          Boolean(updated.isBlocked) !== Boolean(stored.isBlocked);
        await writeStoredUser(targetUid, updated);
        if (profileChanged) {
          afterDataLock(() =>
            publishChange({ type: 'profile', uid: targetUid }),
          );
        }

        if (renamedFrom !== null) {
          const index = await readLoginIndexForUpdate();
          delete index.logins[renamedFrom];
          index.logins[updated.username] = targetUid;
          try {
            await writeLoginIndex(index);
          } catch (error) {
            logFailure('admin.users.update.login_index.failed', error, {
              uid: targetUid,
            });
            await rebuildLoginIndex();
          }
        }

        return {
          success: true,
          user: toSummary(
            updated,
            await countCharacterFiles(getCharactersDir(targetUid)),
          ),
        };
      },
    );

    /*
      Пароль сменил администратор или аккаунт заблокировали: выданный код
      входа больше не должен действовать. Пароль меняет привязку кода сам, но
      при блокировке пароль тот же — там нужен явный отзыв.
    */
    if (result.success && (passwordChanged || blocked)) {
      try {
        await revokeEmailOtpCode(targetUid);
      } catch (e) {
        logFailure('admin.users.update.email_otp.failed', e, {
          uid: targetUid,
        });
      }
    }

    // Пароль сменил администратор: все живые сессии пользователя гасим —
    // старый пароль больше не действует, значит и старые сессии не должны.
    if (result.success && passwordChanged) {
      try {
        await revokeAllSessionsForUser(targetUid);
      } catch (e) {
        logFailure('admin.users.update.sessions.failed', e, {
          uid: targetUid,
        });
      }
    }
    return result;
  } catch (error) {
    logFailure('admin.users.update.failed', error, {
      actorUid,
      uid: targetUid,
    });
    return {
      success: false,
      error: 'Failed to update the user.',
      reason: 'failed',
    };
  }
}
