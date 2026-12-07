import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { mailChannelError } from '@/lib/api/mail';
import { jsonError } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { normalizeEmail } from '@/lib/mail/address';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { mailLocale } from '@/lib/mail/locale';
import { enqueueMail } from '@/lib/mail/outbox';
import { renderServiceMail } from '@/lib/mail/templates/service';
import { getStoredUser } from '@/lib/server-auth';

/**
 * Тест только себе: письмо уходит на подтверждённый адрес администратора.
 * Это единственный «тестовый» получатель, реальные адреса не затрагиваются.
 */
export async function POST(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const mail = getMailRuntimeConfig();
  const mailError = mailChannelError(mail);
  if (mailError) return mailError;

  const user = await getStoredUser(auth.uid);
  const email = normalizeEmail(user?.contactEmail);
  if (!user || !email || !user.contactEmailVerifiedAt) {
    return jsonError(
      400,
      'Confirm your own email address first.',
      'no_verified_email',
    );
  }

  const locale = mailLocale(request, user);
  const rendered = renderServiceMail({
    locale,
    publicName: getInstanceConfig().instance.publicName,
    subject: locale === 'en' ? 'Test email' : 'Тестовое письмо',
    text:
      locale === 'en'
        ? 'This is a test message from the mail channel. Delivery works.'
        : 'Это тестовое сообщение почтового канала. Доставка работает.',
  });
  const queued = await enqueueMail({
    uid: user.uid,
    to: email,
    locale,
    kind: 'test',
    recipientKind: 'contact',
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    idempotencyKey: `test:${user.uid}:${crypto.randomUUID()}`,
  });
  if (!queued.queued) {
    return jsonError(
      409,
      'The mail queue rejected the test message.',
      'queue_full',
    );
  }
  return NextResponse.json({ success: true });
}
