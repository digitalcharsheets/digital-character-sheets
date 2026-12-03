import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import {
  appendSetCookies,
  appendSudoCookie,
  sudoFailureResponse,
} from '@/lib/api/sudo';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { requireSudo } from '@/lib/security/require-sudo';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { clearSudo } from '@/lib/security/sudo';
import { changeRecoveryPhrase } from '@/lib/server-auth';
import { getActiveSession } from '@/lib/session';

/**
 * Установка recovery-фразы. Раньше сюда приходил `username` и uid вычислялся
 * из него — то есть фразу можно было поставить любому аккаунту, зная логин.
 * Теперь uid берётся из сессии: менять можно только свой профиль.
 *
 * Фраза — второй ключ к аккаунту, поэтому одной сессии для её смены мало:
 * нужен текущий пароль. Иначе украденная cookie превращается в постоянный
 * захват аккаунта через recovery.
 */
export async function POST(request: Request) {
  try {
    const session = await getActiveSession(request);
    if (!session) return unauthorized();
    const uid = session.uid;

    const limiter = getAuthRateLimiter().check(
      rateLimitKey('phrase', request, uid),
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
    const { phrase, currentPassword, code } = parsedBody.body as {
      phrase?: string;
      currentPassword?: string;
      code?: string;
    };

    if (!phrase) {
      return jsonError(400, 'Phrase is required.');
    }

    const guard = await requireSudo(request, session, {
      currentPassword,
      code,
      allowPasswordOnly: true,
    });
    if (!guard.ok) return sudoFailureResponse(guard);

    const result = await changeRecoveryPhrase(uid, phrase, currentPassword, {
      reauthenticated: true,
    });

    if (!result.success) {
      const status =
        result.reason === 'invalid_password'
          ? 403
          : result.reason === 'not_found'
            ? 404
            : result.reason === 'failed'
              ? 500
              : 400;
      return jsonError(
        status,
        result.error || 'Failed to update recovery phrase.',
        result.reason,
      );
    }

    // Новая фраза — новый секрет: чужие сессии (старые устройства) гасим,
    // текущую оставляем.
    await revokeAllSessionsForUser(uid, session.jti);

    const response = NextResponse.json({ success: true });
    appendSudoCookie(response, guard.issued);
    // Фраза — второй ключ: окно снимаем вместе со старыми сессиями.
    return appendSetCookies(response, await clearSudo(session));
  } catch (error) {
    return jsonError(500, 'An unexpected error occurred.');
  }
}
