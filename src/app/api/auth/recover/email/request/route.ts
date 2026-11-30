import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { mailRequestLocale } from '@/lib/mail/locale';
import { requestEmailPasswordReset } from '@/lib/mail/reset';
import { readAuthJson } from '@/lib/security/payload';
import {
  accountRateLimitKey,
  EMAIL_RESET_REQUEST_IP_RATE_LIMIT,
  EMAIL_RESET_REQUEST_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: EMAIL RESET REQUEST ──────────────────────────────────────────
 * Запрос сброса по логину или подтверждённому email. Ответ всегда одинаковый:
 * существование аккаунта, наличие и подтверждение адреса, блокировка не
 * раскрываются. Лимиты: 3 в час на identifier-hash, 10 в час на IP.
 *
 * При выключенной или неполной почте — 503, форма на странице не работает.
 */
export async function POST(request: Request) {
  const mail = getMailRuntimeConfig();
  if (!mail.enabled) {
    return jsonError(503, 'Mail is disabled.', 'mail_disabled');
  }
  if (!mail.available) {
    return jsonError(503, 'Mail is unavailable.', 'mail_unavailable');
  }

  const limiter = getAuthRateLimiter();
  const ipCheck = limiter.check(
    rateLimitKey('email-reset-request', request),
    EMAIL_RESET_REQUEST_IP_RATE_LIMIT,
  );
  if (!ipCheck.allowed) return tooManyRequests(ipCheck);

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { identifier } = parsedBody.body as { identifier?: string };
  if (typeof identifier !== 'string' || identifier.trim() === '') {
    return jsonError(400, 'Enter a login or email address.', 'invalid_input');
  }

  const identifierHash = crypto
    .createHash('sha256')
    .update(identifier.trim().toLowerCase(), 'utf8')
    .digest('hex');
  const accountCheck = limiter.check(
    accountRateLimitKey('email-reset-request', identifierHash),
    EMAIL_RESET_REQUEST_RATE_LIMIT,
  );
  if (!accountCheck.allowed) return tooManyRequests(accountCheck);

  try {
    await requestEmailPasswordReset({
      identifier,
      locale: mailRequestLocale(request),
      publicName: getInstanceConfig().instance.publicName,
      publicUrl: mail.publicUrl,
    });
  } catch (error) {
    console.error(
      '[dcs] mail: запрос сброса не обработан —',
      error instanceof Error ? error.message : error,
    );
  }

  // Фиксированная пауза сглаживает разницу «нашли/не нашли».
  await new Promise((resolve) => setTimeout(resolve, 150));
  return NextResponse.json({ success: true });
}
