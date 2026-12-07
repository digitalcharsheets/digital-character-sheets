import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { mailChannelError } from '@/lib/api/mail';
import { jsonError } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { mailLocale } from '@/lib/mail/locale';
import {
  enqueueVerifyEmail,
  resolveVerifyTarget,
} from '@/lib/mail/verify-flow';
import { getStoredUser } from '@/lib/server-auth';

/**
 * ─── LANDMARK: ADMIN EMAIL RESEND ───────────────────────────────────────────
 * Админ может повторно отправить подтверждение на адрес пользователя, когда
 * канал включён и настроен. Пароль цели не нужен, но действие только для
 * администратора; токен и письмо — те же, что у пользовательской кнопки.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ uid: string }> },
) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const mail = getMailRuntimeConfig();
  const mailError = mailChannelError(mail);
  if (mailError) return mailError;

  const { uid } = await params;
  const user = await getStoredUser(uid);
  if (!user) return jsonError(404, 'User not found.', 'not_found');
  if (!resolveVerifyTarget(user)) {
    return jsonError(400, 'Account has no email address.', 'no_email');
  }

  try {
    const queued = await enqueueVerifyEmail({
      uid,
      user,
      locale: mailLocale(request, user),
      publicName: getInstanceConfig().instance.publicName,
      publicUrl: mail.publicUrl,
    });
    return NextResponse.json({
      success: true,
      expiresAt: queued.expiresAt,
    });
  } catch (error) {
    console.error(
      '[dcs] mail: админский resend не поставлен в очередь —',
      error instanceof Error ? error.message : error,
    );
    return jsonError(
      500,
      'An unexpected error occurred.',
      'mail_enqueue_failed',
    );
  }
}
