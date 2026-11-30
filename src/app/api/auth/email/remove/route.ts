import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, unauthorized } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { withDataLock } from '@/lib/data-lock';
import { normalizeEmail } from '@/lib/mail/address';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import {
  readEmailIndexForUpdate,
  releaseEmailInIndex,
  writeEmailIndex,
} from '@/lib/mail/email-index';
import { mailLocale } from '@/lib/mail/locale';
import { enqueueMail, removeQueuedMailForUser } from '@/lib/mail/outbox';
import { renderSecurityMail } from '@/lib/mail/templates/security';
import { revokeEmailTokensForUser } from '@/lib/mail/tokens';
import { readAuthJson } from '@/lib/security/payload';
import {
  accountRateLimitKey,
  EMAIL_REMOVE_RATE_LIMIT,
  getAuthRateLimiter,
} from '@/lib/security/rate-limit';
import { verifyPasswordAndSecondFactor } from '@/lib/security/re-auth';
import { getStoredUser } from '@/lib/server-auth';
import { getSessionUid } from '@/lib/session';
import { writeStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: EMAIL REMOVE ─────────────────────────────────────────────────
 * Право на удаление почты: пароль плюс текущий второй фактор (если TOTP
 * включён). Чистит `contactEmail*`, `pendingContactEmail*`, индекс, токены и
 * очередь. Работает и при выключенной почте — это удаление данных, а не
 * почтовая операция.
 *
 * Если адрес был подтверждён и канал доступен, на него уходит уведомление
 * `email_removed`; письмо ставится в очередь уже после удаления контакта,
 * поэтому worker проверяет его как явный `former`-получатель.
 */
export async function POST(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const limiter = getAuthRateLimiter().check(
    accountRateLimitKey('email-remove', uid),
    EMAIL_REMOVE_RATE_LIMIT,
  );
  if (!limiter.allowed) return tooManyRequests(limiter);

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { currentPassword, code } = parsedBody.body as {
    currentPassword?: string;
    code?: string;
  };

  const auth = await verifyPasswordAndSecondFactor(uid, currentPassword, code);
  if (!auth.success) {
    const status =
      auth.reason === 'not_found'
        ? 404
        : auth.reason === 'totp_unavailable'
          ? 503
          : 403;
    return jsonError(status, auth.error, auth.reason);
  }

  const mail = getMailRuntimeConfig();
  const removed = await withDataLock(async () => {
    const user = await getStoredUser(uid);
    if (!user) return null;

    const contact = normalizeEmail(user.contactEmail);
    const wasVerified = !!user.contactEmailVerifiedAt && contact !== null;

    const index = await readEmailIndexForUpdate();
    if (contact) releaseEmailInIndex(index, contact, uid);
    await writeEmailIndex(index);

    const updated = { ...user };
    delete updated.contactEmail;
    delete updated.contactEmailVerifiedAt;
    delete updated.contactEmailStatus;
    delete updated.contactEmailSource;
    delete updated.pendingContactEmail;
    delete updated.pendingContactEmailRequestedAt;
    updated.updatedAt = new Date().toISOString();
    await writeStoredUser(uid, updated);

    return { contact, wasVerified };
  });

  if (!removed) return unauthorized();

  await revokeEmailTokensForUser(uid);
  await removeQueuedMailForUser(uid);

  if (
    removed.wasVerified &&
    removed.contact &&
    mail.enabled &&
    mail.available
  ) {
    const rendered = renderSecurityMail({
      locale: mailLocale(request, auth.user),
      publicName: getInstanceConfig().instance.publicName,
      event: 'email_removed',
    });
    const queued = await enqueueMail({
      uid,
      to: removed.contact,
      locale: mailLocale(request, auth.user),
      kind: 'security',
      event: 'email_removed',
      recipientKind: 'former',
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey: `email-removed:${uid}:${Date.now()}`,
    });
    if (!queued.queued) {
      console.error(
        `[dcs] mail: уведомление об удалении почты не поставлено (${queued.reason})`,
      );
    }
  }

  return NextResponse.json({ success: true });
}
