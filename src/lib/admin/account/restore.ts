import fs from 'fs/promises';
import path from 'path';

import {
  findReservedEmail,
  findReservedLogin,
  removeAccountReservation,
} from '@/lib/identity';

import type { AdminActionResponse } from '../../admin-types';
import { getCharactersDir, getUserDir } from '../../data-dir';
import { withDataLock } from '../../data-lock';
import { isUid, normalizeLogin } from '../../ids';
import {
  claimEmailInIndex,
  lookupEmailOwner,
  normalizeEmail,
  readEmailIndexForUpdate,
  writeEmailIndex,
} from '../../mail';
import { clearReadCache } from '../../read-cache';
import { isTrashExpired, moveFileOrDir } from '../../trash';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  resolveLogin,
  writeLoginIndex,
} from '../../user-index';
import { readStoredUser } from '../../user-schema';
import { countCharacterFiles, listDeletedAccounts } from '../internal';
import { toSummary } from '../users/summary';

/**
 * Восстановить удалённый аккаунт из корзины. Резерв логина/email снимается
 * только после успешного возврата каталога и индексов.
 */
export async function restoreUserByAdmin(
  targetUid: string,
): Promise<AdminActionResponse> {
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }

  try {
    return await withDataLock(async (): Promise<AdminActionResponse> => {
      const entry = (await listDeletedAccounts()).find(
        (item) => item.uid === targetUid,
      );
      if (!entry) {
        return {
          success: false,
          error: 'The deleted account was not found.',
          reason: 'not_found',
        };
      }
      if (isTrashExpired(entry.meta)) {
        return {
          success: false,
          error: 'The trash entry has expired.',
          reason: 'trash_expired',
        };
      }

      // Каталог уже существует — restore не должен перезаписывать данные.
      try {
        await fs.stat(getUserDir(targetUid));
        return {
          success: false,
          error: 'The account directory already exists.',
          reason: 'failed',
        };
      } catch {
        // Каталога нет — это ожидаемое состояние.
      }

      const login = normalizeLogin(entry.user.username);
      if (!login) {
        return {
          success: false,
          error: 'The deleted account has no valid login.',
          reason: 'failed',
        };
      }

      const owner = await resolveLogin(login);
      if (owner && owner !== targetUid) {
        return {
          success: false,
          error: 'This login is already taken.',
          reason: 'username_taken',
        };
      }
      const reservedLogin = await findReservedLogin(login);
      if (reservedLogin && reservedLogin.uid !== targetUid) {
        return {
          success: false,
          error: 'This login belongs to another trashed account.',
          reason: 'username_taken',
        };
      }

      const email = entry.user.contactEmailVerifiedAt
        ? normalizeEmail(entry.user.contactEmail)
        : null;
      if (email) {
        const emailOwner = await lookupEmailOwner(email);
        if (emailOwner && emailOwner !== targetUid) {
          return {
            success: false,
            error: 'This email is already in use.',
            reason: 'email_unavailable',
          };
        }
        const reservedEmail = await findReservedEmail(email);
        if (reservedEmail && reservedEmail.uid !== targetUid) {
          return {
            success: false,
            error: 'This email belongs to another trashed account.',
            reason: 'email_unavailable',
          };
        }
      }

      await moveFileOrDir(entry.dir, getUserDir(targetUid));
      await fs
        .unlink(path.join(getUserDir(targetUid), 'meta.json'))
        .catch(() => undefined);
      clearReadCache();

      try {
        const index = await readLoginIndexForUpdate();
        index.logins[login] = targetUid;
        await writeLoginIndex(index);
      } catch (error) {
        console.error(
          'Failed to restore login index after admin restore:',
          error,
        );
        await rebuildLoginIndex();
      }

      if (email) {
        try {
          const emailIndex = await readEmailIndexForUpdate();
          if (claimEmailInIndex(emailIndex, email, targetUid).ok) {
            await writeEmailIndex(emailIndex);
          }
        } catch (error) {
          console.error(
            'Failed to restore email index after admin restore:',
            error,
          );
        }
      }

      try {
        await removeAccountReservation(targetUid);
      } catch (error) {
        // Резерв проверяет наличие каталога, поэтому после перемещения он
        // уже не блокирует логин; ошибка записи не отменяет restore.
        console.error('Failed to remove account reservation:', error);
      }

      const restored = await readStoredUser(targetUid);
      if (!restored) {
        return {
          success: false,
          error: 'The account was restored but could not be read.',
          reason: 'failed',
        };
      }

      return {
        success: true,
        user: toSummary(
          restored,
          await countCharacterFiles(getCharactersDir(targetUid)),
        ),
      };
    });
  } catch (error) {
    console.error('Admin user restore failed:', error);
    return {
      success: false,
      error: 'Failed to restore the user.',
      reason: 'failed',
    };
  }
}
