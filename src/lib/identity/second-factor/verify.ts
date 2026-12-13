import type { LocalUser } from '../../local-storage';
import { getMailRuntimeConfig } from '../../mail';
import { verifyEmailOtpCode } from '../../security/email-otp-store';
import {
  emailOtpBinding,
  isEmailOtpUsable,
} from '../../security/second-factors';
import { getStoredUser } from '../account/profile';
import { touchLastLogin } from '../internal';
import { toLocalUser } from '../sessions/snapshot';
import { verifyTotpForLogin } from './totp';

/**
 * Вторая ступень входа: проверка выбранного способа по uid из подписанного
 * challenge.
 *
 * Сессию выдаёт роут, здесь только проверка: способ перепроверяется заново,
 * потому что клиент мог соврать, а настройки — измениться за время challenge.
 */

/** Итог второй ступени: сессию выдаёт роут, здесь только проверка. */
export type SecondFactorVerifyResult =
  | { success: true; user: LocalUser }
  | {
      success: false;
      reason:
        | 'blocked'
        | 'method_unavailable'
        | 'totp_invalid'
        | 'totp_unavailable'
        | 'email_otp_invalid'
        | 'email_otp_expired'
        | 'email_otp_too_many_attempts';
      error: string;
    };

/**
 * Проверить второй фактор по uid из подписанного challenge.
 * `method` пришёл из тела запроса, но доступность способа проверяется здесь
 * заново: клиент мог соврать, а настройки — измениться за 5 минут challenge.
 */
export async function verifySecondFactor(
  uid: string,
  method: string,
  code: string | undefined,
  nowMs: number = Date.now(),
): Promise<SecondFactorVerifyResult> {
  const stored = await getStoredUser(uid);
  if (!stored) {
    return {
      success: false,
      reason: 'method_unavailable',
      error: 'This sign-in method is not available.',
    };
  }
  if (stored.isBlocked) {
    return {
      success: false,
      reason: 'blocked',
      error: 'This account is blocked by an administrator.',
    };
  }

  if (method === 'totp') {
    if (!stored.totp?.enabledAt) {
      return {
        success: false,
        reason: 'method_unavailable',
        error: 'This sign-in method is not available.',
      };
    }
    const outcome = await verifyTotpForLogin(stored, (code ?? '').trim());
    if (!outcome.success) {
      const reason = outcome.failure.reason;
      if (reason !== 'totp_invalid' && reason !== 'totp_unavailable') {
        return {
          success: false,
          reason: 'method_unavailable',
          error: 'This sign-in method is not available.',
        };
      }
      return {
        success: false,
        reason,
        error:
          outcome.failure.error ?? 'Invalid two-factor authentication code.',
      };
    }
    return {
      success: true,
      user: toLocalUser(await touchLastLogin(outcome.user)),
    };
  }

  if (method === 'email') {
    if (!isEmailOtpUsable(stored, getMailRuntimeConfig())) {
      return {
        success: false,
        reason: 'method_unavailable',
        error: 'This sign-in method is not available.',
      };
    }
    const result = await verifyEmailOtpCode(
      uid,
      code ?? '',
      emailOtpBinding(stored),
      nowMs,
    );
    if (result === 'ok') {
      return {
        success: true,
        user: toLocalUser(await touchLastLogin(stored)),
      };
    }
    if (result === 'too_many_attempts') {
      return {
        success: false,
        reason: 'email_otp_too_many_attempts',
        error: 'Too many wrong codes. Request a new one.',
      };
    }
    if (result === 'invalid') {
      return {
        success: false,
        reason: 'email_otp_invalid',
        error: 'Invalid sign-in code.',
      };
    }
    return {
      success: false,
      reason: 'email_otp_expired',
      error: 'The sign-in code has expired. Request a new one.',
    };
  }

  return {
    success: false,
    reason: 'method_unavailable',
    error: 'This sign-in method is not available.',
  };
}
