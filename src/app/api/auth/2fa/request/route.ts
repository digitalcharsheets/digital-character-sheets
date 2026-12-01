import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, rateLimited } from '@/lib/api/respond';
import { readSecondFactorRequest } from '@/lib/auth/second-factor-guard';
import { getInstanceConfig } from '@/lib/config';
import { maskEmail } from '@/lib/mail/address';
import { mailLocale } from '@/lib/mail/locale';
import { enqueueMail } from '@/lib/mail/outbox';
import { renderLoginCodeMail } from '@/lib/mail/templates/login-code';
import {
  EMAIL_OTP_CODE_LENGTH,
  EMAIL_OTP_TTL_MS,
  issueEmailOtpCode,
  revokeEmailOtpCode,
} from '@/lib/security/email-otp-store';
import {
  clientIpFromRequest,
  EMAIL_OTP_DAILY_RATE_LIMIT,
  EMAIL_OTP_IP_RATE_LIMIT,
  EMAIL_OTP_SEND_COOLDOWN_RATE_LIMIT,
  EMAIL_OTP_SEND_RATE_LIMIT,
  getAuthRateLimiter,
} from '@/lib/security/rate-limit';
import {
  emailOtpBinding,
  isEmailOtpUsable,
} from '@/lib/security/second-factors';
import { getStoredUser } from '@/lib/server-auth';

/**
 * ─── LANDMARK: EMAIL OTP REQUEST ────────────────────────────────────────────
 * POST /api/auth/2fa/request — «прислать код на почту».
 *
 * Работает только по действующему challenge: он доказывает, что пароль уже
 * верный, поэтому существование аккаунта, наличие адреса и выбранный способ
 * до этого шага не раскрываются.
 *
 * Порядок проверок: лимиты → предусловия канала → выдача кода → письмо.
 * Лимиты стоят первыми, чтобы письмо не превратилось в способ рассылки.
 *
 * Ответ называет только маскированный адрес (`a***@example.com`) и срок:
 * полный адрес в ответ не попадает, код — тоже.
 *
 * Статусы: 400 — неизвестный способ; 401 — challenge нет/просрочен; 403 —
 * способ недоступен (почта выключена или адрес не подтверждён); 429 — лимит
 * отправки; 503 — почтовый канал не готов.
 */
export async function POST(request: Request) {
  const parsed = await readSecondFactorRequest(request);
  if (!parsed.ok) return parsed.response;
  const { challenge, body } = parsed.value;

  const requested = (body.method as string | undefined) ?? 'email';
  if (requested !== 'email') {
    return jsonError(
      400,
      'This sign-in method does not send a code.',
      'invalid_method',
    );
  }

  const limiter = getAuthRateLimiter();
  const ipKey = `email-otp-ip:${clientIpFromRequest(request)}`;
  const ipLimit = limiter.check(ipKey, EMAIL_OTP_IP_RATE_LIMIT);
  if (!ipLimit.allowed) {
    return rateLimited(
      ipLimit.retryAfterSeconds,
      'Too many codes requested. Try again later.',
    );
  }

  const cooldown = limiter.check(
    `email-otp-cooldown:${challenge.uid}`,
    EMAIL_OTP_SEND_COOLDOWN_RATE_LIMIT,
  );
  if (!cooldown.allowed) {
    return rateLimited(
      cooldown.retryAfterSeconds,
      'A code was sent recently. Wait a minute before requesting another.',
    );
  }
  const window = limiter.check(
    `email-otp-window:${challenge.uid}`,
    EMAIL_OTP_SEND_RATE_LIMIT,
  );
  if (!window.allowed) {
    return rateLimited(
      window.retryAfterSeconds,
      'Too many codes requested. Try again later.',
    );
  }
  const daily = limiter.check(
    `email-otp-daily:${challenge.uid}`,
    EMAIL_OTP_DAILY_RATE_LIMIT,
  );
  if (!daily.allowed) {
    return rateLimited(
      daily.retryAfterSeconds,
      'The daily limit for sign-in codes is exhausted. Try again tomorrow.',
    );
  }

  const user = await getStoredUser(challenge.uid);
  if (!user) {
    return jsonError(
      401,
      'Sign-in confirmation has expired. Sign in again.',
      'challenge_required',
    );
  }
  // Блокировку проверяем и здесь: между паролем и кодом админ мог закрыть
  // доступ, а письмо ушло бы заблокированному аккаунту.
  if (user.isBlocked) {
    return jsonError(
      403,
      'This account is blocked by an administrator.',
      'blocked',
    );
  }
  if (!user.emailOtpEnabled) {
    return jsonError(
      403,
      'This sign-in method is not available.',
      'method_unavailable',
    );
  }
  if (!isEmailOtpUsable(user)) {
    return jsonError(
      503,
      'Sign-in by email is temporarily unavailable. Use the app code or your recovery phrase.',
      'mail_unavailable',
    );
  }

  const issued = await issueEmailOtpCode(challenge.uid, emailOtpBinding(user));
  const rendered = renderLoginCodeMail({
    locale: mailLocale(request, user),
    publicName: getInstanceConfig().instance.publicName,
    code: issued.code,
    ttlMinutes: Math.round(EMAIL_OTP_TTL_MS / 60_000),
  });

  const queued = await enqueueMail({
    uid: challenge.uid,
    to: user.contactEmail!,
    locale: mailLocale(request, user),
    kind: 'email_otp',
    recipientKind: 'contact',
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    /*
      Ключ включает id выдачи: без него повторная отправка после минутной
      паузы считалась бы дублем и второе письмо не ушло бы.
    */
    idempotencyKey: `email-otp:${challenge.uid}:${challenge.jti}:${issued.otpId}`,
  });
  if (!queued.queued) {
    // Код, который никто не получит, не должен оставаться действующим.
    await revokeEmailOtpCode(challenge.uid);
    console.error(
      `[security] email-otp: письмо не поставлено (${queued.reason})`,
    );
    return jsonError(
      503,
      'Sign-in by email is temporarily unavailable. Use the app code or your recovery phrase.',
      'mail_unavailable',
    );
  }

  console.info('[security] email-otp: код отправлен');
  return NextResponse.json(
    {
      success: true,
      method: 'email',
      sentTo: maskEmail(user.contactEmail),
      expiresAt: issued.expiresAt,
      codeLength: EMAIL_OTP_CODE_LENGTH,
      retryAfterSeconds: 60,
    },
    { headers: NO_STORE },
  );
}
