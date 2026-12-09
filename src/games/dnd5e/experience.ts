/**
 * ─── LANDMARK: DND5E EXPERIENCE ────────────────────────────────────────────
 * Таблица развития персонажа (PHB «Character Advancement»): опыт → уровень.
 * До этого пороги лежали двумя копиями — в `defaults.ts` и локально в
 * `sections/progression-section.tsx`; копии могли разойтись, а серверный
 * `derive` уровня вообще не пересчитывал.
 *
 * Здесь только данные и одна чистая функция: форма, лист и derive используют
 * её, чтобы «уровень по опыту» считался одинаково везде.
 */
export interface ExperienceThreshold {
  level: number;
  exp: number;
}

/** Минимальный опыт для уровня: 0/1, 300/2, … 355 000/20. */
export const EXPERIENCE_THRESHOLDS: readonly ExperienceThreshold[] = [
  { level: 1, exp: 0 },
  { level: 2, exp: 300 },
  { level: 3, exp: 900 },
  { level: 4, exp: 2700 },
  { level: 5, exp: 6500 },
  { level: 6, exp: 14000 },
  { level: 7, exp: 23000 },
  { level: 8, exp: 34000 },
  { level: 9, exp: 48000 },
  { level: 10, exp: 64000 },
  { level: 11, exp: 85000 },
  { level: 12, exp: 100000 },
  { level: 13, exp: 120000 },
  { level: 14, exp: 140000 },
  { level: 15, exp: 165000 },
  { level: 16, exp: 195000 },
  { level: 17, exp: 225000 },
  { level: 18, exp: 265000 },
  { level: 19, exp: 305000 },
  { level: 20, exp: 355000 },
];

/**
 * Уровень по опыту: последний порог, который опыт уже перешагнул.
 * Отрицательный/нечисловой опыт считается нулевым (1 уровень).
 */
export function calculateLevelFromExp(exp: number): number {
  if (!Number.isFinite(exp)) return 1;
  const value = Math.max(0, Math.trunc(exp));
  for (let index = EXPERIENCE_THRESHOLDS.length - 1; index >= 0; index -= 1) {
    const threshold = EXPERIENCE_THRESHOLDS[index];
    if (value >= threshold.exp) return threshold.level;
  }
  return 1;
}
