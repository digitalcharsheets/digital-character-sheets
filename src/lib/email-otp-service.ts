import { withDataLock } from './data-lock';
import { getMailRuntimeConfig } from './mail/config';
import { revokeEmailOtpCode } from './security/email-otp-store';
import { verifyPasswordAndSecondFactor } from './security/re-auth';
import {
  readStoredUser,
  writeStoredUser,
  type StoredUser,
} from './user-schema';

/**
 * ─── LANDMARK: EMAIL OTP SETTINGS ───────────────────────────────────────────
 * Включение и выключение второго фактора по почте — сильное действие, поэтому
 * требует пароль и, если TOTP включён, действующий код. TOTP-предусловие не
 * обязательное: почта может быть единственным вторым фактором, и тогда потеря
 * ящика закрывает вход — восстановление остаётся по фразе.
 *
 * Включение проверяет то, без чего способ не заработает: готовый почтовый
 * канал, подтверждённый и не отбитый адрес, отсутствие незавершённой смены
 * адреса. Сервер проверяет это же при каждой отправке кода — настройки
 * успевают измениться между включением и входом.
 *
 * Выключение гасит выданные коды: код, отправленный до выключения, не должен
 * сработать после.
 */

/** Причины, у которых есть свой текст ниже. */
type EmailOtpSettingsProblem =
  | 'mail_unavailable'
  | 'contact_missing'
  | 'contact_unverified'
  | 'contact_bounced'
  | 'pending_contact_email'
  | 'already_enabled'
  | 'already_disabled';

export type EmailOtpFailureReason =
  | 'not_found'
  | 'invalid_password'
  | 'totp_unavailable'
  | 'totp_invalid'
  | EmailOtpSettingsProblem;

export type EmailOtpResult =
  | { success: true }
  | { success: false; reason: EmailOtpFailureReason; error: string };

function failure(reason: EmailOtpFailureReason, error: string): EmailOtpResult {
  return { success: false, reason, error };
}

/** Что мешает включить способ при текущем профиле. */
function contactProblem(user: StoredUser): EmailOtpSettingsProblem | null {
  if (!user.contactEmail) return 'contact_missing';
  if (!user.contactEmailVerifiedAt) return 'contact_unverified';
  if (user.contactEmailStatus === 'bounced') return 'contact_bounced';
  if (user.pendingContactEmail) return 'pending_contact_email';
  return null;
}

const PROBLEM_TEXT: Record<EmailOtpSettingsProblem, string> = {
  mail_unavailable: 'Email is not enabled on this installation.',
  contact_missing: 'Add an email address to the account first.',
  contact_unverified: 'Confirm the email address first.',
  contact_bounced: 'The email address is not accepting mail.',
  pending_contact_email: 'Confirm the new email address first.',
  already_enabled: 'Sign-in codes by email are already enabled.',
  already_disabled: 'Sign-in codes by email are not enabled.',
};

export async function enableEmailOtp(
  uid: string,
  currentPassword: string | undefined,
  code: string | undefined,
  options: { reauthenticated?: boolean } = {},
): Promise<EmailOtpResult> {
  if (!options.reauthenticated) {
    const auth = await verifyPasswordAndSecondFactor(
      uid,
      currentPassword,
      code,
    );
    if (!auth.success) {
      return failure(auth.reason, auth.error);
    }
  }
  const mail = getMailRuntimeConfig();
  if (!mail.enabled || !mail.available) {
    return failure('mail_unavailable', PROBLEM_TEXT.mail_unavailable);
  }

  return withDataLock(async (): Promise<EmailOtpResult> => {
    const user = await readStoredUser(uid);
    if (!user) return failure('not_found', 'User not found.');
    const problem = contactProblem(user);
    if (problem) return failure(problem, PROBLEM_TEXT[problem]);
    if (user.emailOtpEnabled) {
      return failure('already_enabled', PROBLEM_TEXT.already_enabled);
    }
    const now = new Date().toISOString();
    await writeStoredUser(uid, {
      ...user,
      emailOtpEnabled: true,
      emailOtpEnabledAt: now,
      updatedAt: now,
    });
    return { success: true };
  });
}

export async function disableEmailOtp(
  uid: string,
  currentPassword: string | undefined,
  code: string | undefined,
  options: { reauthenticated?: boolean } = {},
): Promise<EmailOtpResult> {
  if (!options.reauthenticated) {
    const auth = await verifyPasswordAndSecondFactor(
      uid,
      currentPassword,
      code,
    );
    if (!auth.success) {
      return failure(auth.reason, auth.error);
    }
  }

  const result = await withDataLock(async (): Promise<EmailOtpResult> => {
    const user = await readStoredUser(uid);
    if (!user) return failure('not_found', 'User not found.');
    if (!user.emailOtpEnabled) {
      return failure('already_disabled', PROBLEM_TEXT.already_disabled);
    }
    const updated = { ...user };
    updated.emailOtpEnabled = false;
    delete updated.emailOtpEnabledAt;
    updated.updatedAt = new Date().toISOString();
    await writeStoredUser(uid, updated);
    return { success: true };
  });

  // Коды гасим после лока: `revokeEmailOtpCode` берёт его сам, а вложенный
  // лок — это взаимоблокировка.
  if (result.success) await revokeEmailOtpCode(uid);
  return result;
}
