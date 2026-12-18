import type {
  SceneGrid,
  ScenePathArcSegment,
  ScenePathContour,
  ScenePathCubicSegment,
  ScenePathLineSegment,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
} from '../model';
import { sameCurvePoint } from '../validation/path';
import {
  arcAngleAtPoint,
  arcParamOfAngle,
  arcPointAtAngle,
  arcSweep,
  segmentPointAt,
  splitSegmentAt,
  svgArcCenter,
  type CurveArc,
  type CurveCubic,
} from './curve';
import type { VertexAddOptions } from './vertex-edit';
import { anchorPoint, validatePath, withContourSegments } from './vertex-path';

/**
 * ─── LANDMARK: VERTEX EDIT PATH ADD ───────────────────────────────────────
 * Добавление якоря v7-`path` по точке указателя: ближайший сегмент,
 * проекция на `L`, ближайший параметр кубики и де Кастело для `C`, угол на
 * эллипсе для `A`; на неявном замыкании замкнутого контура новый `L`
 * дописывается в конец цепочки. Вынесено из `vertex-path.ts`, чтобы файлы
 * оставались в бюджете строк, а правка/удаление не тонули в численной
 * геометрии. Результат всегда проходит строгий разбор `path` (как PATCH).
 */

/** Совпадение концов: тот же порог, что у строгой валидации (`1e-6`). */
const POINT_EPS = 1e-6;
/** Параметр ближе к концу сегмента — добавление якоря не имеет смысла. */
const PARAM_EPS = 1e-6;
const CUBIC_SAMPLE_STEPS = 24;
const COORD_ROUNDING = 1_000_000;
const CUBIC_REFINE_STEPS = 48;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Точка разбиения округляется до 1e-6, как координаты матрицы/жестов. */
function roundCoord(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * COORD_ROUNDING) / COORD_ROUNDING;
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface SegmentProjection {
  t: number;
  point: ScenePoint;
  distance: number;
}

function projectOnLine(
  from: ScenePoint,
  to: ScenePoint,
  point: ScenePoint,
): SegmentProjection {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared > 0
      ? clamp(
          ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared,
          0,
          1,
        )
      : 0;
  const projected = { x: from.x + dx * t, y: from.y + dy * t };
  return {
    t,
    point: projected,
    distance: Math.hypot(point.x - projected.x, point.y - projected.y),
  };
}

function cubicAt(cubic: CurveCubic, t: number): ScenePoint {
  return segmentPointAt(cubic, t);
}

function cubicDistanceSquared(
  cubic: CurveCubic,
  t: number,
  point: ScenePoint,
): number {
  const at = cubicAt(cubic, t);
  return (at.x - point.x) ** 2 + (at.y - point.y) ** 2;
}

/**
 * Ближайший параметр кубики: грубая сетка по параметру, затем уточнение
 * золотым сечением в окрестности лучшего шага. Детерминированно и без
 * аналитических корней: для де Кастело нужна только точка разбиения.
 */
function closestCubicParam(cubic: CurveCubic, point: ScenePoint): number {
  let bestT = 0;
  let bestDistance = cubicDistanceSquared(cubic, 0, point);
  for (let step = 1; step <= CUBIC_SAMPLE_STEPS; step += 1) {
    const t = step / CUBIC_SAMPLE_STEPS;
    const distance = cubicDistanceSquared(cubic, t, point);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestT = t;
    }
  }
  let low = Math.max(0, bestT - 1 / CUBIC_SAMPLE_STEPS);
  let high = Math.min(1, bestT + 1 / CUBIC_SAMPLE_STEPS);
  for (let step = 0; step < CUBIC_REFINE_STEPS; step += 1) {
    const first = low + (high - low) / 3;
    const second = high - (high - low) / 3;
    if (
      cubicDistanceSquared(cubic, first, point) <=
      cubicDistanceSquared(cubic, second, point)
    ) {
      high = second;
    } else {
      low = first;
    }
  }
  return (low + high) / 2;
}

function cubicOf(from: ScenePoint, segment: ScenePathCubicSegment): CurveCubic {
  return {
    kind: 'C',
    p0: { x: from.x, y: from.y },
    c1: { x: segment.c1x, y: segment.c1y },
    c2: { x: segment.c2x, y: segment.c2y },
    p3: { x: segment.x, y: segment.y },
  };
}

