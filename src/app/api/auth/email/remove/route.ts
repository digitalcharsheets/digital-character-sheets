import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, unauthorized } from '@/lib/api/respond';
import {
  appendSetCookies,
  appendSudoCookie,
  sudoFailureResponse,
} from '@/lib/api/sudo';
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
import { requireSudo } from '@/lib/security/require-sudo';
import { clearSudo } from '@/lib/security/sudo';
import { getStoredUser } from '@/lib/server-auth';
import { getActiveSession } from '@/lib/session';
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
  const session = await getActiveSession(request);
  if (!session) return unauthorized();
  const uid = session.uid;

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

  const guard = await requireSudo(request, session, {
    currentPassword,
    code,
  });
  if (!guard.ok) return sudoFailureResponse(guard);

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
      locale: mailLocale(request, guard.user),
      publicName: getInstanceConfig().instance.publicName,
      event: 'email_removed',
    });
    const queued = await enqueueMail({
      uid,
      to: removed.contact,
      locale: mailLocale(request, guard.user),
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

  const response = NextResponse.json({ success: true });
  appendSudoCookie(response, guard.issued);
  // Контакт восстановления изменился: окно sudo снимаем.
  return appendSetCookies(response, await clearSudo(session));
}
