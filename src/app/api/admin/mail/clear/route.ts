import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { jsonError } from '@/lib/api/respond';
import {
  clearFailedMail,
  clearMailQueue,
  resetMailStatistics,
} from '@/lib/mail/outbox';
import { readAuthJson } from '@/lib/security/payload';

/**
 * ─── LANDMARK: ADMIN MAIL CLEAR ─────────────────────────────────────────────
 * Ручная уборка: `queue` — удалить неотправленные (outbox+sending),
 * `failed` — удалить неудачные письма, `stats` — сбросить счётчики и
 * последнюю ошибку. `sent` и idempotency-ключи не трогаются, поэтому история
 * отправок и защита от повторной кампании сохраняются.
 */
export async function POST(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { scope } = parsedBody.body as { scope?: unknown };
  if (scope !== 'queue' && scope !== 'failed' && scope !== 'stats') {
    return jsonError(400, 'Unknown clear scope.', 'invalid_input');
  }

  if (scope === 'queue') {
    return NextResponse.json({
      success: true,
      removed: await clearMailQueue(),
    });
  }
  if (scope === 'failed') {
    return NextResponse.json({
      success: true,
      removed: await clearFailedMail(),
    });
  }
  return NextResponse.json({
    success: true,
    removed: await resetMailStatistics(),
  });
}
