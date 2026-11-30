import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError } from '@/lib/api/respond';
import { withDataLock } from '@/lib/data-lock';
import { hashEmail, normalizeEmail } from '@/lib/mail/address';
import {
  claimEmailInIndex,
  readEmailIndexForUpdate,
  writeEmailIndex,
} from '@/lib/mail/email-index';
import { consumeEmailToken } from '@/lib/mail/tokens';
import { readAuthJson } from '@/lib/security/payload';
import {
  EMAIL_VERIFY_CONFIRM_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: EMAIL VERIFY CONFIRM ─────────────────────────────────────────
 * Подтверждение адреса по токену из fragment ссылки. Токен одноразовый,
 * привязан к `emailHash`; при смене адреса после отправки письмо не
 * подтверждает чужой ящик.
 *
 * Подтверждение и запись индекса идут под одним `withDataLock`: два
 * параллельных подтверждения одного адреса не могут занять его дважды.
 * Сессию не создаёт; GET страницы токен не расходует (расходует только POST).
 */
export async function POST(request: Request) {
  const limiter = getAuthRateLimiter().check(
    rateLimitKey('email-verify-confirm', request),
    EMAIL_VERIFY_CONFIRM_RATE_LIMIT,
  );
  if (!limiter.allowed) return tooManyRequests(limiter);

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { token } = parsedBody.body as { token?: string };
  if (typeof token !== 'string' || token.trim() === '') {
    return jsonError(400, 'Verification token is required.', 'invalid_token');
  }

  const consumed = await consumeEmailToken(token, 'verify');
  if (!consumed.success) {
    const reason =
      consumed.reason === 'expired' ? 'token_expired' : 'invalid_token';
    return jsonError(400, 'This link is invalid or has expired.', reason);
  }

  return withDataLock(async () => {
    const user = await getStoredUser(consumed.uid);
    if (!user) {
      return jsonError(
        400,
        'This link is invalid or has expired.',
        'invalid_token',
      );
    }

    const pending = normalizeEmail(user.pendingContactEmail);
    const contact = normalizeEmail(user.contactEmail);
    const matchesPending =
      pending !== null && hashEmail(pending) === consumed.emailHash;
    const matchesContact =
      contact !== null && hashEmail(contact) === consumed.emailHash;
    if (!matchesPending && !matchesContact) {
      return jsonError(
        400,
        'The address changed after this link was sent.',
        'email_changed',
      );
    }

    const email = matchesPending ? pending : contact;
    if (!email) {
      return jsonError(
        400,
        'This link is invalid or has expired.',
        'invalid_token',
      );
    }

    const index = await readEmailIndexForUpdate();
    const claim = claimEmailInIndex(index, email, user.uid);
    if (!claim.ok) {
      return jsonError(
        409,
        'This address cannot be used.',
        'email_unavailable',
      );
    }

    const now = new Date().toISOString();
    const updated = {
      ...user,
      contactEmail: email,
      contactEmailVerifiedAt: now,
      contactEmailStatus: 'ok' as const,
      contactEmailSource: matchesPending
        ? ('login-change' as const)
        : (user.contactEmailSource ?? ('login-registration' as const)),
      updatedAt: now,
    };
    delete updated.pendingContactEmail;
    delete updated.pendingContactEmailRequestedAt;

    await writeStoredUser(user.uid, updated);
    await writeEmailIndex(index);

    return NextResponse.json({ success: true, contactEmail: email });
  });
}
