import { readCharacterRevision } from './character-revision';
import type { Character } from './types';

/**
 * ─── LANDMARK: CHARACTER FRESHNESS ─────────────────────────────────────────
 * Клиентская часть свежести: условные запросы по `ETag`/`rev` и безопасное
 * применение чужой версии листа.
 *
 * `If-None-Match` избавляет от перезаписи состояния, когда на сервере ничего
 * не изменилось (`304`), а `If-Match` не даёт затереть чужую правку (`409`).
 * Ответ, пришедший из более старой версии, чем уже показанная, не применяется:
 * GET мог стартовать раньше собственного PUT и вернуться позже него.
 */

/** Заголовок условного GET; без сохранённого ETag — обычный запрос. */
export function ifNoneMatchHeaders(
  etag: string | null | undefined,
): Record<string, string> {
  return etag ? { 'If-None-Match': etag } : {};
}

/**
 * `If-Match` по версии, на которой сделана правка. Если `rev` ещё неизвестен
 * (старый лист без поля), ставим `*`: заголовок обязателен, но конкретную
 * версию проверить не с чем.
 */
export function ifMatchHeaders(
  revision: number | undefined,
): Record<string, string> {
  if (typeof revision !== 'number' || !Number.isFinite(revision)) {
    return { 'If-Match': '*' };
  }
  return { 'If-Match': `"${Math.max(0, Math.trunc(revision))}"` };
}

/**
 * Входящий лист не старее локального. `false` — это запоздавший ответ на GET,
 * начатый до собственного PUT; его нельзя применять, иначе экран откатится
 * на предыдущую версию.
 */
export function shouldApplyServerCharacter(
  incoming: Character,
  local: Character | undefined,
): boolean {
  if (!local) return true;
  return readCharacterRevision(incoming) >= readCharacterRevision(local);
}

/**
 * Список с сервера: у каждого листа выигрывает более новая версия. Удалённые
 * на сервере листы из списка исчезают — иначе карточка «удалённого» висела бы
 * до перезагрузки.
 */
export function mergeServerCharacters(
  incoming: Character[],
  local: Character[],
): Character[] {
  const localById = new Map(local.map((item) => [item.id, item]));
  return incoming.map((item) => {
    const current = localById.get(item.id);
    if (!current) return item;
    return shouldApplyServerCharacter(item, current) ? item : current;
  });
}
