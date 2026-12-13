import crypto from 'crypto';
import { domainToASCII } from 'node:url';

/**
 * Идентификаторы пользователя.
 *
 * ─── LANDMARK: IMMUTABLE USER ID ─────────────────────────────────────────────
 * Раньше uid вычислялся из логина (`user-<base36-хеш>`), поэтому смена логина
 * означала физический перенос каталога с листами. Теперь uid — случайный и
 * неизменяемый: он выдаётся один раз при регистрации и живёт в `user.json`,
 * а логин — обычный изменяемый атрибут (см. `user-index.ts`).
 *
 * UID попадает в путь `<data-dir>/users/<uid>/`, поэтому формат проверяется:
 * только строчные hex и дефисы (UUID v4). Это защищает от `..` и `/` в пути,
 * даже если значение когда-нибудь придёт не из cookie.
 */

const UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Новый неизменяемый идентификатор пользователя (UUID v4). */
export function newUid(): string {
  return crypto.randomUUID();
}

/** Проверка формата uid. */
export function isUid(value: unknown): value is string {
  return typeof value === 'string' && UID_RE.test(value);
}

/**
 * Логин нормализуется одинаково при регистрации, входе, смене логина и
 * восстановлении: без регистра и внешних пробелов. Именно эта строка — ключ
 * индекса `логин → uid`.
 */
export function normalizeLogin(login: string): string {
  return String(login ?? '')
    .toLowerCase()
    .trim();
}

/** Человекочитаемое имя по умолчанию: часть логина до `@`. */
export function defaultDisplayName(login: string): string {
  return normalizeLogin(login).split('@')[0];
}

/* ─── Почтовый адрес ──────────────────────────────────────────────────────
 * Нормализация `contactEmail` живёт в ядре: одно правило для регистрации,
 * смены логина, индекса и лимитов, и профиль-схема не импортирует доменный
 * модуль. IDN-домен переводится в ASCII, CR/LF запрещены (инъекция в
 * заголовок письма).
 */

/** Локальная часть: печатные ASCII-символы без пробела и спец-разделителей. */
const LOCAL_PART_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/i;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

const MAX_LOCAL = 64;
const MAX_DOMAIN = 253;
const MAX_TOTAL = 254;

/**
 * Нормализовать адрес или вернуть `null`, если это не пригодный для писем
 * email. Функция не бросает: её вызывают на пользовательском вводе и на
 * данных из старых профилей.
 */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;

  // Перевод строки в заголовке письма — инъекция; проверяем до trim, иначе
  // хвостовой CRLF «исчезнет» и адрес молча станет валидным.
  if (/[\u0000-\u001f\u007f]/.test(input)) return null;

  const value = input.trim();
  if (!value) return null;

  // Пробелы внутри адреса не бывают частью валидного ящика.
  if (/\s/.test(value)) return null;

  const at = value.lastIndexOf('@');
  if (at <= 0 || value.indexOf('@') !== at) return null;

  const local = value.slice(0, at);
  let domain = value.slice(at + 1);
  if (!local || !domain) return null;
  if (local.length > MAX_LOCAL || domain.length > MAX_DOMAIN) return null;
  if (!LOCAL_PART_RE.test(local)) return null;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return null;
  }

  if (!/^[\x00-\x7f]+$/.test(domain)) {
    const ascii = domainToASCII(domain);
    if (!ascii) return null;
    domain = ascii;
  }
  domain = domain.toLowerCase();
  if (domain.length > MAX_DOMAIN) return null;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return null;
  }

  const labels = domain.split('.');
  // Домен без точки (`user@localhost`) не годится для почтового канала.
  if (labels.length < 2) return null;
  for (const label of labels) {
    if (!DOMAIN_LABEL_RE.test(label)) return null;
  }
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || /^\d+$/.test(tld)) return null;

  const normalized = `${local.toLowerCase()}@${domain}`;
  return normalized.length <= MAX_TOTAL ? normalized : null;
}
