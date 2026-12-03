import { NextResponse } from 'next/server';

import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import {
  requireSudo,
  type RequireSudoResult,
  type SudoFailureReason,
} from '@/lib/security/require-sudo';
import type { IssuedSudo } from '@/lib/security/sudo';
import { getActiveSession, type VerifiedSession } from '@/lib/session';

import { jsonError, unauthorized } from './respond';

const STATUS: Record<SudoFailureReason, number> = {
  unauthorized: 401,
  sudo_required: 403,
  invalid_password: 403,
  totp_invalid: 403,
  totp_unavailable: 503,
};

/** Единый маппинг причин requireSudo в HTTP-ответ. */
export function sudoFailureResponse(failure: {
  reason: SudoFailureReason;
  error: string;
}): NextResponse {
  return jsonError(STATUS[failure.reason], failure.error, failure.reason);
}

/** Добавить Set-Cookie выданного окна (если был фолбэк по паролю). */
export function appendSudoCookie(
  response: NextResponse,
  issued: IssuedSudo | undefined,
): NextResponse {
  if (issued) response.headers.append('Set-Cookie', issued.cookieHeader);
  return response;
}

/** Добавить произвольные Set-Cookie (очистка sudo после смены секрета). */
export function appendSetCookies(
  response: NextResponse,
  headers: string[],
): NextResponse {
  for (const header of headers) response.headers.append('Set-Cookie', header);
  return response;
}

export interface SudoBody {
  currentPassword?: string;
  code?: string;
}

export type BeginSudoResult<T extends SudoBody> =
  | {
      ok: true;
      session: VerifiedSession;
      body: T;
      guard: Extract<RequireSudoResult, { ok: true }>;
    }
  | { ok: false; response: NextResponse };

/**
 * Общая первая половина защищённой ручки: сессия → rate limit → JSON →
 * requireSudo. Ручки с другим лимитом (почта) зовут шаги сами.
 */
export async function beginSudoRequest<T extends SudoBody>(
  request: Request,
  action: string,
  options: { allowPasswordOnly?: boolean } = {},
): Promise<BeginSudoResult<T>> {
  const session = await getActiveSession(request);
  if (!session) return { ok: false, response: unauthorized() };

  const limiter = getAuthRateLimiter().check(
    rateLimitKey(action, request, session.uid),
    AUTH_MUTATION_RATE_LIMIT,
  );
  if (!limiter.allowed) {
    return {
      ok: false,
      response: jsonError(
        429,
        'Too many attempts. Try again later.',
        'rate_limited',
        { 'Retry-After': String(limiter.retryAfterSeconds) },
      ),
    };
  }

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return {
      ok: false,
      response: jsonError(
        parsedBody.status,
        parsedBody.error,
        parsedBody.reason,
      ),
    };
  }

  const body = parsedBody.body as T;
  const guard = await requireSudo(request, session, {
    currentPassword: body.currentPassword,
    code: body.code,
    allowPasswordOnly: options.allowPasswordOnly,
  });
  if (!guard.ok) {
    return { ok: false, response: sudoFailureResponse(guard) };
  }

  return { ok: true, session, body, guard };
}
