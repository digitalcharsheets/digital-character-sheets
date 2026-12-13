import { withDataLock } from '../../data-lock';
import { revokeEmailOtpCode } from '../../security/email-otp-store';
import {
  hashPasswordAsync,
  passwordPolicyError,
} from '../../security/password';
import { hashRecoveryPhraseAsync } from '../../security/phrase';
import { phrasePolicyError } from '../../security/phrase-policy';
import { revokeAllSessionsForUser } from '../../security/sessions';
import {
  consumeRecoveryToken,
  revokeRecoveryTokensForUser,
} from '../../security/tokens';
import { writeStoredUser, type StoredUser } from '../../user-schema';
import { getStoredUser } from '../account/profile';

export type ResetWithTokenReason =
  'invalid_token' | 'invalid_input' | 'invalid_phrase' | 'failed';

export interface ResetWithTokenResult {
  success: boolean;
  uid?: string;
  reason?: ResetWithTokenReason;
  error?: string;
}

/**
 * ─── LANDMARK: RESET BY TOKEN ───────────────────────────────────────────────
 * Сменить пароль (и, если передана, фразу) по одноразовому токену из
 * `recover/verify`. Логин здесь не принимается: он ничего не доказывает.
 *
 * Порядок: сначала гасим токен, затем пишем профиль. Если запись не удалась,
 * токен уже сгорел — пользователь повторит проверку фразы (она ему известна)
 * и получит новый. Обратный порядок был бы хуже: живой токен после смены
 * пароля — это второй ключ к аккаунту.
 */
export async function resetCredentialsWithToken(
  token: string,
  newPassword: string,
  newRecoveryPhrase?: string,
): Promise<ResetWithTokenResult> {
  const policyError = passwordPolicyError(newPassword);
  if (policyError) {
    return { success: false, reason: 'invalid_input', error: policyError };
  }
  if (newRecoveryPhrase !== undefined && newRecoveryPhrase.trim() !== '') {
    const phraseError = phrasePolicyError(newRecoveryPhrase);
    if (phraseError) {
      return {
        success: false,
        reason: 'invalid_phrase',
        error: phraseError,
      };
    }
  }

  const consumed = await consumeRecoveryToken(token);
  if (!consumed.success) {
    return {
      success: false,
      reason: 'invalid_token',
      error: 'Recovery token is invalid or expired.',
    };
  }

  try {
    const result = await withDataLock(
      async (): Promise<ResetWithTokenResult> => {
        const stored = await getStoredUser(consumed.uid);
        if (!stored || stored.isBlocked) {
          // Заблокированный не должен менять пароль/фразу даже по токену:
          // токен уже сожжён выше, ответ не отличается от невалидного.
          return {
            success: false,
            reason: 'invalid_token',
            error: 'Recovery token is invalid or expired.',
          };
        }

        const updated: StoredUser = {
          ...stored,
          passwordHash: await hashPasswordAsync(newPassword),
          updatedAt: new Date().toISOString(),
        };
        if (
          newRecoveryPhrase !== undefined &&
          newRecoveryPhrase.trim() !== ''
        ) {
          updated.recoveryPhrase =
            await hashRecoveryPhraseAsync(newRecoveryPhrase);
        }
        // `email` — legacy-поле логина: логин живёт в `username`.
        delete updated.email;
        // Временный пароль, выданный администратором, больше не действует.
        delete updated.mustChangePassword;
        // Восстановление доступа отключает оба способа второго фактора: иначе
        // потеря устройства или почты оставила бы аккаунт без входа даже
        // после сброса пароля.
        delete updated.totp;
        delete updated.totpBackupCodes;
        updated.emailOtpEnabled = false;
        delete updated.emailOtpEnabledAt;

        await writeStoredUser(consumed.uid, updated);
        return { success: true, uid: consumed.uid };
      },
    );

    // Секреты сменились: гасим остальные токены и все живые сессии аккаунта.
    // Восстановление доступа — это «вернуть контроль», а не «войти на устройстве
    // злоумышленника»: создание сессии здесь и не предусмотрено.
    if (result.success) {
      try {
        await revokeRecoveryTokensForUser(consumed.uid);
        await revokeAllSessionsForUser(consumed.uid);
        await revokeEmailOtpCode(consumed.uid);
      } catch (e) {
        console.error('Failed to revoke recovery credentials:', e);
      }
    }
    return result;
  } catch (e) {
    console.error('Error resetting credentials:', e);
    return {
      success: false,
      reason: 'failed',
      error: 'Failed to reset credentials.',
    };
  }
}
