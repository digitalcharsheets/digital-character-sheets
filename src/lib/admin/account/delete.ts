import path from 'path';

import {
  invalidateCharacterCount,
  resetWriteSeqGuard,
  revokeSharesForUser,
} from '@/lib/characters';
import { publishChange } from '@/lib/events';
import { addAccountReservation } from '@/lib/identity';
import { logFailure } from '@/lib/log';
import { cascadeDeletedAccountParties } from '@/lib/parties';
import { afterDataLock, getCharactersDir, withDataLock } from '@/lib/storage';

import type { AdminActionResponse } from '../../admin-types';
import { isUid, normalizeLogin } from '../../ids';
import {
  normalizeEmail,
  readEmailIndexForUpdate,
  releaseEmailInIndex,
  writeEmailIndex,
} from '../../mail';
import { moveAccountToTrash } from '../../trash';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  writeLoginIndex,
} from '../../user-index';
import { readStoredUser } from '../../user-schema';
import { hasOtherActiveAdmin } from '../roles';

/** Удалить чужой аккаунт вместе с листами и записью в индексе. */
export async function deleteUserByAdmin(
  actorUid: string,
  targetUid: string,
): Promise<AdminActionResponse> {
  if (targetUid === actorUid) {
    return {
      success: false,
      error: 'Use your profile settings to delete your own account.',
      reason: 'self',
    };
  }
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }

  try {
    const result = await withDataLock(
      async (): Promise<AdminActionResponse> => {
        const stored = await readStoredUser(targetUid);
        if (!stored) {
          return {
            success: false,
            error: 'User not found.',
            reason: 'not_found',
          } as AdminActionResponse;
        }
        if (
          stored.role === 'admin' &&
          !(await hasOtherActiveAdmin(targetUid))
        ) {
          return {
            success: false,
            error: 'Cannot delete the last active administrator.',
            reason: 'last_admin',
          } as AdminActionResponse;
        }

        const verifiedEmail = stored.contactEmailVerifiedAt
          ? normalizeEmail(stored.contactEmail)
          : null;

        // Сначала перемещаем каталог: если move упадёт, профиль и индексы
        // должны остаться нетронутыми.
        const moved = await moveAccountToTrash(targetUid);
        if (!moved) {
          return {
            success: false,
            error: 'Failed to move the account to trash.',
            reason: 'failed',
          };
        }
        afterDataLock(() => publishChange({ type: 'profile', uid: targetUid }));
        invalidateCharacterCount(getCharactersDir(targetUid));

        // Столы не лежат в каталоге аккаунта: свои — в корзину, членство в
        // чужих — убрать. Каскад не отменяет уже состоявшееся удаление.
        try {
          await cascadeDeletedAccountParties(targetUid);
        } catch (error) {
          logFailure('admin.users.delete.parties_cascade.failed', error, {
            uid: targetUid,
          });
        }

        // Пока каталог в корзине, адрес держит резерв, а не email-индекс.
        if (verifiedEmail) {
          try {
            const emailIndex = await readEmailIndexForUpdate();
            if (releaseEmailInIndex(emailIndex, verifiedEmail, targetUid)) {
              await writeEmailIndex(emailIndex);
            }
          } catch (error) {
            logFailure('admin.users.delete.email_index.failed', error, {
              uid: targetUid,
            });
          }
        }

        try {
          const index = await readLoginIndexForUpdate();
          for (const [login, owner] of Object.entries(index.logins)) {
            if (owner === targetUid) delete index.logins[login];
          }
          await writeLoginIndex(index);
        } catch (error) {
          logFailure('admin.users.delete.login_index.failed', error, {
            uid: targetUid,
          });
          await rebuildLoginIndex();
        }

        try {
          await addAccountReservation({
            uid: targetUid,
            login: normalizeLogin(stored.username),
            email: verifiedEmail,
            meta: moved.meta,
            trashEntry: path.basename(moved.dir),
          });
        } catch (error) {
          // Удаление уже состоялось; резерв — производный индекс, его
          // восстановит следующий rebuild. Логин не должен потеряться молча.
          logFailure('admin.users.delete.reservation.failed', error, {
            uid: targetUid,
          });
        }

        resetWriteSeqGuard(targetUid);

        return { success: true } as AdminActionResponse;
      },
    );

    // Гостевые ссылки лежат в общем shares.json, а не в каталоге пользователя:
    // после rm -rf их нужно погасить отдельно и уже вне withDataLock.
    if (result.success) {
      try {
        await revokeSharesForUser(targetUid);
      } catch (error) {
        logFailure('admin.users.delete.share_revoke.failed', error, {
          uid: targetUid,
        });
      }
    }
    return result;
  } catch (error) {
    logFailure('admin.users.delete.failed', error, {
      actorUid,
      uid: targetUid,
    });
    return {
      success: false,
      error: 'Failed to delete the user.',
      reason: 'failed',
    };
  }
}
