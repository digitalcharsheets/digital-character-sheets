/**
 * Арифметика сетки 0.5 для операций редактора: сдвиги, не выходящие за
 * пределы, и сдвиг дубликата у края. Вынесено из `edit.ts`, чтобы файл
 * оставался в бюджете строк; публичные имена по-прежнему отдаёт `edit.ts`.
 */

export const SCENE_SNAP = 0.5;

/**
 * Шаг расстановки токенов — 0.25 клетки: мельче сетки постройки сцены (0.5).
 * Так токен 1×1 может встать вплотную к стене (толщина 0.24) без нахлёста:
 * на полуклетке край токена попадает на полосу стены, а на четверти — нет.
 */
export const TOKEN_SNAP = 0.25;

export function snapCell(value: number): number {
  return Math.round(value / SCENE_SNAP) * SCENE_SNAP;
}

export function snapTokenCell(value: number): number {
  return Math.round(value / TOKEN_SNAP) * TOKEN_SNAP;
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
  step: number = SCENE_SNAP,
): number {
  if (min > max) return 0;
  const lower = Math.ceil(min / step) * step;
  const upper = Math.floor(max / step) * step;
  // В диапазоне нет ни одного шага (узкие legacy-габариты): сдвиг
  // невозможен, оставляем геометрию на месте, а не двигаем наугад.
  if (lower > upper) return 0;
  const snapped = Math.round(value / step) * step;
  return clamp(snapped, lower, upper);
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
