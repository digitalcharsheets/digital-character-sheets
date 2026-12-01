import { NextResponse } from 'next/server';

import { jsonError, rateLimited } from '@/lib/api/respond';
import { disableEmailOtp, enableEmailOtp } from '@/lib/email-otp-service';
import { notifyUserSecurityEvent } from '@/lib/mail/notify-user';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { getSessionUid, readSession } from '@/lib/session';

/**
 * ─── LANDMARK: EMAIL OTP API ────────────────────────────────────────────────
 * POST   /api/auth/email-otp — включить второй фактор по почте;
 * DELETE /api/auth/email-otp — выключить.
 *
 * Оба действия требуют пароль и, если TOTP включён, действующий код: одной
 * сессии мало, иначе украденная cookie добавляла бы или убирала второй фактор.
 * После смены набора факторов остальные сессии гасятся — они проходили вход по
 * старым правилам.
 *
 * Событие фиксируется в журнале причины (без кодов и адресов) и уходит
 * владельцу письмом: включение чужой рукой — заметное изменение защиты.
 */
export async function POST(request: Request) {
  return mutate(request, enableEmailOtp, 'email-otp-enable', true);
}

export async function DELETE(request: Request) {
  return mutate(request, disableEmailOtp, 'email-otp-disable', false);
}

async function mutate(
  request: Request,
  action: (
    uid: string,
    password: string | undefined,
    code: string | undefined,
  ) => Promise<Awaited<ReturnType<typeof enableEmailOtp>>>,
  limitAction: string,
  enabling: boolean,
): Promise<NextResponse> {
  const uid = await getSessionUid(request);
  if (!uid) {
    return jsonError(401, 'Unauthorized.', 'unauthorized');
  }

  const limiter = getAuthRateLimiter().check(
    rateLimitKey(limitAction, request, uid),
    AUTH_MUTATION_RATE_LIMIT,
  );
  if (!limiter.allowed) {
    return rateLimited(limiter.retryAfterSeconds);
  }

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { currentPassword, code } = parsedBody.body as {
    currentPassword?: string;
    code?: string;
  };

  const result = await action(uid, currentPassword, code);
  if (!result.success) {
    const status =
      result.reason === 'not_found' || result.reason === 'invalid_password'
        ? 403
        : result.reason === 'totp_invalid'
          ? 403
          : result.reason === 'totp_unavailable'
            ? 503
            : result.reason === 'mail_unavailable'
              ? 503
              : result.reason === 'already_enabled' ||
                  result.reason === 'already_disabled'
                ? 409
                : 400;
    return jsonError(status, result.error, result.reason);
  }

  // Набор факторов изменился — остальные устройства должны пройти вход заново.
  await revokeAllSessionsForUser(uid, (await readSession(request))?.jti);
  await notifyUserSecurityEvent(
    request,
    uid,
    enabling ? 'email_otp_enabled' : 'email_otp_disabled',
  );
  console.info(
    `[security] ${enabling ? 'email-otp_enabled' : 'email-otp_disabled'}`,
  );
  return NextResponse.json({ success: true });
}