function arcOf(
  from: ScenePoint,
  segment: ScenePathArcSegment,
): CurveArc | null {
  return svgArcCenter(
    from,
    segment.rx,
    segment.ry,
    segment.rotation,
    segment.largeArc,
    segment.sweep,
    { x: segment.x, y: segment.y },
  );
}

/** Ближайшая точка сегмента к указателю; для `A` — по углу на эллипсе. */
function projectOnSegment(
  segment: ScenePathSegment,
  from: ScenePoint,
  point: ScenePoint,
): SegmentProjection {
  const end = { x: segment.x, y: segment.y };
  if (segment.type === 'L') return projectOnLine(from, end, point);
  if (segment.type === 'C') {
    const cubic = cubicOf(from, segment);
    const t = closestCubicParam(cubic, point);
    const projected = cubicAt(cubic, t);
    return {
      t,
      point: projected,
      distance: Math.hypot(point.x - projected.x, point.y - projected.y),
    };
  }
  const arc = arcOf(from, segment);
  if (!arc) return projectOnLine(from, end, point);
  const angle = arcAngleAtPoint(arc, point);
  const t = arcParamOfAngle(arc, angle);
  if (t !== null) {
    const projected = arcPointAtAngle(arc, arc.start + arcSweep(arc) * t);
    return {
      t,
      point: projected,
      distance: Math.hypot(point.x - projected.x, point.y - projected.y),
    };
  }
  // Угол вне дуги: ближайший конец; разбиение в конце отклоняется.
  const startPoint = arcPointAtAngle(arc, arc.start);
  const endPoint = arcPointAtAngle(arc, arc.end);
  const startDistance = Math.hypot(
    point.x - startPoint.x,
    point.y - startPoint.y,
  );
  const endDistance = Math.hypot(point.x - endPoint.x, point.y - endPoint.y);
  return startDistance <= endDistance
    ? { t: 0, point: startPoint, distance: startDistance }
    : { t: 1, point: endPoint, distance: endDistance };
}

interface AddCandidate {
  contour: number;
  segment: number;
  implicit: boolean;
  projection: SegmentProjection;
}

function selectionCandidate(
  contour: ScenePathContour,
  contourIndex: number,
  localPoint: ScenePoint,
): AddCandidate | null {
  let best: AddCandidate | null = null;
  const consider = (
    segmentIndex: number,
    implicit: boolean,
    projection: SegmentProjection,
  ): void => {
    if (!best || projection.distance < best.projection.distance - POINT_EPS) {
      best = {
        contour: contourIndex,
        segment: segmentIndex,
        implicit,
        projection,
      };
    }
  };
  let from: ScenePoint = { x: contour.start.x, y: contour.start.y };
  for (
    let segmentIndex = 0;
    segmentIndex < contour.segments.length;
    segmentIndex += 1
  ) {
    const segment = contour.segments[segmentIndex];
    consider(segmentIndex, false, projectOnSegment(segment, from, localPoint));
    from = { x: segment.x, y: segment.y };
  }
  if (contour.closed && contour.segments.length > 0) {
    const lastEnd = from;
    if (!sameCurvePoint(lastEnd, contour.start)) {
      consider(
        contour.segments.length,
        true,
        projectOnLine(lastEnd, contour.start, localPoint),
      );
    }
  }
  return best;
}

