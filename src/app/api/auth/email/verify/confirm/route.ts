import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { withDataLock } from '@/lib/data-lock';
import { hashEmail, normalizeEmail } from '@/lib/mail/address';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import {
  claimEmailInIndex,
  readEmailIndexForUpdate,
  releaseEmailInIndex,
  writeEmailIndex,
} from '@/lib/mail/email-index';
import { mailLocale } from '@/lib/mail/locale';
import { notifySecurityEvent } from '@/lib/mail/security-notify';
import { consumeEmailToken } from '@/lib/mail/tokens';
import { readAuthJson } from '@/lib/security/payload';
import {
  EMAIL_VERIFY_CONFIRM_RATE_LIMIT,
  getAuthRateLimiter,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { revokeAllSessionsForUser } from '@/lib/security/sessions';
import { getStoredUser } from '@/lib/server-auth';
import { readSession } from '@/lib/session';
import { writeStoredUser } from '@/lib/user-schema';

type ConfirmOutcome =
  | {
      kind: 'ok';
      uid: string;
      email: string;
      oldContact: string | null;
      wasPending: boolean;
    }
  | { kind: 'error'; response: ReturnType<typeof jsonError> };

/**
 * ─── LANDMARK: EMAIL VERIFY CONFIRM ─────────────────────────────────────────
 * Подтверждение адреса по токену из fragment ссылки. Токен одноразовый,
 * привязан к `emailHash`; при смене адреса после отправки письмо не
 * подтверждает чужой ящик.
 *
 * Подтверждение и запись индекса идут под одним `withDataLock`: два
 * параллельных подтверждения одного адреса не могут занять его дважды.
 * Сессию не создаёт; GET страницы токен не расходует.
 *
 * Подтверждение нового адреса при смене логина гасит остальные сессии,
 * уведомляет старый и новый адрес; первичное подтверждение — только
 * `email_verified`.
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

  const outcome = await withDataLock(async (): Promise<ConfirmOutcome> => {
    const user = await getStoredUser(consumed.uid);
    if (!user) {
      return {
        kind: 'error',
        response: jsonError(
          400,
          'This link is invalid or has expired.',
          'invalid_token',
        ),
      };
    }

    const pending = normalizeEmail(user.pendingContactEmail);
    const contact = normalizeEmail(user.contactEmail);
    const matchesPending =
      pending !== null && hashEmail(pending) === consumed.emailHash;
    const matchesContact =
      contact !== null && hashEmail(contact) === consumed.emailHash;
    if (!matchesPending && !matchesContact) {
      return {
        kind: 'error',
        response: jsonError(
          400,
          'The address changed after this link was sent.',
          'email_changed',
        ),
      };
    }

    const email = matchesPending ? pending : contact;
    if (!email) {
      return {
        kind: 'error',
        response: jsonError(
          400,
          'This link is invalid or has expired.',
          'invalid_token',
        ),
      };
    }

    const index = await readEmailIndexForUpdate();
    if (matchesPending && contact && contact !== email) {
      releaseEmailInIndex(index, contact, user.uid);
    }
    const claim = claimEmailInIndex(index, email, user.uid);
    if (!claim.ok) {
      return {
        kind: 'error',
        response: jsonError(
          409,
          'This address cannot be used.',
          'email_unavailable',
        ),
      };
    }

    const now = new Date().toISOString();
    const updated = {
      ...user,
      contactEmail: email,
      contactEmailVerifiedAt: now,
      contactEmailStatus: 'ok' as const,
      contactEmailSource: matchesPending
        ? normalizeEmail(user.username) === email
          ? ('login-change' as const)
          : ('manual-add' as const)
        : (user.contactEmailSource ?? ('login-registration' as const)),
      updatedAt: now,
    };
    delete updated.pendingContactEmail;
    delete updated.pendingContactEmailRequestedAt;

    await writeStoredUser(user.uid, updated);
    await writeEmailIndex(index);

    return {
      kind: 'ok',
      uid: user.uid,
      email,
      oldContact: contact,
      wasPending: matchesPending,
    };
  });

  if (outcome.kind === 'error') return outcome.response;

  if (outcome.wasPending) {
    // Смена адреса — сильное действие: остальные устройства выходят.
    const session = await readSession(request);
    await revokeAllSessionsForUser(outcome.uid, session?.jti);
  }

  const mail = getMailRuntimeConfig();
  if (mail.enabled && mail.available) {
    const user = await getStoredUser(outcome.uid);
    if (user) {
      const locale = mailLocale(request, user);
      const publicName = getInstanceConfig().instance.publicName;
      if (
        outcome.wasPending &&
        outcome.oldContact &&
        outcome.oldContact !== outcome.email
      ) {
        await notifySecurityEvent({
          uid: outcome.uid,
          user,
          event: 'email_changed',
          locale,
          publicName,
          to: outcome.oldContact,
          recipientKind: 'former',
        });
      }
      await notifySecurityEvent({
        uid: outcome.uid,
        user,
        event: 'email_verified',
        locale,
        publicName,
      });
    }
  }

  return NextResponse.json({
    success: true,
    contactEmail: outcome.email,
  });
}
