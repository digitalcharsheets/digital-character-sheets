import { NextResponse } from 'next/server';

import {
  appendSetCookies,
  appendSudoCookie,
  beginSudoRequest,
} from '@/lib/api/sudo';
import { totpFailureResponse } from '@/lib/api/totp';
import { clearSudo } from '@/lib/security/sudo';
import { startTotpSetup } from '@/lib/totp-service';

/** Начать настройку TOTP: подтверждение + новый секрет (показывается один раз). */
export async function POST(request: Request) {
  const start = await beginSudoRequest<{
    currentPassword?: string;
    code?: string;
  }>(request, 'totp-setup', { allowPasswordOnly: true });
  if (!start.ok) return start.response;

  const result = await startTotpSetup(
    start.session.uid,
    start.body.currentPassword,
    { reauthenticated: true },
  );
  if (!result.success) return totpFailureResponse(result);

  const response = NextResponse.json(result);
  appendSudoCookie(response, start.guard.issued);
  return appendSetCookies(response, await clearSudo(start.session));
}
