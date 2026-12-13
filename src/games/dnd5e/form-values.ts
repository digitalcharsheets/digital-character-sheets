/**
 * Приведение значений полей формы и подписей листа.
 *
 * `react-hook-form` хранит введённое в `<input type="number">` строкой, а
 * формулы D&D ждут число: без приведения `calculateLevelFromExp('6500')`
 * возвращал 1, а `abilityModifier('16')` — модификатор 0. Эти помощники
 * вынесены из компонентов, чтобы их поведение проверялось юнит-тестом.
 */

/** Число из поля формы; пустое/нечисловое значение даёт `fallback`. */
export function formNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

/**
 * Целое число в границах схемы. Редакторы листа не должны пропускать в
 * состояние значение, которое сервер отклонит целиком (характеристика 31,
 * модификатор 150, отрицательные монеты): иначе 400 отбивает весь патч, и
 * вместе с полем теряются остальные правки того же Save.
 */
export function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number = min,
): number {
  const parsed =
    typeof value === 'number' ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

/**
 * Подпись скорости. У персонажа это целое число футов, у спутника —
 * свободный текст («5 ft, fly 60 ft»), который нельзя обрезать до числа:
 * именно обрезка ломала сохранение спутника и его отображение. Единица
 * измерения приходит из словаря: в RU это «фт», а не захардкоженное «ft».
 */
export function formatSpeed(speed: number | string, unit = 'ft'): string {
  if (typeof speed === 'number') return `${speed}${unit}`;
  const trimmed = speed.trim();
  return /^\d+$/.test(trimmed) ? `${trimmed}${unit}` : trimmed;
}
