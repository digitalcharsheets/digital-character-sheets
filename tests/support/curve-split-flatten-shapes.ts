import { expect } from 'vitest';

import type { CurveArc, CurveCubic, CurveLine, ScenePoint } from '@/lib/scene';

/**
 * ─── LANDMARK: CURVE SPLIT/FLATTEN TEST SHAPES ────────────────────────────
 * Общие фигуры и проверки тестов `curve-split.test.ts` и
 * `curve-flatten.test.ts`: фабрики мировых сегментов и типовые кривые, на
 * которых проверяются сохранение типа при разбиении, длина и стрелка
 * уплотнения. Только для тестов: в рантайм и корпус не входит.
 */

export const pt = (x: number, y: number): ScenePoint => ({ x, y });
export const line = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): CurveLine => ({ kind: 'L', a: pt(ax, ay), b: pt(bx, by) });
export const arc = (
  ...v: [number, number, number, number, number, number, number]
): CurveArc => ({
  kind: 'A',
  cx: v[0],
  cy: v[1],
  rx: v[2],
  ry: v[3],
  rotation: v[4],
  start: v[5],
  end: v[6],
});
export const cubic = (
  ...v: [number, number, number, number, number, number, number, number]
): CurveCubic => ({
  kind: 'C',
  p0: pt(v[0], v[1]),
  c1: pt(v[2], v[3]),
  c2: pt(v[4], v[5]),
  p3: pt(v[6], v[7]),
});

/** Круг радиуса 2 с центром (1.5, −2): полный оборот, sweep = 2π. */
export const CIRCLE = arc(1.5, -2, 2, 2, 0, 0, Math.PI * 2);
/** Повёрнутый эллипс (3; 1.2) с частичной дугой. */
export const ELLIPSE = arc(-1, 2, 3, 1.2, 0.6, -0.7, 2.2);
/** Обращённая дуга: sweep < 0, start > end. */
export const REVERSED = arc(0.5, 0.5, 2, 1, -0.4, 2.2, -0.7);
/** S-кривая: x(t) = 3t, y(t) = 9t(1−t)(1−2t). */
export const S_CURVE = cubic(0, 0, 1, 3, 2, -3, 3, 0);
/** Прямая кубика: x(t) = 3t, y = 0. */
export const STRAIGHT_CUBIC = cubic(0, 0, 1, 0, 2, 0, 3, 0);
/** Линия длины 5: (0, 0) → (3, 4). */
export const LINE = line(0, 0, 3, 4);
/** Замкнутый квадрат 2×2 (по часовой стрелке на экране). */
export const SQUARE = [
  line(0, 0, 2, 0),
  line(2, 0, 2, 2),
  line(2, 2, 0, 2),
  line(0, 2, 0, 0),
];

/** Сверка точки с эталоном; digits — знаков после запятой (как toBeCloseTo). */
export function expectPoint(a: ScenePoint, b: ScenePoint, digits = 9): void {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
}
