import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import { appendSudoCookie } from '@/lib/api/sudo';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { verifyPasswordAndSecondFactor } from '@/lib/security/re-auth';
import { clearSudo, issueSudo, readSudo } from '@/lib/security/sudo';
import { getActiveSession } from '@/lib/session';

/**
 * ─── LANDMARK: RE-AUTH (SUDO) ───────────────────────────────────────────────
 * POST   /api/auth/re-auth — проверить пароль (+TOTP) и открыть окно на
 *        10 минут; ставит httpOnly-cookie и возвращает `{active, expiresAt}`.
 * GET    /api/auth/re-auth — только состояние окна; cookie не читается JS.
 * DELETE /api/auth/re-auth — снять окно и стереть cookie.
 *
 * POST намеренно не переиспользует `requireSudo`: тот принял бы уже открытое
 * окно без пароля, а явное подтверждение должно проверять пароль каждый раз.
 * Авто-sudo после логина нет: cookie ставит только этот endpoint.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function POST(request: Request) {
  const session = await getActiveSession(request);
  if (!session) return unauthorized();

  const limiter = getAuthRateLimiter().check(
    rateLimitKey('re-auth', request, session.uid),
    AUTH_MUTATION_RATE_LIMIT,
  );
  if (!limiter.allowed) {
    return jsonError(
      429,
      'Too many attempts. Try again later.',
      'rate_limited',
      { 'Retry-After': String(limiter.retryAfterSeconds) },
    );
  }

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { currentPassword, code } = parsedBody.body as {
    currentPassword?: string;
    code?: string;
  };
  if (!currentPassword) {
    return jsonError(400, 'Password is required.', 'invalid_input');
  }

  const auth = await verifyPasswordAndSecondFactor(
    session.uid,
    currentPassword,
    code,
  );
  if (!auth.success) {
    return jsonError(
      auth.reason === 'totp_unavailable' ? 503 : 403,
      auth.error,
      auth.reason,
    );
  }

  const issued = await issueSudo(session);
  if (!issued) return unauthorized();

  const response = NextResponse.json(
    { success: true, active: true, expiresAt: issued.expiresAt },
    { headers: NO_STORE },
  );
  return appendSudoCookie(response, issued);
}

export async function GET(request: Request) {
  const session = await getActiveSession(request);
  if (!session) return unauthorized();

  const state = await readSudo(request, session);
  return NextResponse.json(
    {
      success: true,
      active: state.active,
      expiresAt: state.expiresAt,
    },
    { headers: NO_STORE },
  );
}

export async function DELETE(request: Request) {
  const session = await getActiveSession(request);
  if (!session) return unauthorized();

  const headers = await clearSudo(session);
  const response = NextResponse.json(
    { success: true, active: false },
    { headers: NO_STORE },
  );
  for (const header of headers) {
    response.headers.append('Set-Cookie', header);
  }
  return response;
}
