import { jsonError, NO_STORE, rateLimited } from '@/lib/api/respond';
import {
  completeLoginResponse,
  consentGate,
  loginRestriction,
} from '@/lib/auth/login-gates';
import {
  challengeRequired,
  readSecondFactorRequest,
} from '@/lib/auth/second-factor-guard';
import { verifySecondFactor } from '@/lib/identity';
import { logInfo } from '@/lib/log';
import {
  accountRateLimitKey,
  clientIpFromRequest,
  EMAIL_OTP_VERIFY_IP_RATE_LIMIT,
  EMAIL_OTP_VERIFY_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import {
  clearTwoFactorCookieHeaders,
  consumeTwoFactorChallenge,
} from '@/lib/security/two-factor-challenge';

/**
 * ─── LANDMARK: 2FA VERIFY ───────────────────────────────────────────────────
 * POST /api/auth/2fa/verify — вторая ступень входа: `{ method, code }`.
 *
 * uid берётся только из подписанного challenge, а не из тела: иначе клиент мог
 * бы назвать себя и проверить код за другого. Способ и предусловия проверяются
 * заново — за 5 минут challenge настройки могли измениться.
 *
 * Сессия выдаётся здесь и только здесь: успешный код гасит challenge
 * (одноразовость), а cookie языка ставится тем же ответом, что и сессия.
 *
 * Статусы: 400 — не заполнены поля; 401 — challenge нет, код неверный или
 * просрочен; 403 — способ недоступен, аккаунт заблокирован или не принята
 * политика; 429 — лимит проверок; 503 — TOTP недоступен на инсталляции.
 */
export async function POST(request: Request) {
  const parsed = await readSecondFactorRequest(request);
  if (!parsed.ok) return parsed.response;
  const { challenge, body } = parsed.value;
  const { method, code } = body as { method?: string; code?: unknown };
  if (method !== 'totp' && method !== 'email') {
    return jsonError(400, 'Unknown sign-in method.', 'invalid_method');
  }
  if (typeof code !== 'string' || code.trim() === '') {
    return jsonError(400, 'A code is required.', 'invalid_input');
  }

  const limiter = getAuthRateLimiter();
  const accountKey = `2fa-verify:${challenge.uid}`;
  const accountLimit = limiter.check(accountKey, EMAIL_OTP_VERIFY_RATE_LIMIT);
  if (!accountLimit.allowed) {
    return rateLimited(
      accountLimit.retryAfterSeconds,
      'Too many code attempts. Try again later.',
    );
  }
  const ipLimit = limiter.check(
    `2fa-verify-ip:${clientIpFromRequest(request)}`,
    EMAIL_OTP_VERIFY_IP_RATE_LIMIT,
  );
  if (!ipLimit.allowed) {
    return rateLimited(
      ipLimit.retryAfterSeconds,
      'Too many code attempts. Try again later.',
    );
  }

  const result = await verifySecondFactor(challenge.uid, method, code);
  if (!result.success) {
    const status =
      result.reason === 'method_unavailable' || result.reason === 'blocked'
        ? 403
        : result.reason === 'totp_unavailable'
          ? 503
          : result.reason === 'email_otp_too_many_attempts'
            ? 429
            : 401;
    return jsonError(status, result.error, result.reason);
  }

  // Сессию выдаём только после успешного кода, поэтому challenge гасим сейчас.
  if (!(await consumeTwoFactorChallenge(challenge.jti))) {
    return challengeRequired();
  }

  const user = result.user;
  const restricted = await loginRestriction(user);
  if (restricted) return restricted;

  /*
    Согласие принято на первой ступени; здесь только проверяем, что за 5 минут
    политика не сменилась. Принимать и записывать здесь нечего — галочки нет.
  */
  const consentFailure = await consentGate({
    uid: user.uid,
    alreadyAccepted: true,
  });
  if (consentFailure) return consentFailure;

  // Вход завершён — окно неудачных попыток для этого логина можно обнулить.
  limiter.reset(rateLimitKey('login', request, user.username));
  limiter.reset(accountRateLimitKey('login', user.username));

  const response = await completeLoginResponse(user, { user });
  for (const header of clearTwoFactorCookieHeaders()) {
    response.headers.append('Set-Cookie', header);
  }
  response.headers.set('Cache-Control', NO_STORE['Cache-Control']);
  logInfo('auth.two_factor.completed', { uid: user.uid });
  return response;
}
