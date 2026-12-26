import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

import {
  buildDisplayPayload,
  DISPLAY_API_SECURITY_HEADERS,
  resolveDisplayAccess,
} from '@/lib/display';
import { DISPLAY_RATE_LIMIT } from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: PUBLIC DISPLAY API (GET /api/display/<token>) ───────────────
 * Публичный read-only payload экрана игроков. Токен — bearer-credential:
 * проверяется на каждый запрос, поэтому отзыв, истечение, архив стола и
 * блокировка владельца действуют сразу.
 *
 * Все причины отказа дают один `404`: экран не должен подтверждать, что
 * чужой токен когда-то существовал. `ETag` считается по телу ответа, поэтому
 * опрос раз в 2–3 с получает `304` без тела, пока данные не изменились.
 * Кэширование запрещено целиком (`no-store`), страница помечена `noindex`,
 * Referer не отправляется.
 */

export const dynamic = 'force-dynamic';

function hasMatchingEtag(header: string | null, etag: string): boolean {
  if (header === null) return false;
  return header
    .split(',')
    .map((value) => value.trim().replace(/^W\//, ''))
    .some((value) => value === '*' || value === etag);
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const access = await resolveDisplayAccess(
    request,
    token,
    'display',
    DISPLAY_RATE_LIMIT,
  );
  if (!access.ok) return access.response;

  const payload = await buildDisplayPayload(access.resolved.party);
  const body = JSON.stringify({ success: true, display: payload });
  const etag = `"${crypto.createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 32)}"`;

  if (hasMatchingEtag(request.headers.get('if-none-match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: { ...DISPLAY_API_SECURITY_HEADERS, ETag: etag },
    });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...DISPLAY_API_SECURITY_HEADERS,
      ETag: etag,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
