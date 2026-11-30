import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError } from '@/lib/api/respond';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { notifyUserSecurityEvent } from '@/lib/mail/notify-user';
import { resetPasswordWithEmailToken } from '@/lib/mail/reset';
import { readAuthJson } from '@/lib/security/payload';
import {
  EMAIL_RESET_CONFIRM_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';

/**
 * ─── LANDMARK: EMAIL RESET CONFIRM ──────────────────────────────────────────
 * Обмен reset-токена на новый пароль. Снимает TOTP и backup-коды, гасит все
 * сессии и токены, но не создаёт новую сессию: вход — обычный, с новым
 * паролем. При выключенной почте ссылка не работает (503 mail_disabled).
 */
export async function POST(request: Request) {
  const mail = getMailRuntimeConfig();
  if (!mail.enabled) {
    return jsonError(503, 'Mail is disabled.', 'mail_disabled');
  }
  if (!mail.available) {
    return jsonError(503, 'Mail is unavailable.', 'mail_unavailable');
  }

  const limiter = getAuthRateLimiter().check(
    rateLimitKey('email-reset-confirm', request),
    EMAIL_RESET_CONFIRM_RATE_LIMIT,
  );
  if (!limiter.allowed) return tooManyRequests(limiter);

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { token, newPassword } = parsedBody.body as {
    token?: string;
    newPassword?: string;
  };
  if (typeof token !== 'string' || token.trim() === '') {
    return jsonError(400, 'Reset token is required.', 'invalid_token');
  }
  if (typeof newPassword !== 'string' || newPassword === '') {
    return jsonError(400, 'Password is required.', 'invalid_input');
  }

  const result = await resetPasswordWithEmailToken(token, newPassword);
  if (!result.success) {
    return jsonError(400, result.error, result.reason);
  }

  await notifyUserSecurityEvent(request, result.uid, 'recovery_used');
  return NextResponse.json({ success: true });
}
