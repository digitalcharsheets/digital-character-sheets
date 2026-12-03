import type { VerifiedSession } from '../session';
import { readStoredUser, type StoredUser } from '../user-schema';
import { verifyPasswordAsync } from './password';
import { verifyPasswordAndSecondFactor } from './re-auth';
import { issueSudo, readSudo, type IssuedSudo } from './sudo';

/**
 * ─── LANDMARK: REQUIRE SUDO ─────────────────────────────────────────────────
 * Единая проверка для защищённых ручек: либо действующая sudo-cookie, либо
 * (переходно, один релиз) `currentPassword` + `code` из тела. Тело не может
 * объявить себя подтверждённым: `reauthenticated` — только результат этой
 * функции, а не поле запроса.
 *
 * При успехе через пароль функция сама открывает окно и отдаёт `issued`,
 * чтобы старый клиент продолжил работать и получил cookie. При успехе через
 * cookie окно не продлевается.
 */

export type SudoFailureReason =
  | 'unauthorized'
  | 'sudo_required'
  | 'invalid_password'
  | 'totp_invalid'
  | 'totp_unavailable';

export interface RequireSudoCredentials {
  currentPassword?: string;
  code?: string;
  /**
   * Переходный фолбэк для ручек, которые до sudo требовали только пароль
   * (смена пароля/фразы, backup-коды, setup TOTP). Сохраняет поведение
   * старого клиента; новый клиент идёт через окно, где TOTP уже проверен.
   */
  allowPasswordOnly?: boolean;
}

export type RequireSudoResult =
  | {
      ok: true;
      user: StoredUser;
      reauthenticated: true;
      issued?: IssuedSudo;
      expiresAt?: string;
    }
  | {
      ok: false;
      reason: SudoFailureReason;
      error: string;
    };

function failure(
  reason: SudoFailureReason,
  error: string,
): Extract<RequireSudoResult, { ok: false }> {
  return { ok: false, reason, error };
}

export async function requireSudo(
  request: Request,
  session: VerifiedSession | null,
  credentials: RequireSudoCredentials = {},
): Promise<RequireSudoResult> {
  if (!session) return failure('unauthorized', 'Unauthorized.');

  const user = await readStoredUser(session.uid);
  if (!user || user.isBlocked) {
    return failure('unauthorized', 'Unauthorized.');
  }

  const active = await readSudo(request, session);
  if (active.active) {
    return {
      ok: true,
      user,
      reauthenticated: true,
      expiresAt: active.expiresAt,
    };
  }

  if (!credentials.currentPassword) {
    return failure('sudo_required', 'Re-authentication required.');
  }

  if (credentials.allowPasswordOnly) {
    const check = await verifyPasswordAsync(
      user.passwordHash,
      credentials.currentPassword,
    );
    if (!check.valid) {
      return failure('invalid_password', 'Current password is incorrect.');
    }
    // Сохраняем поведение старого клиента, но не выдаём окно, если включён
    // TOTP: иначе пароль без кода открыл бы все защищённые действия на 10 мин.
    if (user.totp?.enabledAt) {
      return { ok: true, user, reauthenticated: true };
    }
    const issued = await issueSudo(session);
    if (!issued) return failure('unauthorized', 'Unauthorized.');
    return {
      ok: true,
      user,
      reauthenticated: true,
      issued,
      expiresAt: issued.expiresAt,
    };
  }

  const auth = await verifyPasswordAndSecondFactor(
    session.uid,
    credentials.currentPassword,
    credentials.code,
  );
  if (!auth.success) {
    return failure(
      auth.reason === 'not_found' ? 'unauthorized' : auth.reason,
      auth.error,
    );
  }

  const issued = await issueSudo(session);
  if (!issued) return failure('unauthorized', 'Unauthorized.');

  return {
    ok: true,
    user,
    reauthenticated: true,
    issued,
    expiresAt: issued.expiresAt,
  };
}
