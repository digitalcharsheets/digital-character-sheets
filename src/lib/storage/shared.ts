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

/**
 * LANDMARK: PATH SAFETY (CLIENT)
 * id приходит из URL и попадает в путь на сервере, но проверка нужна и клиенту:
 * редактор сцены валидирует id токенов и примитивов до сохранения. Правило
 * алфавита и разделителей живёт здесь, без `node:path`; сборка пути и
 * проверка выхода из каталога (`resolveInside`) — в `path-safety.ts`.
 */
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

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
  isGrantId,
  isInviteId,
  isMemberId,
  isNoteId,
  isPartyId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
  isSessionId,
  isSharedId,
  newGrantId,
  newInviteId,
  newMemberId,
  newNoteId,
  newPartyId,
  newSceneId,
  newScenePrimitiveId,
  newSceneTokenId,
  newSessionId,
  newSharedId,
  randomCrockford,
} from './entity-ids';
