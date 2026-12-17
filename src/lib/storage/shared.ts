/**
 * ─── LANDMARK: STORAGE / SHARED ─────────────────────────────────────────────
 * Клиентски безопасная часть storage: только чистые функции и Web Crypto.
 *
 * Здесь живут идентификаторы сущностей и алфавит Crockford: их генерирует и
 * браузер (редактор сцены создаёт токены до сохранения), и сервер. Поэтому
 * модуль не имеет права импортировать `node:*`, `fs` и серверные примитивы —
 * иначе он попадёт в клиентский бандл и сборка упадёт.
 *
 * Публичные входы системы storage: `@/lib/storage` (сервер),
 * `@/lib/storage/shared` (этот файл), `@/lib/storage/client` (клиентский
 * SaveController). Глубокие импорты из других систем запрещены гейтом
 * `npm run systems:check`.
 */

import { CROCKFORD_BODY_LENGTH, randomCrockfordBody } from './crockford';

/**
 * LANDMARK: PATH SAFETY (CLIENT)
 * id приходит из URL и попадает в путь на сервере, но проверка нужна и клиенту:
 * редактор сцены валидирует id токенов и примитивов до сохранения. Правило
 * алфавита и разделителей живёт здесь, без `node:path`; сборка пути и
 * проверка выхода из каталога (`resolveInside`) — в `path-safety.ts`.
 */
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Группа примитивов сцены: `grp_` + 10 Crockford base32. Как и id примитива,
 * генерируется клиентом до сохранения; в файл попадает только как поле
 * `groupId` примитива, отдельной сущности у группы нет.
 */
const SCENE_GROUP_ID_RE = /^grp_[0-9A-HJKMNP-TV-Z]{10}$/;

export function isSceneGroupId(value: unknown): value is string {
  return typeof value === 'string' && SCENE_GROUP_ID_RE.test(value);
}

export function newSceneGroupId(): string {
  return `grp_${randomCrockfordBody(CROCKFORD_BODY_LENGTH)}`;
}

/** Максимальная длина безопасного id (совпадает с литералом в `SAFE_ID_RE`). */
export const MAX_SAFE_ID_LENGTH = 64;

export function isSafeId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!SAFE_ID_RE.test(value)) return false;
  return !value.includes('/') && !value.includes('\\');
}

export {
  CROCKFORD_ALPHABET,
  CROCKFORD_BODY_LENGTH,
  randomCrockfordBody,
} from './crockford';

export {
  crockfordFromDigest,
  isChapterId,
  isGrantId,
  isInviteId,
  isLocationId,
  isMemberId,
  isNoteId,
  isPartyId,
  isPortalId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
  isSessionId,
  isSharedId,
  newChapterId,
  newGrantId,
  newInviteId,
  newLocationId,
  newMemberId,
  newNoteId,
  newPartyId,
  newPortalId,
  newSceneId,
  newScenePrimitiveId,
  newSceneTokenId,
  newSessionId,
  newSharedId,
  randomCrockford,
} from './entity-ids';

/**
 * ─── LANDMARK: REVISION HELPERS ─────────────────────────────────────────────
 * Один парсер и один формат `If-Match` для всех ресурсов: лист, стол, гранты,
 * документ и сцена используют сильный валидатор `"<rev>"`, `*` и список через
 * запятую. Домены сохраняют свои поля и смысл (`rev`, `grantsRev`), общим
 * остаётся только разбор заголовка и чтение/штамп счётчика.
 */

export type IfMatch = { any: true } | { revs: number[] };

/**
 * Разобрать `If-Match`. `null` — заголовок не по формату: вызывающий отвечает
 * `400 invalid_if_match`, а не молча игнорирует защиту.
 */
export function parseIfMatch(header: string): IfMatch | null {
  const tokens = header
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token !== '');
  if (tokens.length === 0) return null;
  // `*` — самостоятельное значение по RFC 9110; смешивать его с тегами
  // бессмысленно, поэтому не принимаем.
  if (tokens.includes('*')) {
    return tokens.length === 1 ? { any: true } : null;
  }
  const revs: number[] = [];
  for (const token of tokens) {
    const match = /^"(\d+)"$/.exec(token);
    if (!match) return null;
    revs.push(Number(match[1]));
  }
  return { revs };
}

/**
 * Собрать `If-Match`: `"7"` для известной версии и `*`, когда версии ещё нет
 * (старый лист без `rev`). Нечисловая версия не должна превращаться в `NaN`.
 */
export function formatIfMatch(revision: number | undefined): string {
  if (typeof revision !== 'number' || !Number.isFinite(revision)) return '*';
  return `"${Math.max(0, Math.trunc(revision))}"`;
}

export function matchesIfMatch(value: IfMatch, revision: number): boolean {
  return 'any' in value ? true : value.revs.includes(revision);
}

/**
 * Поле версии некоторого объекта. Всё, что не конечное неотрицательное целое
 * (поле отсутствует, строка, дробь, отрицательное), читается как 0 — старый
 * формат должен открываться без миграции.
 */
export function readRevisionField(record: unknown, field: string): number {
  if (!record || typeof record !== 'object') return 0;
  const value = (record as Record<string, unknown>)[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const integer = Math.trunc(value);
  return integer > 0 ? integer : 0;
}

/** Новая копия объекта с полем версии, увеличенным на единицу. */
export function stampRevision<T extends Record<string, unknown>>(
  record: T,
  field: string,
): T {
  return { ...record, [field]: readRevisionField(record, field) + 1 } as T;
}
