import { getInstanceConfig } from '../config';
import { getStoredUser } from '../server-auth';
import type { StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import { getMailRuntimeConfig } from './config';
import { mailLocale } from './locale';
import {
  notifySecurityEvent,
  type NotifySecurityInput,
} from './security-notify';
import type { SecurityEvent } from './templates/security';
import { enqueueVerifyEmail } from './verify-flow';

/**
 * Короткий путь для роутов: прочитать профиль, проверить готовность почты и
 * поставить security-письмо с локалью запроса. Не бросает: уведомление не
 * должно ломать основное действие.
 */
export async function notifyUserSecurityEvent(
  request: Request,
  uid: string,
  event: SecurityEvent,
  options: Pick<NotifySecurityInput, 'to' | 'recipientKind'> = {},
): Promise<boolean> {
  const mail = getMailRuntimeConfig();
  if (!mail.enabled || !mail.available) return false;
  const user = await getStoredUser(uid);
  if (!user) return false;
  try {
    return await notifySecurityEvent({
      uid,
      user,
      event,
      locale: mailLocale(request, user),
      publicName: getInstanceConfig().instance.publicName,
      ...options,
    });
  } catch (error) {
    console.error(
      '[dcs] mail: security-уведомление не поставлено —',
      error instanceof Error ? error.message : error,
    );
    return false;
  }
}

/**
 * Уведомления после смены логина (пользовательской или админской):
 * подтверждение на pending-адрес, `email_changed` старому адресу или
 * `login_changed` текущему. Общая для профиля и админки, чтобы правила не
 * разъехались.
 */
export async function notifyLoginChange(
  request: Request,
  before: StoredUser,
  after: StoredUser,
): Promise<void> {
  const mail = getMailRuntimeConfig();
  if (!mail.enabled || !mail.available) return;
  const locale = mailLocale(request, after);
  const publicName = getInstanceConfig().instance.publicName;

  if (after.pendingContactEmail) {
    try {
      await enqueueVerifyEmail({
        uid: after.uid,
        user: after,
        locale,
        publicName,
        publicUrl: mail.publicUrl,
      });
    } catch (error) {
      console.error(
        '[dcs] mail: письмо подтверждения после смены логина не поставлено —',
        error instanceof Error ? error.message : error,
      );
    }
  }

  const oldEmail = normalizeEmail(before.username);
  const newEmail = normalizeEmail(after.username);
  if (
    oldEmail &&
    newEmail &&
    oldEmail !== newEmail &&
    before.contactEmailVerifiedAt
  ) {
    await notifySecurityEvent({
      uid: after.uid,
      user: after,
      event: 'email_changed',
      locale,
      publicName,
      to: before.contactEmail,
      recipientKind: 'former',
    });
    return;
  }
  await notifySecurityEvent({
    uid: after.uid,
    user: after,
    event: 'login_changed',
    locale,
    publicName,
  });
}
