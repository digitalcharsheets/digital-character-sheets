import {
  CROCKFORD_ALPHABET,
  CROCKFORD_BODY_LENGTH,
  randomCrockfordBody,
} from './crockford';

/**
 * ─── LANDMARK: PARTY IDS ───────────────────────────────────────────────────
 * Идентификаторы партии и её частей отделены от uid: клиенту уходит только
 * `p_…`/`m_…`/`g_…`, поэтому член партии не раскрывает аккаунт, а id из URL
 * нельзя подставить в путь без проверки.
 *
 * Тело — 10 символов Crockford base32. Это 50 бит энтропии; алфавит без
 * `I`, `L`, `O`, `U` не путается при чтении вслух, а `0`/`1` остаются
 * однозначными. Префикс и алфавит проверяет регулярка на входе каждого id:
 * `data-dir.ts` собирает путь только после `isPartyId`.
 */

const BODY_LENGTH = CROCKFORD_BODY_LENGTH;
const CROCKFORD_BODY = '[0-9A-HJKMNP-TV-Z]{10}';

const PARTY_ID_RE = new RegExp(`^p_${CROCKFORD_BODY}$`);
const MEMBER_ID_RE = new RegExp(`^m_${CROCKFORD_BODY}$`);
const GRANT_ID_RE = new RegExp(`^g_${CROCKFORD_BODY}$`);
const NOTE_ID_RE = new RegExp(`^n_${CROCKFORD_BODY}$`);
const SHARED_ID_RE = new RegExp(`^s_${CROCKFORD_BODY}$`);
const INVITE_ID_RE = new RegExp(`^i_${CROCKFORD_BODY}$`);
const SCENE_ID_RE = new RegExp(`^sc_${CROCKFORD_BODY}$`);
const PRIMITIVE_ID_RE = new RegExp(`^sp_${CROCKFORD_BODY}$`);
const SCENE_TOKEN_ID_RE = new RegExp(`^tk_${CROCKFORD_BODY}$`);
const PORTAL_ID_RE = new RegExp(`^po_${CROCKFORD_BODY}$`);
const CHAPTER_ID_RE = new RegExp(`^ch_${CROCKFORD_BODY}$`);
const LOCATION_ID_RE = new RegExp(`^loc_${CROCKFORD_BODY}$`);

/**
 * Случайное тело Crockford base32 заданной длины. Общее для id и кодов
 * приглашения: одна реализация алфавита, а не две копии.
 */
export function randomCrockford(length: number): string {
  return randomCrockfordBody(length);
}

function randomBody(): string {
  return randomCrockford(BODY_LENGTH);
}

/**
 * Детерминированное тело Crockford base32 из байтов дайджеста. Нужно коду
 * приглашения, который обязан восстанавливаться после перезагрузки без
 * хранения самого кода: HMAC-дайджест стабилен при том же ключе.
 */
export function crockfordFromDigest(digest: Buffer, length: number): string {
  let body = '';
  for (let index = 0; index < length; index += 1) {
    body += CROCKFORD_ALPHABET[digest[index] % CROCKFORD_ALPHABET.length];
  }
  return body;
}

/** Новый id партии: `p_` + 10 символов Crockford base32. */
export function newPartyId(): string {
  return `p_${randomBody()}`;
}

/** Строгий формат id партии: нижний регистр префикса, верхний — тело. */
export function isPartyId(value: unknown): value is string {
  return typeof value === 'string' && PARTY_ID_RE.test(value);
}

/** Новый id участника партии: `m_` + 10 символов. */
export function newMemberId(): string {
  return `m_${randomBody()}`;
}

/** Формат id участника; uid участника наружу не отдаётся. */
export function isMemberId(value: unknown): value is string {
  return typeof value === 'string' && MEMBER_ID_RE.test(value);
}

/** Новый id именного приглашения: `i_` + 10 символов. */
export function newInviteId(): string {
  return `i_${randomBody()}`;
}

/** Формат id именного приглашения: им нельзя подставить путь. */
export function isInviteId(value: unknown): value is string {
  return typeof value === 'string' && INVITE_ID_RE.test(value);
}

/** Новый id гранта: `g_` + 10 символов. */
export function newGrantId(): string {
  return `g_${randomBody()}`;
}

/** Формат id гранта. */
export function isGrantId(value: unknown): value is string {
  return typeof value === 'string' && GRANT_ID_RE.test(value);
}

/** Новый id документа заметок мастера: `n_` + 10 символов. */
export function newNoteId(): string {
  return `n_${randomBody()}`;
}

/** Формат id документа заметок. */
export function isNoteId(value: unknown): value is string {
  return typeof value === 'string' && NOTE_ID_RE.test(value);
}

/** Новый id общего документа/раздатки: `s_` + 10 символов. */
export function newSharedId(): string {
  return `s_${randomBody()}`;
}

/** Формат id общего документа. */
export function isSharedId(value: unknown): value is string {
  return typeof value === 'string' && SHARED_ID_RE.test(value);
}

/**
 * Новый id сессии журнала: тоже `s_`, но файл другой (`journal.json`), поэтому
 * префикс не сталкивается с общими документами.
 */
export function newSessionId(): string {
  return `s_${randomBody()}`;
}

/** Формат id сессии журнала. */
export function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && SHARED_ID_RE.test(value);
}

/** Новый id главы: `ch_` + 10 символов; живёт в `party.json`. */
export function newChapterId(): string {
  return `ch_${randomBody()}`;
}

/** Формат id главы. */
export function isChapterId(value: unknown): value is string {
  return typeof value === 'string' && CHAPTER_ID_RE.test(value);
}

/** Новый id локации: `loc_` + 10 символов; живёт в `party.json`. */
export function newLocationId(): string {
  return `loc_${randomBody()}`;
}

/** Формат id локации. */
export function isLocationId(value: unknown): value is string {
  return typeof value === 'string' && LOCATION_ID_RE.test(value);
}

/** Новый id сцены: `sc_` + 10 символов; имя файла `scenes/<id>.json`. */
export function newSceneId(): string {
  return `sc_${randomBody()}`;
}

/** Формат id сцены. Проверяется до сборки пути из URL. */
export function isSceneId(value: unknown): value is string {
  return typeof value === 'string' && SCENE_ID_RE.test(value);
}

/** Формат id примитива сцены. */
export function isScenePrimitiveId(value: unknown): value is string {
  return typeof value === 'string' && PRIMITIVE_ID_RE.test(value);
}

/** Формат id токена сцены. */
export function isSceneTokenId(value: unknown): value is string {
  return typeof value === 'string' && SCENE_TOKEN_ID_RE.test(value);
}

/**
 * Новый id портала/перехода сцены: `po_` + 10 Crockford. Как и токены,
 * портал получает id на клиенте до сохранения, поэтому Web Crypto.
 */
export function newPortalId(): string {
  return `po_${randomCrockfordBody(BODY_LENGTH)}`;
}

/** Формат id портала сцены. */
export function isPortalId(value: unknown): value is string {
  return typeof value === 'string' && PORTAL_ID_RE.test(value);
}

/**
 * Новый id примитива/токена сцены. Генерирует клиент до сохранения, поэтому
 * функции не тянут серверный `crypto` — только Web Crypto из `crockford.ts`.
 */
export function newScenePrimitiveId(): string {
  return `sp_${randomCrockfordBody(BODY_LENGTH)}`;
}

export function newSceneTokenId(): string {
  return `tk_${randomCrockfordBody(BODY_LENGTH)}`;
}
