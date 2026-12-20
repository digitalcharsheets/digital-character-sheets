import { logFailure } from '@/lib/log';
import { withDataLock } from '@/lib/storage';

import { isLoginReserved } from '../../account-reservations';
import { normalizeLogin } from '../../ids';
import type { LocalUser } from '../../local-storage';
import {
  hashPasswordAsync,
  passwordPolicyError,
} from '../../security/password';
import { readLoginIndexForUpdate } from '../../user-index';
import { persistNewAccount } from '../internal';

export interface CreateServiceAdminResult {
  success: boolean;
  user?: LocalUser;
  error?: string;
  reason?: 'invalid_input' | 'exists' | 'failed';
}

/**
 * ─── LANDMARK: SERVICE ADMIN CREATION ───────────────────────────────────────
 * Служебный администратор создаётся стартовой проверкой (`startup.ts`), когда
 * в data-dir нет ни одного активного админа. Пароль генерируется вызывающим и
 * сразу помечается как «временный» (`mustChangePassword`).
 *
 * Логин выбирает вызывающий; здесь ещё раз проверяется занятость под локом —
 * между сканом и созданием мог проскочить параллельный запрос.
 */
export async function createServiceAdmin(
  username: string,
  password: string,
  displayName = 'Administrator',
): Promise<CreateServiceAdminResult> {
  const login = normalizeLogin(username);
  if (!login) {
    return {
      success: false,
      error: 'Username is required.',
      reason: 'invalid_input',
    };
  }
  const policyError = passwordPolicyError(password);
  if (policyError) {
    return {
      success: false,
      error: policyError,
      reason: 'invalid_input',
    };
  }

  try {
    return withDataLock(async () => {
      const index = await readLoginIndexForUpdate();
      if (index.logins[login] || (await isLoginReserved(login))) {
        return {
          success: false,
          error: 'This login is already registered.',
          reason: 'exists',
        } as CreateServiceAdminResult;
      }

      const created = await persistNewAccount(
        login,
        await hashPasswordAsync(password),
        displayName,
        undefined,
        { role: 'admin', mustChangePassword: true },
      );
      if (!created.success || !created.user) {
        return {
          success: false,
          error: created.error || 'Failed to create administrator.',
          reason: 'failed',
        } as CreateServiceAdminResult;
      }
      return { success: true, user: created.user };
    });
  } catch (error) {
    logFailure('account.service_admin.create.failed', error);
    return {
      success: false,
      error: 'Failed to create administrator.',
      reason: 'failed',
    };
  }
}
