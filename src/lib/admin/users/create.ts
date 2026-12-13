import {
  findReservedEmail,
  findReservedLogin,
} from '@/lib/identity';
import type { AdminActionResponse } from '../../admin-types';
import { registerUser } from '../../identity';
import { normalizeLogin } from '../../ids';
import { normalizeEmail } from '../../mail';
import { isUserRole } from '../../user-role';
import { readStoredUser } from '../../user-schema';
import { invalid } from '../internal';
import { toSummary } from './summary';

export interface AdminCreateUserInput {
  username: string;
  password: string;
  displayName?: string;
  recoveryPhrase: string;
  role?: unknown;
  mustChangePassword?: unknown;
}

/**
 * Создание аккаунта администратором. Использует `registerUser`, чтобы не
 * дублировать политику пароля/фразы и запись индексов; роль и временный
 * пароль — единственные отличия от обычной регистрации.
 */
export async function createUserByAdmin(
  input: AdminCreateUserInput,
): Promise<AdminActionResponse> {
  const login = normalizeLogin(input.username);
  if (!login) return invalid('Username is required.');

  const role = input.role === undefined ? 'user' : input.role;
  if (!isUserRole(role)) return invalid('Unknown role.');

  const mustChangePassword = input.mustChangePassword !== false;

  const reservedLogin = await findReservedLogin(login);
  if (reservedLogin) {
    return {
      success: false,
      error: 'This login belongs to an account awaiting deletion.',
      reason: 'username_taken',
    };
  }

  const contactEmail = normalizeEmail(login);
  if (contactEmail) {
    const reservedEmail = await findReservedEmail(contactEmail);
    if (reservedEmail) {
      return {
        success: false,
        error: 'This email belongs to an account awaiting deletion.',
        reason: 'email_unavailable',
      };
    }
  }

  const result = await registerUser(
    login,
    input.password,
    input.displayName,
    input.recoveryPhrase,
    { role, mustChangePassword },
  );
  if (!result.success || !result.user) {
    const reason =
      result.reason === 'exists'
        ? ('username_taken' as const)
        : result.reason === 'invalid_phrase'
          ? ('invalid_input' as const)
          : ('invalid_input' as const);
    return { success: false, error: result.error, reason };
  }

  const stored = await readStoredUser(result.user.uid);
  if (!stored) {
    return {
      success: false,
      error: 'Failed to read the new user.',
      reason: 'failed',
    };
  }
  return { success: true, user: toSummary(stored, 0) };
}
