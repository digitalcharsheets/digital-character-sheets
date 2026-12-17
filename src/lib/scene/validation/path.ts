import { SCENE_LIMITS } from '../limits';
import type { SceneGrid, ScenePoint } from '../model';
import type { CurveArc } from '../ops/curve';
import { invalid, isRecord } from './fields';

/**
 * ─── LANDMARK: CURVE GEOMETRY VALIDATION ──────────────────────────────────
 * Арифметика точной геометрии v7 (`arc` и `path`): концы и `start` — в
 * пределах сетки без шага 0.5, контрольные точки `C` — с запасом на
 * Catmull-Rom, полный эллипс `arc`/`A` — в сетке. Вынесено из `curves.ts`,
 * чтобы разбор дуги и контуров пользовался одними порогами, а
 * `validation/index.ts` оставался диспетчером.
 */

/**
 * Совпадение концов: тот же порог 1e-6, что у бюджета точек (`limits.ts`),
 * чтобы «последний конец равен старту» в подсчёте и запрет нулевого L/A не
 * расходились на граничных значениях. Точность double на сетке до 24 клеток
 * — ~1e-15, реальный шаг — 0.5 клетки.
 */
const CURVE_ENDPOINT_EPS = 1e-6;

/**
 * Допуск габарита полного эллипса A-сегмента: центр и полуоси считаются
 * через hypot/cos/sin, поэтому эллипс, точно вписанный в сетку, может
 * «выйти» за неё на 1e-15. 1e-9 не пропускает реальный выход за сетку.
 */
const FULL_ELLIPSE_EPS = 1e-9;

/** Конечное число; нечисловые, NaN и Infinity отклоняются с именем поля. */
export function finiteCurveNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    invalid(`${label} must be a finite number`);
  }
  return value;
}

/**
 * Конец сегмента (L/C/A `x`, `y`) или точка `start` контура: конечность и
 * границы сетки включительно. Шаг 0.5 не требуется — геометрия v7 точная.
 */
export function curveEndpointCoords(
  x: unknown,
  y: unknown,
  grid: SceneGrid,
  label: string,
): ScenePoint {
  const px = finiteCurveNumber(x, `${label}.x`);
  if (px < 0 || px > grid.cols) {
    invalid(`${label}.x must be inside 0…${grid.cols}`);
  }
  const py = finiteCurveNumber(y, `${label}.y`);
  if (py < 0 || py > grid.rows) {
    invalid(`${label}.y must be inside 0…${grid.rows}`);
  }
  return { x: px, y: py };
}

/** Точка `start` контура: объект `{x, y}` с концами в пределах сетки. */
export function curvePointInGrid(
  value: unknown,
  grid: SceneGrid,
  label: string,
): ScenePoint {
  if (!isRecord(value)) invalid(`${label} must be an object`);
  return curveEndpointCoords(value.x, value.y, grid, label);
}

/** Запас контрольных точек C: `2 × max(cols, rows)` по каждой оси. */
export function curveControlMargin(grid: SceneGrid): number {
  return 2 * Math.max(grid.cols, grid.rows);
}

/**
 * Контрольная точка `C`: может выходить за сетку, но не дальше запаса
 * `2 × max(cols, rows)` — его даёт Catmull-Rom на границе, и он же нужен
 * миграции v6-пути без потери формы.
 */
export function curveControlCoord(
  value: unknown,
  max: number,
  margin: number,
  label: string,
): number {
  const number = finiteCurveNumber(value, label);
  if (number < -margin || number > max + margin) {
    invalid(`${label} must be inside ${-margin}…${max + margin}`);
  }
  return number;
}

/** Толщина обводки v7 `arc`/`path`: 0.1…2; не задана — не храним. */
export function curveStrokeWidth(
  value: unknown,
  label: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < SCENE_LIMITS.strokeWidthMin ||
    value > SCENE_LIMITS.strokeWidthMax
  ) {
    invalid(
      `${label}.width must be ${SCENE_LIMITS.strokeWidthMin}…${SCENE_LIMITS.strokeWidthMax}`,
    );
  }
  return value;
}

/** Совпадают ли концы в пределах `CURVE_ENDPOINT_EPS`. */
export function sameCurvePoint(a: ScenePoint, b: ScenePoint): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= CURVE_ENDPOINT_EPS;
}

/**
 * Полный эллипс `arc` в сетке. В отличие от A-сегмента здесь нет поворота и
 * тригонометрии, поэтому границы проверяются точно, без допуска: полный
 * круг/эллипс должен лежать в сетке целиком.
 */
export function fullArcEllipseInGrid(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  grid: SceneGrid,
): boolean {
  return (
    cx - rx >= 0 && cx + rx <= grid.cols && cy - ry >= 0 && cy + ry <= grid.rows
  );
}

/**
 * Полный эллипс A-сегмента (после F.6.6-масштабирования радиусов) в сетке:
 * габарит повёрнутого эллипса — `halfW = hypot(rx·cosφ, ry·sinφ)`,
 * `halfH = hypot(rx·sinφ, ry·cosφ)`; допуск — только на ошибку вычислений.
 */
export function arcFullEllipseInGrid(arc: CurveArc, grid: SceneGrid): boolean {
  const cos = Math.cos(arc.rotation);
  const sin = Math.sin(arc.rotation);
  const halfW = Math.hypot(arc.rx * cos, arc.ry * sin);
  const halfH = Math.hypot(arc.rx * sin, arc.ry * cos);
  return (
    arc.cx - halfW >= -FULL_ELLIPSE_EPS &&
    arc.cx + halfW <= grid.cols + FULL_ELLIPSE_EPS &&
    arc.cy - halfH >= -FULL_ELLIPSE_EPS &&
    arc.cy + halfH <= grid.rows + FULL_ELLIPSE_EPS
  );
}
