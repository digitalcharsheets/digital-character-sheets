import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import { cascadeDeletedAccountParties } from '@/lib/parties';
import { afterDataLock, withDataLock } from '@/lib/storage';

import { resetWriteSeqGuard, revokeSharesForUser } from '../../characters';
import { isUid } from '../../ids';
import { markConsentsErased } from '../../legal/consents';
import { revokeEmailOtpCode } from '../../security/email-otp-store';
import { verifyPasswordAsync } from '../../security/password';
import { verifySecondFactor as verifySecondFactorForAccount } from '../../security/re-auth';
import { revokeAllSessionsForUser } from '../../security/sessions';
import { revokeRecoveryTokensForUser } from '../../security/tokens';
import { moveAccountToTrash } from '../../trash';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  writeLoginIndex,
} from '../../user-index';
import { getStoredUser } from './profile';

/**
 * ─── LANDMARK: ACCOUNT DELETION ─────────────────────────────────────────────
 * Удаление своего профиля. Необратимо: стирается каталог `users/<uid>` целиком
 * (user.json + все листы персонажей) и запись из индекса логинов. Восстановить
 * данные после этого нельзя — «отмена» ищет файлы, которых больше нет.
 *
 * Защита: uid обязан быть UUID (он приходит из подписанной cookie, но путь
 * проверяем отдельно — `rm -rf` не должен зависеть от того, что подпись
 * оказалась валидной), а пароль сверяется с хэшем из `user.json`
 * (`verifyPasswordAsync`: scrypt, legacy sha256 — с перехэшированием). Пароль
 * проверяется ПОД локом, чтобы параллельная смена пароля не дала удалить
 * аккаунт по старому значению.
 *
 * Порядок операций: сначала каталог, потом индекс. Если процесс упадёт между
 * ними, в индексе останется запись на несуществующий uid — `authenticateExisting`
 * такой случай переживает (пересобирает индекс и отвечает `no_account`).
 */
export interface DeleteAccountResult {
  success: boolean;
  error?: string;
  reason?:
    | 'invalid_input'
    | 'invalid_password'
    | 'totp_invalid'
    | 'totp_unavailable'
    | 'not_found'
    | 'failed';
}

export async function deleteUserAccount(
  uid: string,
  password: string,
  code?: string,
  options: { secondFactorAlreadyVerified?: boolean } = {},
): Promise<DeleteAccountResult> {
  if (!isUid(uid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }
  if (typeof password !== 'string' || password.trim() === '') {
    return {
      success: false,
      error: 'Password is required.',
      reason: 'invalid_input',
    };
  }

  try {
    const result = await withDataLock(
      async (): Promise<DeleteAccountResult> => {
        const stored = await getStoredUser(uid);
        if (!stored) {
          return {
            success: false,
            error: 'User not found.',
            reason: 'not_found',
          };
        }
        if (!(await verifyPasswordAsync(stored.passwordHash, password)).valid) {
          return {
            success: false,
            error: 'Incorrect password.',
            reason: 'invalid_password',
          };
        }

        if (!options.secondFactorAlreadyVerified) {
          const second = await verifySecondFactorForAccount(stored, code);
          if (!second.ok) {
            return {
              success: false,
              error: second.error,
              reason: second.reason,
            };
          }
        }

        // Убираем из индекса все логины, указывающие на этот uid (обычно один).
        const index = await readLoginIndexForUpdate();
        for (const [login, owner] of Object.entries(index.logins)) {
          if (owner === uid) delete index.logins[login];
        }

        // Каталог не удаляем безвозвратно: теневая копия живёт
        // TRASH_RETENTION_DAYS и чистится стартовым обслуживанием.
        const moved = await moveAccountToTrash(uid);
        if (!moved) {
          return {
            success: false,
            error: 'Failed to move the account to trash.',
            reason: 'failed',
          };
        }
        afterDataLock(() => publishChange({ type: 'profile', uid }));

        // Столы лежат вне каталога аккаунта и пережили бы его удаление:
        // свои — в корзину, членства в чужих — убрать. Ошибки каскада уже
        // залогированы и не должны отменять состоявшееся удаление.
        try {
          await cascadeDeletedAccountParties(uid);
        } catch (error) {
          logFailure('account.delete.parties_cascade.failed', error, { uid });
        }

        try {
          await writeLoginIndex(index);
        } catch (e) {
          // Индекс производный: его можно (и нужно) пересобрать из user.json
          // оставшихся аккаунтов, чтобы удалённый логин точно не занимал uid.
          logFailure('account.delete.login_index.failed', e, { uid });
          await rebuildLoginIndex();
        }

        // In-memory карта порядка записей тоже не должна помнить удалённый лист.
        resetWriteSeqGuard(uid);

        return { success: true };
      },
    );

    // Выданные токены, сессии и гостевые ссылки пережили бы удаление профиля:
    // гасим. Ссылки лежат в общем shares.json, а не в каталоге пользователя.
    if (result.success) {
      try {
        await revokeRecoveryTokensForUser(uid);
        await revokeAllSessionsForUser(uid);
        await revokeSharesForUser(uid);
        // Активный код входа лежит в общем файле, а не в каталоге аккаунта, и
        // пережил бы удаление профиля.
        await revokeEmailOtpCode(uid);
      } catch (e) {
        logFailure('account.delete.revoke_credentials.failed', e, { uid });
      }

      // Журнал принятия редакций: оставляем только след «аккаунт удалён»
      // (uid + дата + версия) на срок исковой давности, остальное — в
      // суточную чистку. Стирать молча нельзя: именно эта строка доказывает,
      // что редакция была доведена и принята, пока аккаунт жил.
      try {
        await markConsentsErased(uid);
      } catch (e) {
        logFailure('account.delete.consent_erasure.failed', e, { uid });
      }
    }
    return result;
  } catch (e) {
    logFailure('account.delete.failed', e, { uid });
    return {
      success: false,
      error: `Failed to delete account: ${e instanceof Error ? e.message : 'Unknown error'}`,
      reason: 'failed',
    };
  }
}
