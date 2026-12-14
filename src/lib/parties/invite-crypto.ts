import crypto from 'crypto';

import { getSessionSecret } from '@/lib/session';
import { crockfordFromDigest, randomCrockford } from '@/lib/storage/shared';

import { INVITE_CODE_LENGTH, normalizeInviteCode } from './invite-code';

/**
 * ─── LANDMARK: INVITE CRYPTO ─────────────────────────────────────────────
 * Общий код приглашения — короткий bearer-секрет (8 символов Crockford
 * base32), поэтому на диске лежит HMAC-SHA256: копия `party.json` не должна
 * позволять офлайн-перебор восьмизначного пространства. Тот же хэш используют
 * именные одноразовые приглашения (`invites.json`).
 *
 * Ключ — `DCS_INVITE_KEY` (32 байта base64) или производная от session secret
 * с доменом `party-invite:key`. Менять ключ = инвалидировать выданные коды,
 * это ожидаемо и документируется в deployment.md.
 *
 * Общий код восстанавливается детерминированной производной от id стола и
 * момента выпуска: сам код в `party.json` не хранится, но его можно показать
 * после перезагрузки. Если хэш записи с производной не сошёлся (случайный код
 * или смена ключа), вступление по нему не сработает, а диалог попросит
 * выпустить новый код.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Ключ HMAC: явный env или доменная производная session secret. Env читается
 * при каждом вызове, поэтому тесты и смена ключа на старте процесса видны без
 * перезагрузки модуля.
 */
async function getInviteKey(): Promise<Buffer> {
  const configured = process.env.DCS_INVITE_KEY?.trim();
  if (configured) return Buffer.from(configured, 'base64');

  const sessionSecret = await getSessionSecret();
  return crypto
    .createHmac('sha256', sessionSecret)
    .update('party-invite:key')
    .digest();
}

/** Новый случайный код для именного приглашения (показывается один раз). */
export function generateInviteCode(): string {
  return randomCrockford(INVITE_CODE_LENGTH);
}

/** Детерминированный общий код: HMAC от id стола и момента выпуска. */
export async function deriveInviteCode(
  partyId: string,
  createdAt: string,
): Promise<string> {
  const key = await getInviteKey();
  const digest = crypto
    .createHmac('sha256', key)
    .update(`party-invite:code:${partyId}:${createdAt}`)
    .digest();
  return crockfordFromDigest(digest, INVITE_CODE_LENGTH);
}

/**
 * HMAC-хэш нормализованного кода. `secret` нужен тестам, чтобы проверить
 * стабильность ключа без чтения env.
 */
export async function hashInviteCode(
  code: string,
  secret?: string | Buffer,
): Promise<string> {
  const normalized = normalizeInviteCode(code);
  if (!normalized) throw new Error('Invalid invite code.');

  const key = secret ?? (await getInviteKey());
  return crypto
    .createHmac('sha256', key)
    .update(`party-invite:${normalized}`)
    .digest('hex');
}

/** Сравнение HMAC без утечки по времени; длины проверяются заранее. */
export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Срок жизни именного приглашения в миллисекундах (дни → мс). */
export function inviteDaysMs(days: number): number {
  return days * DAY_MS;
}
