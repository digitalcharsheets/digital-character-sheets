import crypto from 'node:crypto';

import { getInstanceConfig } from '../config';
import { listStoredUsers, type StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import { enqueueMail } from './outbox';
import { renderServiceMail } from './templates/service';

/**
 * ─── LANDMARK: SERVICE CAMPAIGN ─────────────────────────────────────────────
 * Сервисная/срочная рассылка подтверждённым, не заблокированным адресам со
 * статусом `ok`. Дедупликация — на уровне постановки: ключ
 * `campaign:<campaignId>:<uid>`, поэтому повторная постановка того же письма
 * не создаёт дубль.
 *
 * Никаких opt-in/отписок и продуктовых писем: это сообщение оператора об
 * изменении/сбое, а не маркетинг.
 */

export interface CampaignInput {
  subjectEn: string;
  subjectRu: string;
  textEn: string;
  textRu: string;
}

export interface CampaignResult {
  campaignId: string;
  recipients: number;
  queued: number;
}

function validSubject(value: string): boolean {
  return value.trim() !== '' && value.length <= 200 && !/[\r\n]/.test(value);
}

function validText(value: string): boolean {
  return value.trim() !== '' && value.length <= 20_000;
}

/** Аудитория: подтверждённый адрес, не заблокирован, статус ok. */
export async function listMailAudience(): Promise<StoredUser[]> {
  const users = await listStoredUsers();
  return users.filter((user) => {
    if (user.isBlocked) return false;
    if (!user.contactEmailVerifiedAt) return false;
    if (user.contactEmailStatus === 'bounced') return false;
    return normalizeEmail(user.contactEmail) !== null;
  });
}

export async function countMailAudience(): Promise<number> {
  return (await listMailAudience()).length;
}

/**
 * Поставить рассылку в очередь. Возвращает число получателей и фактически
 * поставленных писем (при переполнении очереди service-письма отбрасываются).
 */
export async function sendServiceCampaign(
  input: CampaignInput,
): Promise<CampaignResult> {
  if (
    !validSubject(input.subjectEn) ||
    !validSubject(input.subjectRu) ||
    !validText(input.textEn) ||
    !validText(input.textRu)
  ) {
    throw new Error('Invalid campaign content.');
  }

  const campaignId = crypto.randomUUID();
  const publicName = getInstanceConfig().instance.publicName;
  const audience = await listMailAudience();
  let queued = 0;

  for (const user of audience) {
    const email = normalizeEmail(user.contactEmail);
    if (!email) continue;
    const locale = user.language ?? 'ru';
    const rendered = renderServiceMail({
      locale,
      publicName,
      subject: locale === 'en' ? input.subjectEn : input.subjectRu,
      text: locale === 'en' ? input.textEn : input.textRu,
    });
    const result = await enqueueMail({
      uid: user.uid,
      to: email,
      locale,
      kind: 'service',
      recipientKind: 'contact',
      campaignId,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      idempotencyKey: `campaign:${campaignId}:${user.uid}`,
    });
    if (result.queued) queued += 1;
  }

  return { campaignId, recipients: audience.length, queued };
}
