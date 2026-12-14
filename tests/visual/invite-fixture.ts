import crypto from 'node:crypto';

/**
 * ─── LANDMARK: FIXTURE INVITE ──────────────────────────────────────────────
 * Детерминированный общий код приглашения для визуального стенда.
 *
 * Рантайм не хранит код в `party.json`: он выводит его из id стола и момента
 * выпуска приглашения (`deriveInviteCode`/`hashInviteCode` в
 * `src/lib/parties/invite-crypto.ts`) и сверяет HMAC записи с этой
 * производной. Поэтому фикстура обязана повторить ту же формулу: иначе
 * превью `/join/<code>` не находит приглашение, а сценарий вступления и
 * `openApp` ждут сетевой ответ впустую.
 *
 * Формула держится здесь локально, а не импортом серверного модуля: файл
 * читают и `global-setup` (Node), и спеки, а серверный модуль тянет
 * session-секрет и storage-зависимости. Меняя производную в рантайме,
 * поправьте и эту фикстуру.
 */

/** Фиксированный момент выпуска: от него зависит производный код. */
export const FIXTURE_INVITE_CREATED_AT = '2026-01-01T00:00:00.000Z';

const INVITE_CODE_LENGTH = 8;
/** Тот же алфавит, что `CROCKFORD_ALPHABET` в `src/lib/storage/crockford.ts`. */
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface FixtureInvite {
  /** Нормализованный код без дефиса (идёт в URL `/join/<code>`). */
  code: string;
  /** Код для чтения вслух и поле ввода: `XXXX-XXXX`. */
  formatted: string;
  /** HMAC-хэш кода: именно он лежит в `party.json#invite.hash`. */
  hash: string;
}

/**
 * Код и хэш для стола `partyId` при ключе `DCS_INVITE_KEY` (base64).
 * Без явного ключа рантайм выводит его из session secret, который тестам
 * неизвестен, поэтому пустой ключ — ошибка конфигурации стенда.
 */
export function fixtureInvite(
  partyId: string,
  keyBase64: string | undefined,
): FixtureInvite {
  const configured = keyBase64?.trim();
  if (!configured) {
    throw new Error(
      'fixtureInvite: не задан DCS_INVITE_KEY — код приглашения не вывести',
    );
  }
  const key = Buffer.from(configured, 'base64');
  const digest = crypto
    .createHmac('sha256', key)
    .update(`party-invite:code:${partyId}:${FIXTURE_INVITE_CREATED_AT}`)
    .digest();
  let code = '';
  for (let index = 0; index < INVITE_CODE_LENGTH; index += 1) {
    code += CROCKFORD_ALPHABET[digest[index] % CROCKFORD_ALPHABET.length];
  }
  const hash = crypto
    .createHmac('sha256', key)
    .update(`party-invite:${code}`)
    .digest('hex');
  return {
    code,
    formatted: `${code.slice(0, 4)}-${code.slice(4)}`,
    hash,
  };
}
