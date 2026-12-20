import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import { logFailure } from '@/lib/log';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { clearSudoCookieHeaders } from '@/lib/security/sudo';
import { clearSessionCookieHeaders, getActiveSession } from '@/lib/session';

import { deleteUserAccount } from './deletion';

/**
 * ─── LANDMARK: DELETE OWN ACCOUNT ──────────────────────────────────────────
 * Тело `DELETE` теряется на части прокси и клиентов, поэтому удаление
 * аккаунта — `POST /api/auth/profile/delete`; старый `DELETE` удалён.
 *
 * Удаление сильнее sudo: нужен текущий пароль и, при включённом втором
 * факторе, код. После успеха cookie сессии и sudo стираются в том же ответе.
 */
export async function deleteOwnAccount(
  request: Request,
): Promise<NextResponse> {
  try {
    const session = await getActiveSession(request);
    if (!session) return unauthorized();
    const uid = session.uid;

    const limiter = getAuthRateLimiter().check(
      rateLimitKey('profile-delete', request, uid),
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

    let password = '';
    let code = '';
    const parsedBody = await readAuthJson(request);
    if (!parsedBody.ok && parsedBody.status === 413) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }
    if (parsedBody.ok) {
      password =
        typeof parsedBody.body.password === 'string'
          ? parsedBody.body.password
          : '';
      code =
        typeof parsedBody.body.code === 'string' ? parsedBody.body.code : '';
    }

    if (!password.trim()) {
      return jsonError(400, 'Password is required.', 'invalid_input');
    }

    // Удаление всегда сильнее sudo: requireSudo здесь не вызывается, нужен
    // отдельный пароль и код второго фактора (если он включён).
    const result = await deleteUserAccount(uid, password, code);

    if (!result.success) {
      const status =
        result.reason === 'invalid_password' || result.reason === 'totp_invalid'
          ? 403
          : result.reason === 'totp_unavailable'
            ? 503
            : result.reason === 'not_found'
              ? 404
              : result.reason === 'failed'
                ? 500
                : 400;
      return jsonError(
        status,
        result.error || 'Failed to delete the account.',
        result.reason,
      );
    }

    const response = NextResponse.json({ success: true });
    // Сессия больше не нужна: профиля нет, cookie стираем сразу.
    for (const header of [
      ...clearSessionCookieHeaders(),
      ...clearSudoCookieHeaders(),
    ]) {
      response.headers.append('Set-Cookie', header);
    }
    return response;
  } catch (error) {
    logFailure('account.delete.failed', error);
    return jsonError(500, 'An unexpected error occurred.');
  }
}
