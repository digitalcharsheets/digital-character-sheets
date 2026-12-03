import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import { appendSetCookies } from '@/lib/api/sudo';
import { totpFailureResponse } from '@/lib/api/totp';
import { notifyUserSecurityEvent } from '@/lib/mail/notify-user';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { clearSudo } from '@/lib/security/sudo';
import { getActiveSession } from '@/lib/session';
import { enableTotp } from '@/lib/totp-service';

/** Подтвердить код, включить TOTP и выдать backup-коды один раз. */
export async function POST(request: Request) {
  const session = await getActiveSession(request);
  if (!session) return unauthorized();
  const uid = session.uid;

  const limiter = getAuthRateLimiter().check(
    rateLimitKey('totp-enable', request, uid),
    AUTH_MUTATION_RATE_LIMIT,
  );
  if (!limiter.allowed) {
    return jsonError(
      429,
      'Too many attempts. Try again later.',
      'rate_limited',
      {
        'Retry-After': String(limiter.retryAfterSeconds),
      },
    );
  }

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { code } = parsedBody.body as { code?: string };
  const result = await enableTotp(uid, code);
  if (!result.success) return totpFailureResponse(result);

  // Второй фактор сменился — старые устройства должны подтвердить его заново.
  await revokeAllSessionsForUser(uid, session.jti);
  await notifyUserSecurityEvent(request, uid, 'totp_enabled');
  const response = NextResponse.json(result);
  // Набор факторов изменился: текущее окно sudo больше не действует.
  return appendSetCookies(response, await clearSudo(session));
}