function splitPathSegment(
  segment: ScenePathSegment,
  from: ScenePoint,
  t: number,
): [ScenePathSegment, ScenePathSegment] | null {
  const end = { x: segment.x, y: segment.y };
  if (segment.type === 'L') {
    const cut = {
      x: roundCoord(from.x + (end.x - from.x) * t),
      y: roundCoord(from.y + (end.y - from.y) * t),
    };
    if (sameCurvePoint(from, cut) || sameCurvePoint(cut, end)) return null;
    return [
      { type: 'L', x: cut.x, y: cut.y },
      { type: 'L', x: end.x, y: end.y },
    ];
  }
  if (segment.type === 'C') {
    const cubic = cubicOf(from, segment);
    const [left, right] = splitSegmentAt(cubic, t) as [CurveCubic, CurveCubic];
    const mid = { x: roundCoord(left.p3.x), y: roundCoord(left.p3.y) };
    if (sameCurvePoint(from, mid) || sameCurvePoint(mid, end)) return null;
    return [
      {
        type: 'C',
        c1x: left.c1.x,
        c1y: left.c1.y,
        c2x: left.c2.x,
        c2y: left.c2.y,
        x: mid.x,
        y: mid.y,
      },
      {
        type: 'C',
        c1x: right.c1.x,
        c1y: right.c1.y,
        c2x: right.c2.x,
        c2y: right.c2.y,
        x: end.x,
        y: end.y,
      },
    ];
  }
  const arc = arcOf(from, segment);
  if (!arc) return null;
  const [leftArc, rightArc] = splitSegmentAt(arc, t) as [CurveArc, CurveArc];
  const split = segmentEnd(leftArc);
  const mid = { x: roundCoord(split.x), y: roundCoord(split.y) };
  if (sameCurvePoint(from, mid) || sameCurvePoint(mid, end)) return null;
  // Радиусы берём эффективные из ядра: если исходный A был ужат F.6.6,
  // куски обязаны лежать на том же эллипсе, а не пересчитываться заново.
  const piece = (
    part: CurveArc,
    x: number,
    y: number,
  ): ScenePathArcSegment => ({
    type: 'A',
    rx: arc.rx,
    ry: arc.ry,
    rotation: segment.rotation,
    largeArc: Math.abs(arcSweep(part)) > Math.PI + 1e-12,
    sweep: segment.sweep,
    x,
    y,
  });
  return [piece(leftArc, mid.x, mid.y), piece(rightArc, end.x, end.y)];
}

function segmentEnd(arc: CurveArc): ScenePoint {
  return arcPointAtAngle(arc, arc.end);
}

/**
 * Добавление якоря `path` по локальной точке указателя: на `L` — разбиение
 * отрезка в проекции, на `C` — де Кастело в ближайшем параметре, на `A` — по
 * углу точки на эллипсе. На неявном замыкании замкнутого контура новый `L`
 * дописывается в конец цепочки. `null` — точка далеко (`maxDistance`), у
 * самого конца или результат невалиден.
 */
export function addPathAnchor(
  primitive: ScenePathPrimitive,
  localPoint: ScenePoint,
  grid: SceneGrid,
  options: VertexAddOptions = {},
): ScenePathPrimitive | null {
  if (!Number.isFinite(localPoint.x) || !Number.isFinite(localPoint.y)) {
    return null;
  }
  let best: AddCandidate | null = null;
  for (
    let contourIndex = 0;
    contourIndex < primitive.contours.length;
    contourIndex += 1
  ) {
    const contour = primitive.contours[contourIndex];
    const candidate = selectionCandidate(contour, contourIndex, localPoint);
    if (
      candidate &&
      (!best || candidate.projection.distance < best.projection.distance)
    ) {
      best = candidate;
    }
  }
  if (!best) return null;
  if (
    options.maxDistance !== undefined &&
    best.projection.distance > options.maxDistance
  ) {
    return null;
  }
  const chosen: AddCandidate = best;
  const contour = primitive.contours[chosen.contour];
  const t = chosen.projection.t;
  if (t <= PARAM_EPS || t >= 1 - PARAM_EPS) return null;
  if (chosen.implicit) {
    const from = contour.segments[contour.segments.length - 1];
    const lastEnd = { x: from.x, y: from.y };
    const cut = {
      x: chosen.projection.point.x,
      y: chosen.projection.point.y,
    };
    if (sameCurvePoint(cut, lastEnd) || sameCurvePoint(cut, contour.start)) {
      return null;
    }
    const appended: ScenePathLineSegment = {
      type: 'L',
      x: cut.x,
      y: cut.y,
    };
    const candidate = withContourSegments(primitive, chosen.contour, [
      ...contour.segments,
      appended,
    ]);
    return validatePath(candidate, grid);
  }
  const segment = contour.segments[chosen.segment];
  const from = anchorPoint(contour, chosen.segment);
  const pieces = splitPathSegment(segment, from, t);
  if (!pieces) return null;
  const segments = [
    ...contour.segments.slice(0, chosen.segment),
    ...pieces,
    ...contour.segments.slice(chosen.segment + 1),
  ];
  return validatePath(
    withContourSegments(primitive, chosen.contour, segments),
    grid,
  );
}

/**
 * Минимумы якорей после удаления: открытый контур — ≥ 1 сегмента (2 якоря);
 * замкнутый — ≥ 2 сегментов и ≥ 2 якорей; замкнутый только из `L` — ≥ 3
 * якорей (иначе остаётся вырожденный «дигон» из двух вершин).
 */
