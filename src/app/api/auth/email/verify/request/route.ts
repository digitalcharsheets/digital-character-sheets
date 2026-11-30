import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, unauthorized } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { mailLocale } from '@/lib/mail/locale';
import {
  enqueueVerifyEmail,
  resolveVerifyTarget,
} from '@/lib/mail/verify-flow';
import {
  accountRateLimitKey,
  EMAIL_VERIFY_COOLDOWN_RATE_LIMIT,
  EMAIL_VERIFY_DAILY_RATE_LIMIT,
  EMAIL_VERIFY_IP_RATE_LIMIT,
  EMAIL_VERIFY_REQUEST_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getStoredUser } from '@/lib/server-auth';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: EMAIL VERIFY REQUEST ─────────────────────────────────────────
 * Отправить письмо подтверждения на `pendingContactEmail` или `contactEmail`.
 * Письмо уходит только по кнопке, никогда автоматически.
 *
 * Лимиты: одно письмо в 60 секунд, 5 за 15 минут и 5 в сутки на аккаунт,
 * 20 в час на IP. Повторная отправка гасит предыдущий токен.
 *
 * 503 `mail_disabled` — почта выключена в конфиге; 503 `mail_unavailable` —
 * включена, но настроена неполно; 400 `no_email` — у аккаунта нет адреса.
 */
export async function POST(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const mail = getMailRuntimeConfig();
  if (!mail.enabled) {
    return jsonError(503, 'Mail is disabled.', 'mail_disabled');
  }
  if (!mail.available) {
    return jsonError(503, 'Mail is unavailable.', 'mail_unavailable');
  }

  const user = await getStoredUser(uid);
  if (!user) return unauthorized();
  if (!resolveVerifyTarget(user)) {
    return jsonError(400, 'Account has no email address.', 'no_email');
  }

  const limiter = getAuthRateLimiter();
  const checks: Array<{
    key: string;
    rule: typeof EMAIL_VERIFY_REQUEST_RATE_LIMIT;
  }> = [
    {
      key: accountRateLimitKey('email-verify-cooldown', uid),
      rule: EMAIL_VERIFY_COOLDOWN_RATE_LIMIT,
    },
    {
      key: accountRateLimitKey('email-verify-daily', uid),
      rule: EMAIL_VERIFY_DAILY_RATE_LIMIT,
    },
    {
      key: accountRateLimitKey('email-verify-request', uid),
      rule: EMAIL_VERIFY_REQUEST_RATE_LIMIT,
    },
    {
      key: rateLimitKey('email-verify-ip', request),
      rule: EMAIL_VERIFY_IP_RATE_LIMIT,
    },
  ];
  for (const check of checks) {
    const decision = limiter.check(check.key, check.rule);
    if (!decision.allowed) return tooManyRequests(decision);
  }

  try {
    const queued = await enqueueVerifyEmail({
      uid,
      user,
      locale: mailLocale(request, user),
      publicName: getInstanceConfig().instance.publicName,
      publicUrl: mail.publicUrl,
    });
    return NextResponse.json({
      success: true,
      expiresAt: queued.expiresAt,
    });
  } catch (error) {
    console.error(
      '[dcs] mail: не удалось поставить подтверждение в очередь —',
      error instanceof Error ? error.message : error,
    );
    return jsonError(
      500,
      'An unexpected error occurred.',
      'mail_enqueue_failed',
    );
  }
}
