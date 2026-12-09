/**
 * ─── LANDMARK: DND5E MIGRATIONS ────────────────────────────────────────────
 * Цепочка версий схемы листа 5e: 1 → 2 → 3.
 *
 * `v1 → v2` — дискриминант редакции: хост ставит `systemId` и убирает legacy
 * `edition`. Собственных потерь полей у редакции нет, поэтому шаг
 * ничего не переписывает, а только фиксирует версию, — но без него цепочка
 * `1 → 2` не объявлена, и лист «старой» версии неотличим от битого.
 *
 * `v2 → v3` — необязательные поля листа плюс канонизация мировоззрений:
 * сохранённое `True Neutral` становится `Neutral` (термин PHB). Шаг
 * идемпотентен и не трогает другие значения.
 */

type RawRecord = Record<string, unknown>;

/** v1 → v2: дискриминант редакции (ставит хост, шаг фиксирует версию). */
export function migrateDnd5eV1toV2(character: Readonly<RawRecord>): RawRecord {
  const next: RawRecord = { ...character };
  delete next.edition;
  return next;
}

/** v2 → v3: канонизация мировоззрения PHB (`True Neutral` → `Neutral`). */
export function migrateDnd5eV2toV3(character: Readonly<RawRecord>): RawRecord {
  const next: RawRecord = { ...character };
  if (next.alignment === 'True Neutral') next.alignment = 'Neutral';
  return next;
}
