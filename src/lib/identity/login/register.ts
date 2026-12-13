import { isLoginReserved } from '../../account-reservations';
import { withDataLock } from '../../data-lock';
import { normalizeLogin } from '../../ids';
import {
  hashPasswordAsync,
  passwordPolicyError,
} from '../../security/password';
import { phrasePolicyError } from '../../security/phrase-policy';
import { readLoginIndexForUpdate, resolveLogin } from '../../user-index';
import type { UserRole } from '../../user-role';
import { persistNewAccount, type AuthResult } from '../internal';

/**
 * Регистрация аккаунта с явной recovery-фразой.
 *
 * Отдельно от входа: занятый логин здесь ошибка, а не вход в существующий
 * аккаунт, и вызывающий другой — публичный /api/auth/register и админка.
 */

/**
 * Регистрация нового аккаунта с явно заданной recovery-фразой.
 *
 * Отличие от `authenticateUser`: занятый логин — это ошибка (`reason:
 * 'exists'`), а не вход в существующий аккаунт. Вызывается из
 * `POST /api/auth/register`.
 */
export interface RegisterUserOptions {
  /** Роль выдаёт только админская ручка; обычная регистрация — `user`. */
  role?: UserRole;
  /** Пароль сгенерирован администратором — попросить сменить при входе. */
  mustChangePassword?: boolean;
}

export async function registerUser(
  username: string,
  password: string,
  displayName: string | undefined,
  recoveryPhrase: string,
  options: RegisterUserOptions = {},
): Promise<AuthResult> {
  const login = normalizeLogin(username);
  if (!login) {
    return {
      success: false,
      error: 'Username/Email is required.',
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
  const phraseError = phrasePolicyError(recoveryPhrase);
  if (phraseError) {
    return {
      success: false,
      error: phraseError,
      reason: 'invalid_phrase',
    };
  }

  if (await resolveLogin(login)) {
    return {
      success: false,
      error: 'This login is already registered.',
      reason: 'exists',
    };
  }

  // Регистрация под локом: иначе два параллельных запроса заведут два
  // аккаунта с одним логином.
  return withDataLock(async () => {
    const index = await readLoginIndexForUpdate();
    if (index.logins[login] || (await isLoginReserved(login))) {
      return {
        success: false,
        error: 'This login is already registered.',
        reason: 'exists',
      } as AuthResult;
    }
    return persistNewAccount(
      login,
      await hashPasswordAsync(password),
      displayName,
      recoveryPhrase,
      {
        role: options.role,
        mustChangePassword: options.mustChangePassword,
      },
    );
  });
}
