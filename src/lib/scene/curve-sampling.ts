import type { ScenePoint } from './model';
import { flattenSegment, type CurveSegment } from './ops/curve';
import { SCENE_CELL_PX } from './palette';

/**
 * ─── LANDMARK: CURVE SAMPLING ─────────────────────────────────────────────
 * Чистая математика адаптивного сэмплирования: сколько сегментов нужно
 * эллипсу, дуге и кубике, чтобы стрелка хорды (sagitta) не превысила допуск
 * силуэта в экранных пикселях viewBox. Модуль ничего не знает о сцене и не
 * меняет данные: `arc`/`path`/`matrix` остаются точными, LOD — только
 * локальные сэмплы рендера/хит-теста/таргетинга.
 *
 * Детерминизм: результат зависит только от геометрии и фиксированного
 * допуска; ни DPR, ни время, ни случайность не участвуют, поэтому
 * снапшоты и повторные рендеры совпадают.
 *
 * Экранный масштаб: одна клетка мира — `SCENE_CELL_PX` пикселей viewBox.
 * Изометрия диорамы растягивает мир максимум в `DIORAMA_ISO_MAX_SCALE` раз
 * (старшее сингулярное число линейной части `isoProject`), поэтому для
 * диорамы радиус в клетках переводится в пиксели с этим коэффициентом —
 * иначе стрелка на «длинной» оси кадра вылезала бы за допуск.
 */

/** Допуск стрелки силуэта в пикселях viewBox (решение владельца: 0.3–0.4 px). */
export const SILHOUETTE_TOLERANCE_PX = 0.35;

/**
 * Старшее сингулярное число линейной части изометрии диорамы:
 * `isoProject(dx, dy) = ((dx−dy)·cos30·CELL, (dx+dy)·0.5·CELL)`;
 * собственные значения `AᵀA` равны 1.5 и 0.5 → σ₁ = √1.5.
 */
export const DIORAMA_ISO_MAX_SCALE = Math.sqrt(1.5);

/** Потолки и полы шагов по видам кривых (адаптивные пределы на примитив). */
export interface SampleCap {
  readonly min: number;
  readonly max: number;
}

/**
 * Эллипс пола/декора: максимум 128 шагов — хватает на весь допустимый
 * радиус сетки 24×24 (r ≤ 12 клеток) при допуске 0.35 px; минимум 8, чтобы
 * крошечный эллипс не превращался в треугольник.
 */
export const ELLIPSE_SAMPLE_CAP: SampleCap = { min: 8, max: 128 };
/**
 * Эллипс-стена: каждый шаг — призма ребра и куб вершины, поэтому потолок
 * ниже (96 шагов: на сетке 24×24 его достаточно для r ≤ 12 клеток при
 * допуске 0.35 px), а пол тот же — силуэт не должен ломаться.
 */
export const WALL_ELLIPSE_SAMPLE_CAP: SampleCap = { min: 8, max: 96 };
/** Дуга: минимум 2 шага (концы + середина), потолок — как у прежнего 512. */
export const ARC_SAMPLE_CAP: SampleCap = { min: 2, max: 512 };
/** Кубика: минимум 1 шаг, потолок — на случай патологической кривизны. */
export const CUBIC_SAMPLE_CAP: SampleCap = { min: 1, max: 256 };

function clampSteps(value: number, cap: SampleCap): number {
  if (!Number.isFinite(value)) return cap.min;
  return Math.min(cap.max, Math.max(cap.min, value));
}

/** Сколько клеток мира соответствует экранному допуску при масштабе `scale`. */
export function toleranceCellsForScreen(
  tolerancePx: number = SILHOUETTE_TOLERANCE_PX,
  projectionScale = 1,
): number {
  const safeTolerance = Number.isFinite(tolerancePx)
    ? Math.max(0, tolerancePx)
    : SILHOUETTE_TOLERANCE_PX;
  const safeScale =
    Number.isFinite(projectionScale) && projectionScale > 0
      ? projectionScale
      : 1;
  return safeTolerance / (SCENE_CELL_PX * safeScale);
}

/** Обратный перевод: допуск в клетках → экранные пиксели. */
export function tolerancePxForCells(
  toleranceCells: number,
  projectionScale = 1,
): number {
  const safeCells = Number.isFinite(toleranceCells)
    ? Math.max(0, toleranceCells)
    : 0;
  const safeScale =
    Number.isFinite(projectionScale) && projectionScale > 0
      ? projectionScale
      : 1;
  return safeCells * SCENE_CELL_PX * safeScale;
}

/** Стрелка хорды для окружности радиуса `radiusPx` при `steps` сегментах. */
export function circleSagittaPx(radiusPx: number, steps: number): number {
  if (!(radiusPx > 0) || !Number.isFinite(radiusPx)) return 0;
  const safeSteps = Math.max(1, Math.floor(steps));
  return radiusPx * (1 - Math.cos(Math.PI / safeSteps));
}

/**
 * Число шагов полного оборота радиуса `radiusPx` при допуске `tolerancePx`:
 * `R·(1 − cos(π/steps)) ≤ tol` → `steps ≥ π / acos(1 − tol/R)`.
 * Для очень маленького радиуса (R ≤ tol) возвращает `min` — один-два шага
 * геометрически бессмысленны.
 */
