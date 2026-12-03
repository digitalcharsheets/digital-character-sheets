import { NextResponse } from 'next/server';

import { readAuthJson } from '@/lib/security/payload';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { clearSudoCookieHeaders } from '@/lib/security/sudo';
import {
  clearSessionCookieHeaders,
  getSessionUid,
  revokeSessionFromRequest,
} from '@/lib/session';

/**
 * ─── LANDMARK: LOGOUT ───────────────────────────────────────────────────────
 * POST /api/auth/logout — выход. Гасит запись сессии (`jti`) на сервере и
 * стирает cookie, поэтому украденная копия cookie перестаёт работать сразу, а
 * не через 14 дней.
 *
 * Тело `{ "all": true }` — «выйти на всех устройствах»: гасятся все живые
 * сессии текущего uid.
 *
 * Статусы: 200 — вышли (в т.ч. если сессии уже не было); cookie стирается в
 * любом случае.
 */
export async function POST(request: Request) {
  let revokeAll = false;
  const parsedBody = await readAuthJson(request);
  if (parsedBody.ok) revokeAll = parsedBody.body.all === true;

  if (revokeAll) {
    const uid = await getSessionUid(request);
    if (uid) await revokeAllSessionsForUser(uid);
  } else {
    await revokeSessionFromRequest(request);
  }

  const response = NextResponse.json({ success: true });
  for (const header of [
    ...clearSessionCookieHeaders(),
    ...clearSudoCookieHeaders(),
  ]) {
    response.headers.append('Set-Cookie', header);
  }
  return response;
}
