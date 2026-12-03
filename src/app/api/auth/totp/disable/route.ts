import { NextResponse } from 'next/server';

import {
  appendSetCookies,
  appendSudoCookie,
  beginSudoRequest,
} from '@/lib/api/sudo';
import { totpFailureResponse } from '@/lib/api/totp';
import { notifyUserSecurityEvent } from '@/lib/mail/notify-user';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { clearSudo } from '@/lib/security/sudo';
import { disableTotp } from '@/lib/totp-service';

/** Выключить TOTP: подтверждение и действующий код/backup-код. */
export async function POST(request: Request) {
  const start = await beginSudoRequest<{
    currentPassword?: string;
    code?: string;
  }>(request, 'totp-disable');
  if (!start.ok) return start.response;

  const result = await disableTotp(
    start.session.uid,
    start.body.currentPassword,
    start.body.code,
    { reauthenticated: true },
  );
  if (!result.success) return totpFailureResponse(result);

  await revokeAllSessionsForUser(start.session.uid, start.session.jti);
  await notifyUserSecurityEvent(request, start.session.uid, 'totp_disabled');
  const response = NextResponse.json(result);
  appendSudoCookie(response, start.guard.issued);
  return appendSetCookies(response, await clearSudo(start.session));
}
