import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

import { jsonError, rateLimited } from '@/lib/api/respond';
import {
  normalizeDisplayToken,
  resolvePartyDisplay,
} from '@/lib/parties/display';
import { buildDisplayPayload } from '@/lib/parties/display-payload';
import {
  DISPLAY_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';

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

const SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};

function displayNotFound(): NextResponse {
  return jsonError(
    404,
    'Display link not found.',
    'not_found',
    SECURITY_HEADERS,
  );
}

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
  const limiter = getAuthRateLimiter();
  const decision = limiter.check(
    rateLimitKey('display', request),
    DISPLAY_RATE_LIMIT,
  );
  if (!decision.allowed) {
    return rateLimited(decision.retryAfterSeconds);
  }

  const { token } = await params;
  const canonical = normalizeDisplayToken(token);
  if (!canonical) return displayNotFound();
  const resolved = await resolvePartyDisplay(canonical);
  if (!resolved) return displayNotFound();

  const payload = await buildDisplayPayload(resolved.party);
  const body = JSON.stringify({ success: true, display: payload });
  const etag = `"${crypto.createHash('sha256').update(body, 'utf8').digest('hex').slice(0, 32)}"`;

  if (hasMatchingEtag(request.headers.get('if-none-match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: { ...SECURITY_HEADERS, ETag: etag },
    });
  }

  return new NextResponse(body, {
    status: 200,
    headers: {
      ...SECURITY_HEADERS,
      ETag: etag,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}
