import { NextResponse } from 'next/server';

import {
  appendSetCookies,
  appendSudoCookie,
  beginSudoRequest,
} from '@/lib/api/sudo';
import { totpFailureResponse } from '@/lib/api/totp';
import { notifyUserSecurityEvent } from '@/lib/mail/notify-user';
import { clearSudo } from '@/lib/security/sudo';
import { regenerateBackupCodes } from '@/lib/totp-service';

/** Перегенерировать backup-коды; старые сразу перестают работать. */
export async function POST(request: Request) {
  const start = await beginSudoRequest<{
    currentPassword?: string;
    code?: string;
  }>(request, 'totp-backup-codes', { allowPasswordOnly: true });
  if (!start.ok) return start.response;

  const result = await regenerateBackupCodes(
    start.session.uid,
    start.body.currentPassword,
    { reauthenticated: true },
  );
  if (!result.success) return totpFailureResponse(result);
  await notifyUserSecurityEvent(request, start.session.uid, 'backup_codes');
  const response = NextResponse.json(result);
  appendSudoCookie(response, start.guard.issued);
  // Старые backup-коды перестали работать: окно снимаем.
  return appendSetCookies(response, await clearSudo(start.session));
}
