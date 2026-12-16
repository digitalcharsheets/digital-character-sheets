/**
 * Арифметика сетки 0.5 для операций редактора: сдвиги, не выходящие за
 * пределы, и сдвиг дубликата у края. Вынесено из `edit.ts`, чтобы файл
 * оставался в бюджете строк; публичные имена по-прежнему отдаёт `edit.ts`.
 */

export const SCENE_SNAP = 0.5;

export function snapCell(value: number): number {
  return Math.round(value / SCENE_SNAP) * SCENE_SNAP;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Сдвиг кратен 0.5 и не выходит из диапазона `min…max`. Границы бывают не на
 * сетке (legacy-геометрия или габариты текста), поэтому после clamp округляем
 * внутрь диапазона: иначе координата после сдвига перестала бы быть кратной
 * 0.5 и PATCH её бы отклонил.
 */
export function snapShiftIntoRange(
  value: number,
  min: number,
  max: number,
): number {
  if (min > max) return 0;
  const lower = Math.ceil(min / SCENE_SNAP) * SCENE_SNAP;
  const upper = Math.floor(max / SCENE_SNAP) * SCENE_SNAP;
  // В диапазоне нет ни одной полуклетки (узкие legacy-габариты): сдвиг
  // невозможен, оставляем геометрию на месте, а не двигаем наугад.
  if (lower > upper) return 0;
  return clamp(snapCell(value), lower, upper);
}

/**
 * Сдвиг дубликата: сначала на `offset`, у края — в противоположную сторону,
 * а если фигура не помещается целиком — минимально внутрь сетки. Возвращает
 * сдвиг кратный 0.5; для фигуры шире сетки оставляет её на месте.
 */
export function fitShift(
  offset: number,
  left: number,
  right: number,
  max: number,
): number {
  if (right + offset <= max) return offset;
  if (left - offset >= 0) return -offset;
  return snapShiftIntoRange(max - right, -left, max - right);
}
