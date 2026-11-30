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

export type ReAuthResult =
  | { success: true; user: StoredUser }
  | { success: false; reason: ReAuthFailureReason; error: string };

function failure(
  reason: ReAuthFailureReason,
  error: string,
): { success: false; reason: ReAuthFailureReason; error: string } {
  return { success: false, reason, error };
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

  if (!user.totp?.enabledAt) {
    return { success: true, user };
  }

  const key = getTotpKey();
  if (!key) {
    return failure(
      'totp_unavailable',
      'Two-factor authentication is temporarily unavailable.',
    );
  }
  const secret = decryptTotpSecret(user.totp.secret, key, uid);
  if (!secret) {
    return failure(
      'totp_unavailable',
      'Two-factor authentication is temporarily unavailable.',
    );
  }

  const candidate = code ?? '';
  const valid =
    verifyTotpCode(secret, candidate, Date.now()) !== null ||
    findBackupCodeIndex(candidate, user.totpBackupCodes ?? [], key, uid) !== -1;
  if (!valid) {
    return failure('totp_invalid', 'Invalid two-factor authentication code.');
  }

  return { success: true, user };
}