export function circleStepsForSagitta(
  radiusPx: number,
  tolerancePx: number = SILHOUETTE_TOLERANCE_PX,
  cap: SampleCap = ELLIPSE_SAMPLE_CAP,
): number {
  if (!(radiusPx > 0) || !Number.isFinite(radiusPx)) return cap.min;
  if (!(tolerancePx > 0) || !Number.isFinite(tolerancePx)) return cap.max;
  if (radiusPx <= tolerancePx) return cap.min;
  const halfAngle = Math.acos(1 - tolerancePx / radiusPx);
  if (!(halfAngle > 0)) return cap.max;
  return clampSteps(Math.ceil(Math.PI / halfAngle), cap);
}

/**
 * Шаги эллипса. Для эллипса с полуосями `rx, ry` худшая кривизна — на конце
 * большой оси, а максимальный экранный радиус равен `max(rx, ry)` с учётом
 * масштаба проекции; оценка по нему консервативна (стрелка не больше, чем у
 * окружности того же радиуса).
 *
 * Шаги округляются вверх до кратности 4: тогда в выборку попадают 0°, 90°,
 * 180° и 270°, контур симметричен, а экстремумы AABB лежат точно на
 * аналитических (кадр и стыки кубов не «дышат» от округления). Это стоит не
 * больше трёх лишних шагов.
 */
export function ellipseStepsForRadius(
  rx: number,
  ry: number,
  options: {
    tolerancePx?: number;
    projectionScale?: number;
    cap?: SampleCap;
  } = {},
): number {
  const cap = options.cap ?? ELLIPSE_SAMPLE_CAP;
  const tolerancePx = options.tolerancePx ?? SILHOUETTE_TOLERANCE_PX;
  const projectionScale = options.projectionScale ?? 1;
  const rMax = Math.max(Math.abs(rx), Math.abs(ry));
  const radiusPx = rMax * SCENE_CELL_PX * projectionScale;
  const raw = circleStepsForSagitta(radiusPx, tolerancePx, cap);
  const aligned = Math.ceil(raw / 4) * 4;
  return Math.min(cap.max, Math.max(cap.min, aligned));
}

/** Шаги дуги: та же оценка радиуса, но на угол `sweep` (радианы). */
export function arcStepsForSweep(
  rx: number,
  ry: number,
  sweepRadians: number,
  options: {
    tolerancePx?: number;
    projectionScale?: number;
    cap?: SampleCap;
  } = {},
): number {
  const cap = options.cap ?? ARC_SAMPLE_CAP;
  const tolerancePx = options.tolerancePx ?? SILHOUETTE_TOLERANCE_PX;
  const projectionScale = options.projectionScale ?? 1;
  const sweep = Math.abs(sweepRadians);
  if (!(sweep > 0) || !Number.isFinite(sweep)) return cap.min;
  const rMax = Math.max(Math.abs(rx), Math.abs(ry));
  const radiusPx = rMax * SCENE_CELL_PX * projectionScale;
  if (!(radiusPx > 0) || !Number.isFinite(radiusPx)) return cap.min;
  if (radiusPx <= tolerancePx) {
    return clampSteps(Math.ceil(sweep / (Math.PI / 2)), cap);
  }
  const halfAngle = Math.acos(1 - tolerancePx / radiusPx);
  if (!(halfAngle > 0)) return cap.max;
  return clampSteps(Math.ceil(sweep / (2 * halfAngle)), cap);
}

/**
 * Фактическая стрелка дуги при данном числе шагов (для тестов и отчёта):
 * `R·(1 − cos(sweep / (2·steps)))`, в экранных пикселях.
 */
export function arcSagittaPx(
  rx: number,
  ry: number,
  sweepRadians: number,
  steps: number,
  projectionScale = 1,
): number {
  const rMax = Math.max(Math.abs(rx), Math.abs(ry));
  const radiusPx = rMax * SCENE_CELL_PX * projectionScale;
  const safeSteps = Math.max(1, Math.floor(steps));
  return radiusPx * (1 - Math.cos(Math.abs(sweepRadians) / (2 * safeSteps)));
}

/**
 * Сколько звеньев даст адаптивное уплотнение сегмента при допуске в клетках.
 * `L` — всегда одно звено; `A`/`C` — по фактическому уплотнению ядра
 * (`flattenSegment`), чтобы число шагов совпадало с тем, что реально рисует
 * рендер, а не с отдельной оценкой. Используется для потолков/замеров.
 */
export function segmentSampleCount(
  segment: CurveSegment,
  toleranceCells: number,
): number {
  const points = flattenSegment(segment, toleranceCells);
  const count = Math.max(1, points.length - 1);
  if (segment.kind === 'C') {
    return clampSteps(count, CUBIC_SAMPLE_CAP);
  }
  return Math.max(1, count);
}

/** Точки сегмента при адаптивном уплотнении (обёртка над ядром для тестов). */
export function segmentSamples(
  segment: CurveSegment,
  toleranceCells: number,
): ScenePoint[] {
  return flattenSegment(segment, toleranceCells);
}
