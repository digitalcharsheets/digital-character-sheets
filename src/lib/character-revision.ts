/**
 * ─── LANDMARK: CHARACTER REVISION ──────────────────────────────────────────
 * `rev` — серверный счётчик содержимого листа: целое >= 0, растёт на 1 при
 * каждой принятой записи содержимого. Он не входит в игровую схему, не
 * повышает `schemaVersion` и не переносится между аккаунтами.
 *
 * Счётчик переживает рестарт и копирование файла, поэтому на нём строятся
 * порядок событий и серверная проверка конфликта. `mtime` для этого не
 * годится: он может совпасть в одну миллисекунду и меняется при простом
 * копировании.
 *
 * Файл чистый (без fs): его используют и серверная запись, и чтение.
 */

/** Имя поля в файле листа; отдельного `__rev` нет. */
const CHARACTER_REVISION_FIELD = 'rev';

/**
 * `rev` из файла или ответа API. Всё, что не конечное неотрицательное целое
 * (поле отсутствует, строка, дробь, отрицательное), читается как 0 — старый
 * формат должен открываться без миграции.
 */
export function readCharacterRevision(source: unknown): number {
  if (!source || typeof source !== 'object') return 0;
  const value = (source as Record<string, unknown>)[CHARACTER_REVISION_FIELD];
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const integer = Math.trunc(value);
  return integer > 0 ? integer : 0;
}

/** Поставить конкретное значение (чтение старого файла, инициализация). */
export function setCharacterRevision<T extends Record<string, unknown>>(
  character: T,
  revision: number,
): T & { rev: number } {
  return { ...character, [CHARACTER_REVISION_FIELD]: revision };
}

/**
 * Штамп +1 к базовой версии. `baseRevision` передают, когда объект на руках
 * ещё не несёт актуального `rev` (например, первый разбор файла): иначе
 * счётчик мог бы откатиться назад.
 */
export function stampCharacterRevision<T extends Record<string, unknown>>(
  character: T,
  baseRevision?: number,
): T & { rev: number } {
  const base =
    typeof baseRevision === 'number' && Number.isFinite(baseRevision)
      ? Math.max(0, Math.trunc(baseRevision))
      : readCharacterRevision(character);
  return { ...character, [CHARACTER_REVISION_FIELD]: base + 1 };
}
