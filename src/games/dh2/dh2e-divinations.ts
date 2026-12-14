/**
 * ─── LANDMARK: DH2E DIVINATIONS ────────────────────────────────────────────
 * Пророчества 2e — строки таблицы 2-9 с диапазоном d100; в листе хранится
 * id строки (`d100-10`), а не текст. DH1-значения в лист 2e не переносятся:
 * baseline читает только текущий формат.
 */

import { DH2E_DIVINATIONS } from './dh2e-data';

const BY_ID = new Map(DH2E_DIVINATIONS.map((row) => [row.id, row]));

export function isDivinationId(value: string): boolean {
  return BY_ID.has(value);
}
