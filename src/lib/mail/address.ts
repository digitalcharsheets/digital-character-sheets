import crypto from 'node:crypto';
import { domainToASCII } from 'node:url';

/**
 * ─── LANDMARK: EMAIL ADDRESS ────────────────────────────────────────────────
 * Канонический адрес почтового канала — `contactEmail`. Одна нормализация на
 * все пути (регистрация, смена логина, индекс, токены, лимиты): иначе один и
 * тот же ящик попадёт в индекс дважды, а лимит по адресу обойдётся регистром
 * или юникод-доменом.
 *
 * Правила намеренно узкие: это контакт для писем, а не RFC-5322-парсер.
 * Регистр локальной части и домена приводится к нижнему: практические
 * провайдеры не различают `Hero@Example.com` и `hero@example.com`, а индекс
 * уникальности должен быть детерминированным. IDN-домен переводится в ASCII
 * (`домен.рф` → `xn--...`), чтобы письмо и индекс видели один и тот же адрес.
 *
 * CR/LF и любые пробелы запрещены: адрес попадает в заголовки письма, и
 * перевод строки там — инъекция.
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

/**
 * Хэш нормализованного адреса для индексов, лимитов и токенов: файлы data-dir
 * и снапшот лимитера не должны хранить сам адрес. SHA-256 детерминирован,
 * поэтому один и тот же ящик всегда даёт один ключ.
 */
export function hashEmail(email: string): string {
  return crypto.createHash('sha256').update(email, 'utf8').digest('hex');
}

/**
 * Маска для показа: `a***@example.com`. Полный адрес не возвращается даже
 * владельцу сессии — страница входа и карточка настроек должны назвать ящик,
 * не превращаясь в листинг адресов в истории экрана. Домен оставляем: по нему
 * человек узнаёт свой ящик.
 */
export function maskEmail(input: unknown): string | null {
  const email = normalizeEmail(input);
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at <= 0) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return `${local.slice(0, 1)}***@${domain}`;
}
