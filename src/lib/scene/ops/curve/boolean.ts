import type { ScenePoint } from '../../model';
import {
  classifyBoundary,
  splitContours,
  splitOperandPair,
  splitPiecesByLine,
  type BoundaryPiece,
} from './boundary';
import { assembleLoops, nestLoops } from './loops';
import { curveComponentsArea, pointInRegion } from './region';
import {
  type CurveComponent,
  type CurveContour,
  type CurveLine,
  type CurveRegion,
  type CurveSegment,
} from './segments';
import { CURVE_EPS, CurveGeometryError, type CurveFailure } from './tolerances';
import { assertFiniteLine, assertFiniteRegion, toFailure } from './validate';

/**
 * ─── LANDMARK: CURVE BOOLEAN ───────────────────────────────────────────────
 * Точные булевы операции и разрез прямой над L/A/C. Конвейер один:
 * разбить границы операндов в узлах → классифицировать куски пробой по обе
 * стороны (предикат «внутри результата») → собрать петли → вложить дырки →
 * посчитать площадь. Строгие дуги и кубики остаются собой: никакого
 * уплотнения и полигональной подмены, прямые участки — только `L`.
 *
 * Наружу не летят ни ожидаемые CurveGeometryError, ни случайные исключения:
 * вызывающий (нож/CSG) должен получить `{ ok: false }` и отменить действие
 * целиком. Частичных результатов нет: компоненты возвращаются только после
 * успешной сборки и вложения всех петель.
 */

export type BooleanOp = 'union' | 'intersect' | 'difference' | 'xor';

export interface CurveBooleanSuccess {
  ok: true;
  components: CurveComponent[];
  area: number;
}

export type CurveBooleanResult = CurveBooleanSuccess | CurveFailure;

export interface CurveSplitSuccess {
  ok: true;
  /** Сторона, где cross(b−a, p−a) < 0. */
  negative: CurveComponent[];
  /** Сторона, где cross(b−a, p−a) > 0. */
  positive: CurveComponent[];
}

export type CurveSplitResult = CurveSplitSuccess | CurveFailure;

// ─── Общая сборка результата ────────────────────────────────────────────────

/**
 * Петли → компоненты (внешняя + непосредственные дырки). Пустая граница —
 * законный пустой результат (например, пересечение касающихся окружностей).
 */
function componentsFromBoundary(
  boundary: CurveSegment[],
): { ok: true; components: CurveComponent[] } | CurveFailure {
  if (boundary.length === 0) return { ok: true, components: [] };
  const assembled = assembleLoops(boundary);
  if (!assembled.ok) return assembled;
  if (assembled.loops.length === 0) return { ok: true, components: [] };
  const nested = nestLoops(assembled.loops);
  if (!nested.ok) return nested;
  return { ok: true, components: nested.components };
}

/**
 * Площадь компонент с проверкой на конечность: отрицательная или NaN-площадь
 * означают, что вложенность/ориентация развалились, и результат отдавать
 * нельзя (иначе нож запишет битую фигуру).
 */
function areaOfComponents(components: CurveComponent[]): number {
  const area = curveComponentsArea(components);
  if (!Number.isFinite(area)) {
    throw new CurveGeometryError('numeric', 'нечисловая площадь результата');
  }
  if (area < 0) {
    if (area >= -CURVE_EPS.area) return 0;
    throw new CurveGeometryError('numeric', 'отрицательная площадь результата');
  }
  return area;
}

// ─── Булевы операции ────────────────────────────────────────────────────────

function booleanPredicate(
  op: BooleanOp,
  a: CurveRegion,
  b: CurveRegion,
): (point: ScenePoint) => boolean {
  switch (op) {
    case 'union':
      return (point) => pointInRegion(point, a) || pointInRegion(point, b);
    case 'intersect':
      return (point) => pointInRegion(point, a) && pointInRegion(point, b);
    case 'difference':
      return (point) => pointInRegion(point, a) && !pointInRegion(point, b);
    case 'xor':
      return (point) => pointInRegion(point, a) !== pointInRegion(point, b);
    default: {
      // Тип op исчерпан; ветка нужна только для мусора из нетипизированного
      // вызова (например, из сохранённого действия) — это не наша операция.
      const unknownOp: never = op;
      throw new CurveGeometryError(
        'unsupported',
        `неизвестная операция: ${String(unknownOp)}`,
      );
    }
  }
}

function runBoolean(
  op: BooleanOp,
  a: CurveRegion,
  b: CurveRegion,
): CurveBooleanResult {
  assertFiniteRegion(a);
  assertFiniteRegion(b);
  const split = splitOperandPair(a.contours, b.contours);
  const pieces: BoundaryPiece[] = [
    ...split.a.map((segment) => ({ segment, operand: 0 as const })),
    ...split.b.map((segment) => ({ segment, operand: 1 as const })),
  ];
  if (pieces.length === 0) return { ok: true, components: [], area: 0 };
  const classified = classifyBoundary(pieces, booleanPredicate(op, a, b));
  if (!classified.ok) return classified;
  const built = componentsFromBoundary(classified.boundary);
  if (!built.ok) return built;
  return {
    ok: true,
    components: built.components,
    area: areaOfComponents(built.components),
  };
}

