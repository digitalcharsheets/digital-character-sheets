import { withDataLock } from '../data-lock';
import { normalizeLogin } from '../ids';
import { hashPasswordAsync, passwordPolicyError } from '../security/password';
import { revokeAllSessionsForUser } from '../security/sessions';
import { revokeRecoveryTokensForUser } from '../security/tokens';
import { getStoredUser } from '../server-auth';
import { resolveLogin } from '../user-index';
import { writeStoredUser } from '../user-schema';
import { hashEmail, normalizeEmail } from './address';
import { lookupEmailOwner } from './email-index';
import { enqueueMail } from './outbox';
import { renderPasswordResetMail } from './templates/reset';
import {
  consumeEmailToken,
  hashEmailToken,
  issueEmailToken,
  revokeEmailTokensForUser,
} from './tokens';

/**
 * ─── LANDMARK: PASSWORD RESET BY EMAIL ──────────────────────────────────────
 * Сброс по подтверждённому адресу. Запрос всегда отвечает одинаково: не
 * различаем «нет аккаунта», «нет почты», «не подтверждён», «заблокирован» и
 * «письмо ушло». Токен живёт 30 минут, одноразовый и привязан к `emailHash`.
 *
 * Подтверждение сброса снимает TOTP и backup-коды (решение владельца: иначе
 * потерянный телефон запирает аккаунт), меняет пароль, гасит все сессии и
 * все recovery/email-токены. Сессия не создаётся.
 */

export interface RequestResetInput {
  identifier: string;
  locale: 'ru' | 'en';
  publicName: string;
  publicUrl: string;
}

export interface RequestResetResult {
  sent: boolean;
  uid?: string;
}

/** Найти аккаунт по логину, затем по подтверждённому адресу. */
async function findResetTarget(
  identifier: string,
): Promise<{ uid: string; email: string } | null> {
  const login = normalizeLogin(identifier);
  let uid = login ? await resolveLogin(login) : null;
  if (!uid) uid = await lookupEmailOwner(identifier);
  if (!uid) return null;

  const user = await getStoredUser(uid);
  if (!user) return null;
  if (user.isBlocked) return null;
  if (!user.contactEmailVerifiedAt) return null;
  if (user.contactEmailStatus === 'bounced') return null;
  const email = normalizeEmail(user.contactEmail);
  if (!email) return null;
  return { uid, email };
}

/**
 * Поставить письмо сброса, если аккаунт найден и пригоден. Вызывающий всегда
 * отвечает нейтрально; `sent` нужен только для логов/тестов.
 */
export async function requestEmailPasswordReset(
  input: RequestResetInput,
): Promise<RequestResetResult> {
  const target = await findResetTarget(input.identifier);
  if (!target) return { sent: false };

  const { token } = await issueEmailToken({
    uid: target.uid,
    kind: 'reset',
    email: target.email,
  });
  const tokenHash = hashEmailToken(token);
  const url = `${input.publicUrl}/reset-password#token=${encodeURIComponent(
    token,
  )}`;
  const rendered = renderPasswordResetMail({
    locale: input.locale,
    publicName: input.publicName,
    url,
  });

  const queued = await enqueueMail({
    uid: target.uid,
    to: target.email,
    locale: input.locale,
    kind: 'reset',
    recipientKind: 'contact',
    tokenHash,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    idempotencyKey: `reset:${target.uid}:${tokenHash}`,
  });
  if (!queued.queued) {
    await revokeEmailTokensForUser(target.uid, 'reset');
    return { sent: false, uid: target.uid };
  }
  return { sent: true, uid: target.uid };
}

export type ResetPasswordResult =
  | { success: true; uid: string }
  | {
      success: false;
      reason: 'invalid_token' | 'invalid_input';
      error: string;
    };

/**
 * Обменять reset-токен на новый пароль. Подтверждение сверяет `emailHash` с
 * текущим подтверждённым контактом: письмо, отправленное до смены адреса, не
 * сбрасывает пароль новому владельцу ящика.
 */
export async function resetPasswordWithEmailToken(
  token: string,
  newPassword: string,
  options: { nowMs?: number } = {},
): Promise<ResetPasswordResult> {
  const policyError = passwordPolicyError(newPassword);
  if (policyError) {
    return { success: false, reason: 'invalid_input', error: policyError };
  }

  const consumed = await consumeEmailToken(token, 'reset', {
    nowMs: options.nowMs,
  });
  if (!consumed.success) {
    return {
      success: false,
      reason: 'invalid_token',
      error: 'This link is invalid or has expired.',
    };
  }

  const updated = await withDataLock(async () => {
    const user = await getStoredUser(consumed.uid);
    if (!user) return null;
    const contact = normalizeEmail(user.contactEmail);
    if (
      !contact ||
      !user.contactEmailVerifiedAt ||
      hashEmail(contact) !== consumed.emailHash
    ) {
      return null;
    }

    const now = new Date().toISOString();
    const next = {
      ...user,
      passwordHash: await hashPasswordAsync(newPassword),
      updatedAt: now,
    };
    delete next.totp;
    delete next.totpBackupCodes;
    delete next.mustChangePassword;
    await writeStoredUser(consumed.uid, next);
    return { uid: consumed.uid };
  });

  if (!updated) {
    return {
      success: false,
      reason: 'invalid_token',
      error: 'This link is invalid or has expired.',
    };
  }

  // Пароль сменился — старые сессии и токены больше не действуют.
  await revokeAllSessionsForUser(updated.uid);
  await revokeRecoveryTokensForUser(updated.uid);
  await revokeEmailTokensForUser(updated.uid);
  return { success: true, uid: updated.uid };
}
