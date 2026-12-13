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
 * Подпись скорости. У персонажа это целое число футов, у спутника —
 * свободный текст («5 ft, fly 60 ft»), который нельзя обрезать до числа:
 * именно обрезка ломала сохранение спутника и его отображение.
 */
export function formatSpeed(speed: number | string): string {
  if (typeof speed === 'number') return `${speed}ft`;
  const trimmed = speed.trim();
  return /^\d+$/.test(trimmed) ? `${trimmed}ft` : trimmed;
}
