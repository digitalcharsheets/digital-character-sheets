import type { Language } from '../language';
import type { StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import { enqueueMail } from './outbox';
import { renderVerifyMail } from './templates/verify';
import {
  hashEmailToken,
  issueEmailToken,
  revokeEmailTokensForUser,
} from './tokens';

/**
 * Подтверждение адреса: куда слать и как собрать письмо. Общий шаг для
 * пользовательской кнопки и админского «отправить ещё раз».
 *
 * Цель — `pendingContactEmail`, если он есть (подтверждение смены логина),
 * иначе `contactEmail`. Адрес нормализуется; ссылка строится только от
 * канонического `publicUrl`.
 */

export interface VerifyTarget {
  to: string;
  recipientKind: 'contact' | 'pending';
}

export function resolveVerifyTarget(user: StoredUser): VerifyTarget | null {
  const pending = normalizeEmail(user.pendingContactEmail);
  if (pending) return { to: pending, recipientKind: 'pending' };
  const contact = normalizeEmail(user.contactEmail);
  if (contact) return { to: contact, recipientKind: 'contact' };
  return null;
}

export interface EnqueueVerifyEmailInput {
  uid: string;
  user: StoredUser;
  locale: Language;
  publicName: string;
  publicUrl: string;
}

export interface VerifyEmailQueued {
  to: string;
  expiresAt: string;
}

/**
 * Выдать токен и поставить письмо в очередь. Если постановка не удалась,
 * выданный токен гасится: ссылка, которую никто не получил, не должна жить.
 */
export async function enqueueVerifyEmail(
  input: EnqueueVerifyEmailInput,
): Promise<VerifyEmailQueued> {
  const target = resolveVerifyTarget(input.user);
  if (!target) throw new Error('Account has no email address.');

  const { token, expiresAt } = await issueEmailToken({
    uid: input.uid,
    kind: 'verify',
    email: target.to,
  });
  const tokenHash = hashEmailToken(token);
  const url = `${input.publicUrl}/verify-email#token=${encodeURIComponent(
    token,
  )}`;
  const rendered = renderVerifyMail({
    locale: input.locale,
    publicName: input.publicName,
    email: target.to,
    url,
  });

  const queued = await enqueueMail({
    uid: input.uid,
    to: target.to,
    locale: input.locale,
    kind: 'verify',
    recipientKind: target.recipientKind,
    tokenHash,
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    idempotencyKey: `verify:${input.uid}:${tokenHash}`,
  });
  if (!queued.queued) {
    await revokeEmailTokensForUser(input.uid, 'verify');
    throw new Error(`Failed to queue verification email: ${queued.reason}`);
  }

  return { to: target.to, expiresAt };
}
