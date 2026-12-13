/**
 * ─── LANDMARK: DISPLAY POLICY ────────────────────────────────────────────
 * Политика ссылки на публичный экран: формат и длина токена, допустимый срок
 * и старый формат. Вынесена из `link.ts`, чтобы размер и сроки читались как
 * одно правило, а не искались по коду выпуска и проверки.
 */

/**
 * Токен — 16 символов Crockford base32 (80 бит), сгруппированные по четыре:
 * `ABCD-EFGH-JKMN-PQRS`. Такой код можно продиктовать и набрать на ТВ-пульте;
 * для bearer-ссылки с HMAC-производной и рейт-лимитом 80 бит достаточно.
 * Старые 43-символьные base64url ссылки продолжают разрешаться по хэшу, пока
 * их не перевыпустят.
 */
export const DISPLAY_TOKEN_CHARS = 16;
export const DISPLAY_TOKEN_GROUP = 4;
export const DISPLAY_MAX_EXPIRY_DAYS = 365;

export const CROCKFORD_CHAR = '0-9A-HJKMNP-TV-Z';
export const LEGACY_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const TOKEN_CHAR_RE = new RegExp(`^[${CROCKFORD_CHAR}]$`);
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Длительность ссылки из тела запроса. `null` — до отзыва. */
export type DisplayExpiryDays = number | null;
