import { readStoredUser, type StoredUser } from '../user-schema';
import { verifyPasswordAsync } from './password';
import {
  decryptTotpSecret,
  findBackupCodeIndex,
  getTotpKey,
  verifyTotpCode,
} from './totp';

/**
 * ─── LANDMARK: RE-AUTH ──────────────────────────────────────────────────────
 * Повторная проверка владельца для сильных действий (удаление почты, смена
 * email-логина): текущий пароль плюс второй фактор, если TOTP включён.
 *
 * Украденная cookie сама по себе не должна уводить почтовый канал или
 * позволять стереть контакт. Пароль проверяется по актуальному файлу;
 * TOTP-код — по расшифрованному секрету, backup-код — по хэшам. Код не
 * сжигается: это подтверждение действия, а не вход.
 */

export type ReAuthFailureReason =
  'not_found' | 'invalid_password' | 'totp_unavailable' | 'totp_invalid';

export type SecondFactorResult =
  | { ok: true }
  | { ok: false; reason: 'totp_unavailable' | 'totp_invalid'; error: string };

export type ReAuthResult =
  | { success: true; user: StoredUser }
  | { success: false; reason: ReAuthFailureReason; error: string };

function failure(
  reason: ReAuthFailureReason,
  error: string,
): { success: false; reason: ReAuthFailureReason; error: string } {
  return { success: false, reason, error };
}

/**
 * Проверить второй фактор для уже прочитанного профиля. Вынесено отдельно:
 * удаление аккаунта проверяет пароль под локом, но код должен проверяться
 * тем же кодом и с теми же причинами, что и остальное re-auth.
 */
export async function verifySecondFactor(
  user: StoredUser,
  code: string | undefined,
): Promise<SecondFactorResult> {
  if (!user.totp?.enabledAt) return { ok: true };

  const key = getTotpKey();
  if (!key) {
    return {
      ok: false,
      reason: 'totp_unavailable',
      error: 'Two-factor authentication is temporarily unavailable.',
    };
  }
  const secret = decryptTotpSecret(user.totp.secret, key, user.uid);
  if (!secret) {
    return {
      ok: false,
      reason: 'totp_unavailable',
      error: 'Two-factor authentication is temporarily unavailable.',
    };
  }

  const candidate = code ?? '';
  const valid =
    verifyTotpCode(secret, candidate, Date.now()) !== null ||
    findBackupCodeIndex(
      candidate,
      user.totpBackupCodes ?? [],
      key,
      user.uid,
    ) !== -1;
  if (!valid) {
    return {
      ok: false,
      reason: 'totp_invalid',
      error: 'Invalid two-factor authentication code.',
    };
  }
  return { ok: true };
}

export async function verifyPasswordAndSecondFactor(
  uid: string,
  password: string | undefined,
  code: string | undefined,
): Promise<ReAuthResult> {
  if (!password) {
    return failure('invalid_password', 'Current password is incorrect.');
  }
  const user = await readStoredUser(uid);
  if (!user) return failure('not_found', 'User not found.');

  const check = await verifyPasswordAsync(user.passwordHash, password);
  if (!check.valid) {
    return failure('invalid_password', 'Current password is incorrect.');
  }

  const second = await verifySecondFactor(user, code);
  if (!second.ok) return failure(second.reason, second.error);

  return { success: true, user };
}
