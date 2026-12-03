import { NextResponse } from 'next/server';

import { mailChannelError } from '@/lib/api/mail';
import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, unauthorized } from '@/lib/api/respond';
import {
  appendSetCookies,
  appendSudoCookie,
  sudoFailureResponse,
} from '@/lib/api/sudo';
import { getInstanceConfig } from '@/lib/config';
import { withDataLock } from '@/lib/data-lock';
import { normalizeEmail } from '@/lib/mail/address';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import {
  lookupEmailOwner,
  readEmailIndexForUpdate,
} from '@/lib/mail/email-index';
import { mailLocale } from '@/lib/mail/locale';
import { revokeEmailTokensForUser } from '@/lib/mail/tokens';
import { enqueueVerifyEmail } from '@/lib/mail/verify-flow';
import { readAuthJson } from '@/lib/security/payload';
import {
  accountRateLimitKey,
  EMAIL_ADD_RATE_LIMIT,
  EMAIL_VERIFY_COOLDOWN_RATE_LIMIT,
  EMAIL_VERIFY_DAILY_RATE_LIMIT,
  EMAIL_VERIFY_IP_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { requireSudo } from '@/lib/security/require-sudo';
import { clearSudo } from '@/lib/security/sudo';
import { getStoredUser } from '@/lib/server-auth';
import { getActiveSession } from '@/lib/session';
import { writeStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: ADD EMAIL TO PROFILE ─────────────────────────────────────────
 * Добавить почтовый контакт без смены логина — например, вернуть удалённый
 * адрес. Это сильное действие: нужен текущий пароль и, при TOTP, код.
 * Адрес попадает в `pendingContactEmail` и становится контактом только после
 * подтверждения по ссылке; логин и вход не меняются.
 *
 * Адрес должен быть свободен в индексе подтверждённых адресов. Письмо уходит
 * сразу; повторная отправка — обычным verify/resend с теми же лимитами
 * (60 секунд, 5 за 15 минут и 5 в сутки на аккаунт, 20 в час на IP).
 */
export async function POST(request: Request) {
  const session = await getActiveSession(request);
  if (!session) return unauthorized();
  const uid = session.uid;

  const mail = getMailRuntimeConfig();
  const mailError = mailChannelError(mail);
  if (mailError) return mailError;

  const limiter = getAuthRateLimiter();
  const accountCheck = limiter.check(
    accountRateLimitKey('email-add', uid),
    EMAIL_ADD_RATE_LIMIT,
  );
  if (!accountCheck.allowed) return tooManyRequests(accountCheck);

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { email, currentPassword, code } = parsedBody.body as {
    email?: string;
    currentPassword?: string;
    code?: string;
  };
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return jsonError(400, 'Enter a valid email address.', 'invalid_email');
  }

  const guard = await requireSudo(request, session, {
    currentPassword,
    code,
  });
  if (!guard.ok) return sudoFailureResponse(guard);

  // Те же окна, что у кнопки подтверждения: добавление не должно обходить
  // ограничения на частоту писем.
  for (const check of [
    {
      key: accountRateLimitKey('email-verify-cooldown', uid),
      rule: EMAIL_VERIFY_COOLDOWN_RATE_LIMIT,
    },
    {
      key: accountRateLimitKey('email-verify-daily', uid),
      rule: EMAIL_VERIFY_DAILY_RATE_LIMIT,
    },
    {
      key: rateLimitKey('email-verify-ip', request),
      rule: EMAIL_VERIFY_IP_RATE_LIMIT,
    },
  ]) {
    const decision = limiter.check(check.key, check.rule);
    if (!decision.allowed) return tooManyRequests(decision);
  }

  const owner = await lookupEmailOwner(normalized);
  if (owner && owner !== uid) {
    return jsonError(409, 'This address cannot be used.', 'email_unavailable');
  }

  const updated = await withDataLock(async () => {
    const user = await getStoredUser(uid);
    if (!user) return null;
    if (normalizeEmail(user.contactEmail)) return { exists: true as const };

    const index = await readEmailIndexForUpdate();
    const indexOwner = index.emails[normalized];
    if (indexOwner && indexOwner !== uid) return { exists: false as const };

    const now = new Date().toISOString();
    const next = {
      ...user,
      pendingContactEmail: normalized,
      pendingContactEmailRequestedAt: now,
      updatedAt: now,
    };
    await writeStoredUser(uid, next);
    return { exists: false as const, user: next };
  });

  if (!updated) return unauthorized();
  if (updated.exists || !updated.user) {
    return jsonError(
      409,
      'The account already has an email address.',
      'email_exists',
    );
  }

  await revokeEmailTokensForUser(uid, 'verify');
  try {
    await enqueueVerifyEmail({
      uid,
      user: updated.user,
      locale: mailLocale(request, updated.user),
      publicName: getInstanceConfig().instance.publicName,
      publicUrl: mail.publicUrl,
    });
  } catch (error) {
    console.error(
      '[dcs] mail: добавление почты не поставило письмо —',
      error instanceof Error ? error.message : error,
    );
    return jsonError(
      500,
      'An unexpected error occurred.',
      'mail_enqueue_failed',
    );
  }

  const response = NextResponse.json({
    success: true,
    pendingContactEmail: normalized,
  });
  appendSudoCookie(response, guard.issued);
  // Контакт восстановления изменился: окно sudo больше не действует.
  return appendSetCookies(response, await clearSudo(session));
}
