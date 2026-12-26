import { NextResponse } from 'next/server';

import { jsonError, rateLimited } from '@/lib/api/respond';
import {
  getAuthRateLimiter,
  rateLimitKey,
  type RateLimitRule,
} from '@/lib/security/rate-limit';

import {
  normalizeDisplayToken,
  resolvePartyDisplay,
  type ResolvedDisplay,
} from './link';

/**
 * ─── LANDMARK: DISPLAY REQUEST ACCESS ─────────────────────────────────────
 * Общий вход публичных display-маршрутов: лимит, нормализация токена и
 * разрешение ссылки. GET payload и SSE-поток отличаются только правилом
 * лимита и действием в ключе, а все отказы обязаны выглядеть одинаково,
 * поэтому проверка и 404 живут здесь, а не дублируются в двух route-файлах.
 */
export const DISPLAY_API_SECURITY_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
};

function displayNotFound(): NextResponse {
  return jsonError(
    404,
    'Display link not found.',
    'not_found',
    DISPLAY_API_SECURITY_HEADERS,
  );
}

type DisplayAccessResult =
  | { ok: true; token: string; resolved: ResolvedDisplay }
  | { ok: false; response: NextResponse };

/**
 * Проверить IP-лимит, разрешить bearer-токен и вернуть ссылку с партией.
 * Лимит проверяется до токена: анонимный перебор не должен доходить до
 * обхода каталога столов. Невалидный токен отвечает тем же 404, что и GET.
 */
export async function resolveDisplayAccess(
  request: Request,
  rawToken: string,
  action: string,
  rule: RateLimitRule,
): Promise<DisplayAccessResult> {
  const decision = getAuthRateLimiter().check(
    rateLimitKey(action, request),
    rule,
  );
  if (!decision.allowed) {
    return { ok: false, response: rateLimited(decision.retryAfterSeconds) };
  }

  const token = normalizeDisplayToken(rawToken);
  if (!token) return { ok: false, response: displayNotFound() };
  const resolved = await resolvePartyDisplay(token);
  if (!resolved) return { ok: false, response: displayNotFound() };

  return { ok: true, token, resolved };
}
