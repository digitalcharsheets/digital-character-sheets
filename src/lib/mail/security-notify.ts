import crypto from 'node:crypto';

import { getInstanceConfig } from '../config';
import type { Language } from '../language';
import type { StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import { getMailRuntimeConfig } from './config';
import { enqueueMail } from './outbox';
import { renderSecurityMail, type SecurityEvent } from './templates/security';

/**
 * ─── LANDMARK: SECURITY NOTIFICATIONS ───────────────────────────────────────
 * Единая точка постановки security-письма. Правила:
 *   • только при включённой и настроенной почте;
 *   • только на подтверждённый адрес, кроме явного `to` (старый адрес при
 *     смене, `account_blocked`/`email_removed`);
 *   • `bounced` запрещает письмо;
 *   • каждый вызов — отдельное событие (idempotency key с UUID), повторы
 *     одного и того же изменения не схлопываются.
 */
export interface NotifySecurityInput {
  uid: string;
  user: StoredUser;
  event: SecurityEvent;
  locale: Language;
  /** Явный получатель: старый адрес, письмо об удалении/блокировке. */
  to?: string;
  recipientKind?: 'contact' | 'former';
  publicName?: string;
}

export async function notifySecurityEvent(
  input: NotifySecurityInput,
): Promise<boolean> {
  const mail = getMailRuntimeConfig();
  if (!mail.enabled || !mail.available) return false;

  const explicit = input.to ? normalizeEmail(input.to) : null;
  const contact = normalizeEmail(input.user.contactEmail);
  const to = explicit ?? contact;
  if (!to) return false;

  if (!explicit) {
    if (!input.user.contactEmailVerifiedAt) return false;
    if (input.user.contactEmailStatus === 'bounced') return false;
  }

  const publicName =
    input.publicName ?? getInstanceConfig().instance.publicName;
  const rendered = renderSecurityMail({
    locale: input.locale,
    publicName,
    event: input.event,
  });

  const queued = await enqueueMail({
    uid: input.uid,
    to,
    locale: input.locale,
    kind: 'security',
    event: input.event,
    recipientKind: input.recipientKind ?? 'contact',
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
    idempotencyKey: `security:${input.event}:${input.uid}:${crypto.randomUUID()}`,
  });
  return queued.queued;
}
