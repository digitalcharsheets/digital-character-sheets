import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import {
  completeLoginResponse,
  consentGate,
  loginRestriction,
} from '@/lib/auth/login-gates';
import { authenticateUser } from '@/lib/identity';
import { logWarn } from '@/lib/log';
import { readAuthJson } from '@/lib/security/payload';
import {
  accountRateLimitKey,
  getAuthRateLimiter,
  LOGIN_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { createTwoFactorChallenge } from '@/lib/security/two-factor-challenge';

/**
 * ─── LANDMARK: LOGIN (только существующие аккаунты) ─────────────────────────
 * POST /api/auth — вход. Свободный логин больше НЕ создаёт аккаунт: страница
 * /login сначала отдельно проверяет существование
 * (POST /api/auth/exists) и предлагает регистрацию
 * (POST /api/auth/register). Поэтому здесь `allowRegistration: false`.
 *
 * Статусы: 400 — не заполнены поля; 401 — «нет такого аккаунта» и «неверный
 * пароль» неразличимы; 403 — аккаунт заблокирован (виден только после верного
 * пароля) или не принята действующая редакция политики; 429 — превышен лимит
 * попыток; 200 — сессия в httpOnly-cookie.
 *
 * Верный пароль при включённом втором факторе сессии не даёт: ответ
 * `200 { twoFactorRequired: true, methods }` и короткий challenge в cookie
 * `dcs_2fa`. Сессию выдаёт `POST /api/auth/2fa/verify` после кода. Клиент,
 * который присылает TOTP-код сразу с паролем, проходит в один шаг.
 *
 * Длину пароля вход НЕ проверяет: политика (минимум 12) действует в момент
 * установки пароля, иначе аккаунты, созданные раньше, потеряли бы доступ.
 * Перебор ограничивает лимитер (10 попыток за 10 минут на IP+логин).
 */
export async function POST(request: Request) {
  try {
    const parsedBody = await readAuthJson(request);
    if (!parsedBody.ok) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }
    const {
      username,
      password,
      displayName,
      totpCode,
      consent,
      privacyVersion,
      termsVersion,
    } = parsedBody.body as {
      username?: string;
      password?: string;
      displayName?: string;
      totpCode?: string;
      consent?: boolean;
      privacyVersion?: string;
      termsVersion?: string;
    };

    if (!username || !password) {
      return jsonError(400, 'Username/Email and password are required.');
    }

    // Ключ окна — IP + логин. Считаются неудачные попытки: успешный вход
    // сбрасывает окно, иначе человек, который несколько раз переключался
    // между аккаунтами (или ждал в очереди с общим NAT), упирался бы в 429.
    const loginKey = rateLimitKey('login', request, String(username));
    const accountKey = accountRateLimitKey('login', String(username));
    const authLimiter = getAuthRateLimiter();
    const limiter = authLimiter.check(loginKey, LOGIN_RATE_LIMIT);
    if (!limiter.allowed) {
      return jsonError(
        429,
        'Too many login attempts. Try again later.',
        'rate_limited',
        { 'Retry-After': String(limiter.retryAfterSeconds) },
      );
    }
    // Второй эшелон: лимит на аккаунт не зависит от IP и не обходится
    // распределённым перебором.
    const accountLimiter = authLimiter.check(accountKey, LOGIN_RATE_LIMIT);
    if (!accountLimiter.allowed) {
      return jsonError(
        429,
        'Too many login attempts. Try again later.',
        'rate_limited',
        { 'Retry-After': String(accountLimiter.retryAfterSeconds) },
      );
    }

    const result = await authenticateUser(username, password, displayName, {
      allowRegistration: false,
      totpCode,
    });

    /*
      Пароль верный, но второй фактор ещё не проверен: вместо сессии — короткий
      challenge. Гейты роли и согласия прогоняются здесь же: незачем выдавать
      challenge тому, кому вход всё равно закрыт.
    */
    const twoFactorPending =
      !result.success && result.reason === 'two_factor_required';

    if ((!result.success && !twoFactorPending) || !result.user) {
      // В журнал — только причина: логин и пароль в лог не попадают.
      logWarn('auth.login.rejected', {
        reason: result.reason ?? 'unknown',
      });

      // «Нет аккаунта» и «неверный пароль» — один статус и один текст:
      // иначе логин становится оракулом перечисления аккаунтов (SEC-9).
      if (
        result.reason === 'no_account' ||
        result.reason === 'invalid_password'
      ) {
        return jsonError(
          401,
          'Invalid login or password.',
          'invalid_credentials',
        );
      }

      // Блокировка видна только после верного пароля, поэтому аккаунт не
      // выдаёт; ошибки валидации полей — 400.
      const status =
        result.reason === 'invalid_input'
          ? 400
          : result.reason === 'blocked' ||
              result.reason === 'method_unavailable'
            ? 403
            : result.reason === 'totp_unavailable'
              ? 503
              : 401;
      return jsonError(status, result.error || 'Login failed.', result.reason);
    }

    // Вход может быть временно закрыт для всех, кроме админов и тестеров.
    const restricted = await loginRestriction(result.user);
    if (restricted) return restricted;

    // Согласие принимается на этой ступени: только здесь есть галочка и
    // версии документов.
    const consentFailure = await consentGate({
      uid: result.user.uid,
      consent,
      privacyVersion,
      termsVersion,
    });
    if (consentFailure) return consentFailure;

    if (twoFactorPending) {
      // Challenge живёт 5 минут, одноразовый, и новый гасит предыдущий
      // challenge того же аккаунта.
      const challenge = await createTwoFactorChallenge(result.user.uid);
      const response = NextResponse.json(
        {
          success: false,
          reason: 'two_factor_required',
          twoFactorRequired: true,
          methods: result.methods ?? [],
        },
        { headers: NO_STORE },
      );
      response.headers.append('Set-Cookie', challenge.cookieHeader);
      return response;
    }

    // Успешный вход обнуляет счётчик неудач и для пары IP+логин, и для
    // аккаунта.
    authLimiter.reset(loginKey);
    authLimiter.reset(accountKey);

    return completeLoginResponse(result.user, {
      isNewUser: result.isNewUser,
      user: result.user,
    });
  } catch (error) {
    return jsonError(500, 'An unexpected error occurred.');
  }
}
