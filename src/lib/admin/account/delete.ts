import path from 'path';

import { resetWriteSeqGuard, revokeSharesForUser } from '@/lib/characters';
import { cascadeDeletedAccountParties } from '@/lib/parties';

import { addAccountReservation } from '@/lib/identity';
import type { AdminActionResponse } from '../../admin-types';
import { withDataLock } from '../../data-lock';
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

        // Столы не лежат в каталоге аккаунта: свои — в корзину, членство в
        // чужих — убрать. Каскад не отменяет уже состоявшееся удаление.
        try {
          await cascadeDeletedAccountParties(targetUid);
        } catch (error) {
          console.error(
            'Failed to cascade parties after admin account deletion:',
            error,
          );
        }

        // Пока каталог в корзине, адрес держит резерв, а не email-индекс.
        if (verifiedEmail) {
          try {
            const emailIndex = await readEmailIndexForUpdate();
            if (releaseEmailInIndex(emailIndex, verifiedEmail, targetUid)) {
              await writeEmailIndex(emailIndex);
            }
          } catch (error) {
            console.error(
              'Failed to release email index after admin delete:',
              error,
            );
          }
        }

        try {
          const index = await readLoginIndexForUpdate();
          for (const [login, owner] of Object.entries(index.logins)) {
            if (owner === targetUid) delete index.logins[login];
          }
          await writeLoginIndex(index);
        } catch (error) {
          console.error(
            'Failed to update login index after admin delete:',
            error,
          );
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
          console.error('Failed to reserve deleted account:', error);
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
        console.error(
          'Failed to revoke share links after admin delete:',
          error,
        );
      }
    }
    return result;
  } catch (error) {
    console.error('Admin user deletion failed:', error);
    return {
      success: false,
      error: 'Failed to delete the user.',
      reason: 'failed',
    };
  }
}
