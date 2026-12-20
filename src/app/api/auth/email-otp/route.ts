import { NextResponse } from 'next/server';

import { jsonError } from '@/lib/api/respond';
import {
  appendSetCookies,
  appendSudoCookie,
  beginSudoRequest,
} from '@/lib/api/sudo';
import { disableEmailOtp, enableEmailOtp } from '@/lib/email-otp-service';
import { logInfo } from '@/lib/log';
import { notifyUserSecurityEvent } from '@/lib/mail';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { clearSudo } from '@/lib/security/sudo';

/**
 * ─── LANDMARK: EMAIL OTP API ────────────────────────────────────────────────
 * POST   /api/auth/email-otp — включить второй фактор по почте;
 * DELETE /api/auth/email-otp — выключить.
 *
 * Оба действия принимают действующее окно sudo или, переходно, пароль и код.
 * После смены набора факторов остальные сессии гасятся, а окно sudo
 * снимается: они проходили вход по старым правилам.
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
    options: { reauthenticated?: boolean },
  ) => Promise<Awaited<ReturnType<typeof enableEmailOtp>>>,
  limitAction: string,
  enabling: boolean,
): Promise<NextResponse> {
  const start = await beginSudoRequest<{
    currentPassword?: string;
    code?: string;
  }>(request, limitAction);
  if (!start.ok) return start.response;

  const result = await action(
    start.session.uid,
    start.body.currentPassword,
    start.body.code,
    { reauthenticated: true },
  );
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
  await revokeAllSessionsForUser(start.session.uid, start.session.jti);
  await notifyUserSecurityEvent(
    request,
    start.session.uid,
    enabling ? 'email_otp_enabled' : 'email_otp_disabled',
  );
  logInfo(enabling ? 'auth.email_otp.enabled' : 'auth.email_otp.disabled', {
    uid: start.session.uid,
  });
  const response = NextResponse.json({ success: true });
  appendSudoCookie(response, start.guard.issued);
  // Набор факторов изменился: окно sudo снимаем.
  return appendSetCookies(response, await clearSudo(start.session));
}