/** Булева операция над регионами L/A/C; не бросает исключений наружу. */
export function booleanCurved(
  op: BooleanOp,
  a: CurveRegion,
  b: CurveRegion,
): CurveBooleanResult {
  try {
    return runBoolean(op, a, b);
  } catch (error) {
    return toFailure(error);
  }
}

// ─── Разрез прямой ──────────────────────────────────────────────────────────

/**
 * Кандидаты-отрезки прямой между соседними событиями вдоль неё. Прямая
 * бесконечна, поэтому отрезки строятся и за пределами a–b; между двумя
 * соседними событиями граница региона прямую не пересекает, и участок
 * целиком внутри или целиком снаружи (либо лежит на общем ребре).
 */
function lineCandidates(
  lineA: ScenePoint,
  lineB: ScenePoint,
  lineParams: number[],
): CurveSegment[] {
  const dirX = lineB.x - lineA.x;
  const dirY = lineB.y - lineA.y;
  const candidates: CurveSegment[] = [];
  for (let index = 0; index + 1 < lineParams.length; index += 1) {
    const from = lineParams[index];
    const to = lineParams[index + 1];
    const a = { x: lineA.x + dirX * from, y: lineA.y + dirY * from };
    const b = { x: lineA.x + dirX * to, y: lineA.y + dirY * to };
    if (
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.y) ||
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y)
    ) {
      throw new CurveGeometryError(
        'numeric',
        'нечисловой конец кандидата-отрезка прямой',
      );
    }
    if (Math.hypot(b.x - a.x, b.y - a.y) <= CURVE_EPS.length) continue;
    candidates.push({ kind: 'L', a, b });
  }
  return candidates;
}

function runSplitRegionByLine(
  region: CurveRegion,
  line: CurveLine,
): CurveSplitResult {
  assertFiniteRegion(region);
  assertFiniteLine(line);
  const dirX = line.b.x - line.a.x;
  const dirY = line.b.y - line.a.y;
  if (!(Math.hypot(dirX, dirY) > CURVE_EPS.length)) {
    return {
      ok: false,
      reason: 'numeric',
      message: 'вырожденная прямая разреза',
    };
  }
  const cut = splitContours(region.contours);
  if (cut.length === 0) return { ok: true, negative: [], positive: [] };
  const { pieces: refined, lineParams } = splitPiecesByLine(
    cut,
    line.a,
    line.b,
  );
  const candidates = lineCandidates(line.a, line.b, lineParams);
  // Кандидаты идут с operand=2: при совпадении с ребром региона (прямая
  // вдоль ребра/хорды) дедупликация оставляет кусок границы, а не отрезок
  // прямой. Порядок operand→индекс делает это детерминированным.
  const allPieces: BoundaryPiece[] = [
    ...refined.map((segment) => ({ segment, operand: 0 as const })),
    ...candidates.map((segment) => ({ segment, operand: 2 as const })),
  ];
  const sideOf = (point: ScenePoint): number =>
    dirX * (point.y - line.a.y) - dirY * (point.x - line.a.x);
  const negativePredicate = (point: ScenePoint): boolean =>
    sideOf(point) < 0 && pointInRegion(point, region);
  const positivePredicate = (point: ScenePoint): boolean =>
    sideOf(point) > 0 && pointInRegion(point, region);
  // Обе стороны классифицируются и собираются до возврата: при сбое любой из
  // них результат — только failure, без половины разреза.
  const negativeClassified = classifyBoundary(allPieces, negativePredicate);
  if (!negativeClassified.ok) return negativeClassified;
  const positiveClassified = classifyBoundary(allPieces, positivePredicate);
  if (!positiveClassified.ok) return positiveClassified;
  const negativeBuilt = componentsFromBoundary(negativeClassified.boundary);
  if (!negativeBuilt.ok) return negativeBuilt;
  const positiveBuilt = componentsFromBoundary(positiveClassified.boundary);
  if (!positiveBuilt.ok) return positiveBuilt;
  return {
    ok: true,
    negative: negativeBuilt.components,
    positive: positiveBuilt.components,
  };
}

/**
 * Режет регион бесконечной прямой: negative — сторона, где
 * cross(b−a, p−a) < 0, positive — где > 0. Прямая вне фигуры, касательная
 * или вдоль ребра даёт пустую сторону и фигуру целиком в другой; вырожденная
 * прямая (a≈b) — CurveFailure. Исключения наружу не выпускаются.
 */
export function splitRegionByLine(
  region: CurveRegion,
  line: CurveLine,
): CurveSplitResult {
  try {
    return runSplitRegionByLine(region, line);
  } catch (error) {
    return toFailure(error);
  }
}

// ─── Компоненты → регион ────────────────────────────────────────────────────

/** Компоненты (внешняя петля + дырки) → регион из замкнутых контуров. */
export function componentsToCurveRegion(
  components: CurveComponent[],
): CurveRegion {
  const contours: CurveContour[] = [];
  for (const component of components) {
    contours.push({ closed: true, segments: [...component.outer.segments] });
    for (const hole of component.holes) {
      contours.push({ closed: true, segments: [...hole.segments] });
    }
  }
  return { contours };
}
