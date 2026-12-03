import { NextResponse } from 'next/server';

import { jsonError, unauthorized } from '@/lib/api/respond';
import {
  appendSetCookies,
  appendSudoCookie,
  sudoFailureResponse,
} from '@/lib/api/sudo';
import { getInstanceConfig } from '@/lib/config';
import { normalizeLogin } from '@/lib/ids';
import { normalizeEmail } from '@/lib/mail/address';
import { mailLocale } from '@/lib/mail/locale';
import { notifyLoginChange } from '@/lib/mail/notify-user';
import { notifySecurityEvent } from '@/lib/mail/security-notify';
import { readAuthJson } from '@/lib/security/payload';
import {
  AUTH_MUTATION_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { requireSudo } from '@/lib/security/require-sudo';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import {
  clearSudo,
  clearSudoCookieHeaders,
  type IssuedSudo,
} from '@/lib/security/sudo';
import {
  deleteUserAccount,
  getStoredUser,
  updateUserProfile,
} from '@/lib/server-auth';
import { clearSessionCookieHeaders, getActiveSession } from '@/lib/session';

/**
 * ─── LANDMARK: PROFILE (uid из сессии) ──────────────────────────────────────
 * uid больше не приходит в теле: он берётся из подписанной cookie. Смена
 * логина обновляет `user.json` и индекс, каталог с листами остаётся на месте.
 */
export async function PUT(request: Request) {
  try {
    const session = await getActiveSession(request);
    if (!session) return unauthorized();
    const uid = session.uid;

    const limiter = getAuthRateLimiter().check(
      rateLimitKey('profile-update', request, uid),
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
    const {
      newUsername,
      newDisplayName,
      newPassword,
      newRecoveryPhrase,
      currentPassword,
      totpCode,
    } = parsedBody.body as {
      newUsername?: string;
      newDisplayName?: string;
      newPassword?: string;
      newRecoveryPhrase?: string;
      currentPassword?: string;
      totpCode?: string;
    };

    if (!newUsername || !newDisplayName) {
      return jsonError(400, 'Username and display name are required.');
    }

    const before = await getStoredUser(uid);
    if (!before) return unauthorized();
    const oldLogin = normalizeLogin(before.username);
    const nextLogin = normalizeLogin(newUsername);
    const emailLoginChange =
      nextLogin !== oldLogin &&
      (normalizeEmail(oldLogin) !== null || normalizeEmail(nextLogin) !== null);
    const changesPassword =
      typeof newPassword === 'string' && newPassword.trim() !== '';
    const changesPhrase = newRecoveryPhrase !== undefined;
    const protectedChange =
      emailLoginChange || changesPassword || changesPhrase;

    let protectedSudo = false;
    let issuedSudo: IssuedSudo | undefined;
    if (protectedChange) {
      // Пароль/фраза/email-логин — одно подтверждение личности: действующая
      // sudo-cookie или (переходно) currentPassword + TOTP из тела.
      const guard = await requireSudo(request, session, {
        currentPassword,
        code: totpCode,
        // Старый клиент меняет пароль/фразу без поля кода; email-логин
        // исторически требовал TOTP, поэтому для него фолбэк строгий.
        allowPasswordOnly: !emailLoginChange,
      });
      if (!guard.ok) return sudoFailureResponse(guard);
      protectedSudo = true;
      issuedSudo = guard.issued;
    }

    const result = await updateUserProfile(
      uid,
      newUsername,
      newDisplayName,
      newPassword,
      newRecoveryPhrase,
      { currentPassword, reauthenticated: protectedChange },
    );

    if (!result.success || !result.user) {
      const status =
        result.reason === 'invalid_password'
          ? 403
          : result.reason === 'email_unavailable'
            ? 409
            : result.reason === 'not_found'
              ? 404
              : 400;
      return jsonError(status, result.error || 'Update failed.', result.reason);
    }

    // Пароль/фраза сменились — гасим остальные устройства, оставляя текущую
    // сессию: пользователь не должен вылетать с той вкладки, где менял пароль.
    const credentialsChanged = changesPassword || changesPhrase;
    if (credentialsChanged) {
      await revokeAllSessionsForUser(uid, session.jti);
    }

    const after = await getStoredUser(uid);
    if (after) {
      if (nextLogin !== oldLogin) {
        await notifyLoginChange(request, before, after);
      }
      if (typeof newPassword === 'string' && newPassword.trim() !== '') {
        await notifySecurityEvent({
          uid,
          user: after,
          event: 'password_changed',
          locale: mailLocale(request, after),
          publicName: getInstanceConfig().instance.publicName,
        });
      }
    }

    const response = NextResponse.json({
      success: true,
      user: result.user,
    });
    if (protectedSudo) {
      appendSudoCookie(response, issuedSudo);
      // Смена секрета/контакта снимает окно: cookie выдана на старые правила.
      return appendSetCookies(response, await clearSudo(session));
    }
    return response;
  } catch (error) {
    console.error('Profile update error:', error);
    return jsonError(500, 'An unexpected error occurred.');
  }
}

/**
 * ─── LANDMARK: DELETE ACCOUNT ───────────────────────────────────────────────
 * DELETE /api/auth/profile — удаление СВОЕГО аккаунта. uid, как и в PUT,
 * берётся из сессии, поэтому чужой профиль по этому маршруту не удалить.
 *
 * Требуется текущий пароль (повторная аутентификация): одной живой cookie
 * мало — иначе unlocked-устройство теряло бы аккаунт одним кликом.
 *
 * Статусы: 401 — нет сессии (в т.ч. аккаунт уже удалён); 400 — пароль не
 * передан; 403 — пароль неверный; 404 — профиля нет; 200 — каталог и запись
 * в индексе удалены, cookie стёрта.
 */
export async function DELETE(request: Request) {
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
    console.error('Account deletion error:', error);
    return jsonError(500, 'An unexpected error occurred.');
  }
}
