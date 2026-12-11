/**
 * ─── LANDMARK: INVITE CODE ────────────────────────────────────────────────
 * Формат и нормализация кода приглашения — чистый модуль: его читают и
 * сервер (HMAC, вступление), и клиентская страница `/join/<code>`. Иначе
 * правила нормализации пришлось бы держать в двух местах, и ссылка с
 * «O» вместо «0» работала бы только после отправки формы.
 *
 * Алфавит — Crockford base32 без `I`, `L`, `O`, `U`: `0`/`1` однозначны, а
 * `O`/`I`/`L` исправляются как типичные ошибки чтения вслух.
 */
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/**
 * Показать код группами по четыре: `KSKK-XQG4`. Ввод/хэш работают с
 * нормализованным кодом без дефиса, дефисы — только для чтения вслух.
 */
export function formatInviteCode(code: string): string {
  const normalized = normalizeInviteCode(code) ?? code;
  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

/** Нормализовать ввод человека; `null` — код не той формы. */
export function normalizeInviteCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return INVITE_CODE_RE.test(cleaned) ? cleaned : null;
}
