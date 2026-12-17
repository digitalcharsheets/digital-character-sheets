import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneShapePrimitive,
} from '../model';
import {
  CURVE_EPS,
  curveComponentsArea,
  intersectSegments,
  segmentLength,
  segmentParamAtLength,
  segmentPartialLength,
  segmentPointAt,
  splitRegionByLine,
  toCurveContours,
  type CurveArc,
  type CurveContour,
  type CurveSegment,
} from './curve';
import {
  contourSegmentHits,
  createContourLayout,
  dedupeAdjacent,
  polylineLength,
  simplifyWithEnds,
  splitContourByLine,
  windowContour,
  windowRemainingIntervals,
  type ContourLayout,
  type PolylineContour,
} from './knife-contours';
import {
  abortKnifeGeometry,
  curveLineSegment,
  extractChainByLength,
  KNIFE_MIN_AREA,
  KNIFE_POINT_EPS,
  splitClosedBoundaryByLine,
  splitOpenBoundaryByLine,
  styleFields,
  wallPiecesToPrimitives,
  wallWidth,
} from './knife-curves';
import {
  ellipseGeometry,
  splitEllipseByLine,
  type EllipseGeometry,
} from './knife-ellipse';
import { contourSegmentHitPositions } from './knife-fills';
import { snap } from './polygon-geometry';

/**
 * ─── LANDMARK: KNIFE WALLS ────────────────────────────────────────────────
 * Стены для ножа — это контур, а не заливка: разрез превращает стену в
 * открытые части, «Окно» вырезает участок стены длиной `windowSize`.
 *
 * Старые формы (rect/polygon/polyline) идут прежним полигональным путём с
 * привязкой к 0.5 — без изменений поведения. Кривые стены (`ellipse`, `arc`,
 * `path`) режутся на ядре L/A/C: эллипс — аналитически на точные дуги,
 * остальные — по точкам пересечения с прямой и по длине дуги, с точными
 * (off-grid) концами; одиночная дуга остаётся `arc`, всё прочее — `path`.
 *
 * Контур `path`/`arc` замкнут инвариантом ядра, поэтому незатронутый
 * замкнутый контур стены с дыркой остаётся замкнутой обводкой в виде
 * открытого `path` (последний сегмент приходит в начало).
 */

/** Лимит точек контура одного примитива: столько же, сколько у валидатора. */
const POINT_LIMIT = SCENE_LIMITS.pointsPerPrimitive;
/** Минимальная длина дуги/куска, который считается частью стены. */
const MIN_ARC_LENGTH = KNIFE_POINT_EPS;
const TWO_PI = Math.PI * 2;

type EllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

/** Примитив роли `wall` любой формы: замкнутая фигура или открытая линия. */
export function isWallPrimitive(primitive: ScenePrimitive): boolean {
  return primitive.kind !== 'label' && primitive.role === 'wall';
}

// ─── Старые формы: привязка к 0.5 ───────────────────────────────────────────

function snapToGrid(point: ScenePoint, grid: SceneGrid): ScenePoint {
  return {
    x: Math.min(grid.cols, Math.max(0, snap(point.x))),
    y: Math.min(grid.rows, Math.max(0, snap(point.y))),
  };
}

function snapPoints(
  points: readonly ScenePoint[],
  grid: SceneGrid,
): ScenePoint[] {
  return dedupeAdjacent(points.map((point) => snapToGrid(point, grid)));
}

/**
 * Собрать часть старой стены: привязать точки к сетке 0.5, убрать
 * схлопнувшиеся после привязки вершины и проредить до лимита. `closedLoop` —
 * несрезанный контур polygon-стены с дыркой: он остаётся замкнутой обводкой,
 * но без polygon-блока (первая точка повторяется в конце `polyline`).
 */
function pieceFromPoints(
  rawPoints: readonly ScenePoint[],
  grid: SceneGrid,
  closedLoop = false,
): ScenePoint[] | null {
  let points = snapPoints(rawPoints, grid);
  if (closedLoop) {
    if (points.length < 2 || polylineLength(points) <= 1e-9) return null;
    const first = points[0];
    const last = points[points.length - 1];
    if (first.x !== last.x || first.y !== last.y) {
      points = [...points, { ...first }];
    }
  }
  if (points.length < 2 || polylineLength(points) <= 1e-9) return null;
  let result = simplifyWithEnds(points, POINT_LIMIT);
  if (closedLoop) {
    // Прореживание сохраняет концы, но первая точка должна остаться и в
    // конце: иначе обводка перестанет быть замкнутой.
    const first = result[0];
    const last = result[result.length - 1];
    if (first.x !== last.x || first.y !== last.y)
      result = [...result, { ...first }];
    if (result.length > POINT_LIMIT)
      result = simplifyWithEnds(result, POINT_LIMIT);
  }
  return result;
}

function buildLegacyWallPrimitive(
  points: ScenePoint[],
  source: SceneShapePrimitive,
  label: string | undefined,
): ScenePrimitive {
  return {
    id: newScenePrimitiveId(),
    ...styleFields(source),
    ...(label === undefined ? {} : { label }),
    kind: 'polyline',
    points,
    width: wallWidth(source),
  };
}

/** Подпись — только самой длинной части; при равенстве — первой. */
function legacyWallPiecesToPrimitives(
  pieces: ScenePoint[][],
  source: SceneShapePrimitive,
): ScenePrimitive[] {
  let labelIndex = 0;
  let bestLength = -1;
  for (let index = 0; index < pieces.length; index += 1) {
    const length = polylineLength(pieces[index]);
    if (length > bestLength) {
      bestLength = length;
      labelIndex = index;
    }
  }
  return pieces.map((points, index) =>
    buildLegacyWallPrimitive(
      points,
      source,
      index === labelIndex ? source.label : undefined,
    ),
  );
}

function rectContour(
  primitive: Extract<SceneShapePrimitive, { kind: 'rect' }>,
): ScenePoint[] {
  return [
    { x: primitive.x, y: primitive.y },
    { x: primitive.x + primitive.w, y: primitive.y },
    { x: primitive.x + primitive.w, y: primitive.y + primitive.h },
    { x: primitive.x, y: primitive.y + primitive.h },
  ];
}

function polygonContours(
  primitive: Extract<SceneShapePrimitive, { kind: 'polygon' }>,
): ScenePoint[][] {
  return [primitive.points, ...(primitive.holes ?? [])].filter(
    (ring) => ring.length >= 3,
  );
}

/**
 * Контуры старой стены для резания ломаной: rect/polygon — углы, polyline —
 * вершины. Кривые и эллипс сюда не входят: у них S0-геометрия.
 */
function legacyWallContours(primitive: SceneShapePrimitive): PolylineContour[] {
  if (primitive.kind === 'rect') {
    return [{ points: rectContour(primitive), closed: true }];
  }
  if (primitive.kind === 'polygon') {
    return polygonContours(primitive).map((points) => ({
      points,
      closed: true,
    }));
  }
  if (primitive.kind === 'polyline') {
    return [{ points: primitive.points, closed: false }];
  }
  return [];
}

function sideOfLine(point: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

/** Дуги на положительной стороне прямой идут первыми (как у полигонов). */
function arcsPositiveFirst(
  arcs: ScenePoint[][],
  a: ScenePoint,
  b: ScenePoint,
): ScenePoint[][] {
  const positive: ScenePoint[][] = [];
  const negative: ScenePoint[][] = [];
  for (const arc of arcs) {
    let sum = 0;
    for (const point of arc) sum += sideOfLine(point, a, b);
    if (sum >= 0) positive.push(arc);
    else negative.push(arc);
  }
  return [...positive, ...negative];
}

/**
 * Общий проход по замкнутым контурам старой стены (rect/polygon): `cut`
 * возвращает дуги-куски и признак «контур задет». Контур без кусков, но
 * задетый (проём съел его целиком), исчезает; незадётый остаётся замкнутой
 * обводкой (дырка polygon-стены). Пустой результат — `null`.
 */
function cutClosedWallContours(
  contours: readonly ScenePoint[][],
  grid: SceneGrid,
  cut: (layout: ContourLayout) => {
    arcs: ScenePoint[][];
    touched: boolean;
  },
): ScenePoint[][] | null {
  let changed = false;
  const cutPieces: ScenePoint[][] = [];
  const uncut: ScenePoint[][] = [];
  for (const contour of contours) {
    const layout = createContourLayout({ points: contour, closed: true });
    if (!layout) continue;
    const { arcs, touched } = cut(layout);
    if (arcs.length === 0) {
      if (touched) changed = true;
      else uncut.push(contour);
      continue;
    }
    changed = true;
    for (const arc of arcs) {
      const piece = pieceFromPoints(arc, grid);
      if (piece) cutPieces.push(piece);
    }
  }
  if (!changed) return null;
  const pieces = [...cutPieces];
  // Контур, который прямая/отрезок не задел, остаётся замкнутой обводкой:
  // иначе дырка или внешний контур пропали бы.
  for (const contour of uncut) {
    const piece = pieceFromPoints(contour, grid, true);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function splitClosedWallContours(
  contours: readonly ScenePoint[][],
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePoint[][] | null {
  return cutClosedWallContours(contours, grid, (layout) => {
    const arcs = arcsPositiveFirst(splitContourByLine(layout, a, b), a, b);
    return { arcs, touched: arcs.length > 0 };
  });
}

function splitOpenWallContour(
  contour: PolylineContour,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePoint[][] | null {
  const layout = createContourLayout(contour);
  if (!layout) return null;
  const parts = splitContourByLine(layout, a, b);
  if (parts.length === 0) return null;
  const pieces: ScenePoint[][] = [];
  for (const part of parts) {
    const piece = pieceFromPoints(part, grid);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function windowClosedWallContours(
  contours: readonly ScenePoint[][],
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePoint[][] | null {
  return cutClosedWallContours(contours, grid, (layout) => {
    const arcs = windowContour(layout, a, b, windowSize);
    // Либо отрезок не коснулся контура, либо проём съел контур целиком:
    // различаем, чтобы не потерять несрезанный контур polygon-стены.
    const touched =
      arcs.length > 0 || contourSegmentHits(layout, a, b).length > 0;
    return { arcs, touched };
  });
}

function windowOpenWallContour(
  contour: PolylineContour,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePoint[][] | null {
  const layout = createContourLayout(contour);
  if (!layout) return null;
  const arcs = windowContour(layout, a, b, windowSize);
  if (arcs.length === 0) return null;
  const pieces: ScenePoint[][] = [];
  for (const arc of arcs) {
    const piece = pieceFromPoints(arc, grid);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

/**
 * Разрезать старую стену (rect/polygon/polyline) бесконечной прямой `a`–`b`
 * на открытые части с привязкой к 0.5. `null` — прямая стену не задела.
 */
export function splitWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  let pieces: ScenePoint[][] | null = null;
  if (primitive.kind === 'rect') {
    pieces = splitClosedWallContours([rectContour(primitive)], a, b, grid);
  } else if (primitive.kind === 'polygon') {
    pieces = splitClosedWallContours(polygonContours(primitive), a, b, grid);
  } else if (primitive.kind === 'polyline') {
    pieces = splitOpenWallContour(
      { points: primitive.points, closed: false },
      a,
      b,
      grid,
    );
  }
  if (!pieces || pieces.length === 0) return null;
  return legacyWallPiecesToPrimitives(pieces, primitive);
}

/**
 * Вырезать проём в старой стене (rect/polygon/polyline) вокруг конечного
 * отрезка `a`–`b`: в каждом пересечении удаляется `windowSize` клеток
 * контура, остаток — открытые части с привязкой к 0.5.
 */
export function windowWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  let pieces: ScenePoint[][] | null = null;
  if (primitive.kind === 'rect') {
    pieces = windowClosedWallContours(
      [rectContour(primitive)],
      a,
      b,
      windowSize,
      grid,
    );
  } else if (primitive.kind === 'polygon') {
    pieces = windowClosedWallContours(
      polygonContours(primitive),
      a,
      b,
      windowSize,
      grid,
    );
  } else if (primitive.kind === 'polyline') {
    pieces = windowOpenWallContour(
      { points: primitive.points, closed: false },
      a,
      b,
      windowSize,
      grid,
    );
  }
  if (!pieces || pieces.length === 0) return null;
  return legacyWallPiecesToPrimitives(pieces, primitive);
}

// ─── Кривые стены: эллипс, arc, path ────────────────────────────────────────

function ellipseOf(primitive: EllipsePrimitive): EllipseGeometry {
  return ellipseGeometry({
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
  });
}

function ellipseArc(
  primitive: EllipsePrimitive,
  start: number,
  end: number,
): CurveArc {
  return {
    kind: 'A',
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
    rotation: 0,
    start,
    end,
  };
}

/**
 * Эллипс-стена: две точные дуги от пересечений прямой; положительная
 * сторона прямой идёт первой (как у старых фигур). Касание и промах — null.
 */
function splitEllipseWall(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const geometry = ellipseOf(primitive);
  const split = splitEllipseByLine(geometry, a, b);
  if (!split) return null;
  const pieces: CurveSegment[][] = [];
  const minRadius = Math.min(geometry.rx, geometry.ry);
  for (const item of split) {
    // Дуга короче точки — не часть стены; длина снизу оценена как r·sweep.
    if (!((item.end - item.start) * minRadius > MIN_ARC_LENGTH)) continue;
    pieces.push([ellipseArc(primitive, item.start, item.end)]);
  }
  if (pieces.length === 0) return null;
  return wallPiecesToPrimitives(pieces, primitive, true, grid);
}

/**
 * Эллипс-стена в режиме «Окно»: проёмы симметричны относительно каждого
 * пересечения отрезка с эллипсом по длине дуги; перекрытия объединяются.
 * Длины и обратная инверсия — ядром L/A/C (полный эллипс как дуга 0…2π),
 * поэтому проём ровно `windowSize` клеток, а углы концов точные. Результат —
 * открытые `arc`.
 */
function windowEllipseWall(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const geometry = ellipseOf(primitive);
  const hits = geometry.intersect(a, b, true);
  if (hits.length === 0) return null;
  const fullArc = ellipseArc(primitive, 0, TWO_PI);
  const total = segmentLength(fullArc);
  if (!(total > CURVE_EPS.length)) return null;
  // Позиция пересечения по длине дуги от угла 0 — тем же ядром, что и проём.
  const positions = hits.map((hit) => {
    const angle = ((hit.angle % TWO_PI) + TWO_PI) % TWO_PI;
    return segmentPartialLength(fullArc, angle / TWO_PI);
  });
  const remaining = windowRemainingIntervals(
    positions,
    windowSize,
    total,
    true,
  );
  if (remaining.length === 0) return null;
  const pieces: CurveSegment[][] = [];
  for (const [start, end] of remaining) {
    if (!(end - start > MIN_ARC_LENGTH)) continue;
    pieces.push([
      ellipseArc(
        primitive,
        angleAtArcLength(fullArc, total, start),
        angleAtArcLength(fullArc, total, end),
      ),
    ]);
  }
  if (pieces.length === 0) return null;
  return wallPiecesToPrimitives(pieces, primitive, true, grid);
}

/**
 * Угол на полном эллипсе (0…2π) по длине дуги: для интервала, перешедшего
 * через начало, угол получается больше 2π (как и ждёт `ellipseArc`).
 */
function angleAtArcLength(
  fullArc: CurveArc,
  total: number,
  length: number,
): number {
  const turns = Math.floor(length / total);
  const remainder = length - turns * total;
  const param = remainder <= 0 ? 0 : segmentParamAtLength(fullArc, remainder);
  return turns * TWO_PI + param * TWO_PI;
}

/** Пересекает ли отрезок контур кривой стены (касание и конец — тоже). */
function curveWallCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const line = curveLineSegment(a, b);
  for (const contour of toCurveContours(primitive)) {
    for (const segment of contour.segments) {
      if (intersectSegments(segment, line).length > 0) return true;
    }
  }
  return false;
}

/**
 * Замкнутый контур кривой-стены прямой: решение «прямая делит контур»
 * принимается по региону ядра (касание/ребро вдоль прямой дают пустую
 * сторону), затем граница режется в узлах. Неразрезанный контур остаётся
 * целой замкнутой обводкой.
 */
function splitClosedCurveContour(
  contour: CurveContour,
  a: ScenePoint,
  b: ScenePoint,
): CurveSegment[][] | null {
  const decision = splitRegionByLine(
    { contours: [contour] },
    curveLineSegment(a, b),
  );
  if (!decision.ok) abortKnifeGeometry();
  const positiveArea =
    decision.positive.length === 0 ? 0 : curveComponentsArea(decision.positive);
  const negativeArea =
    decision.negative.length === 0 ? 0 : curveComponentsArea(decision.negative);
  if (!(positiveArea > KNIFE_MIN_AREA) || !(negativeArea > KNIFE_MIN_AREA)) {
    return null;
  }
  const pieces = splitClosedBoundaryByLine(contour.segments, a, b);
  if (pieces.length < 2) abortKnifeGeometry();
  return pieces;
}

/**
 * Сторона прямой для куска границы: середина самого длинного сегмента
 * (кусок между соседними узлами лежит по одну сторону прямой; вдоль прямой
 * может идти только отдельное ребро).
 */
function pieceSideOfLine(
  piece: readonly CurveSegment[],
  a: ScenePoint,
  b: ScenePoint,
): number {
  let longest = piece[0];
  let longestLength = -1;
  for (const segment of piece) {
    const length = segmentLength(segment);
    if (length > longestLength) {
      longestLength = length;
      longest = segment;
    }
  }
  const middle = segmentPointAt(longest, 0.5);
  return (b.x - a.x) * (middle.y - a.y) - (b.y - a.y) * (middle.x - a.x);
}

/** Положительная сторона прямой идёт первой — как у старых полигонов. */
function orderClosedPiecesBySide(
  pieces: readonly CurveSegment[][],
  a: ScenePoint,
  b: ScenePoint,
): CurveSegment[][] {
  const positive: CurveSegment[][] = [];
  const negative: CurveSegment[][] = [];
  for (const piece of pieces) {
    if (pieceSideOfLine(piece, a, b) >= 0) positive.push(piece);
    else negative.push(piece);
  }
  return [...positive, ...negative];
}

/**
 * Разбить контуры кривой-стены бесконечной прямой на открытые цепочки.
 * Замкнутые контуры режутся только при реальном пересечении (куски —
 * положительная сторона первой); открытые — в каждой точке касания/
 * пересечения в порядке вдоль контура. Неразрезанные контуры (например,
 * дырка стены) остаются замкнутой обводкой. Если не разрезан ни один
 * контур — null.
 */
function splitCurveWallContours(
  contours: readonly CurveContour[],
  a: ScenePoint,
  b: ScenePoint,
): CurveSegment[][] | null {
  const cutPieces: CurveSegment[][] = [];
  const uncut: CurveSegment[][] = [];
  let changed = false;
  for (const contour of contours) {
    if (contour.segments.length === 0) continue;
    if (contour.closed) {
      const cut = splitClosedCurveContour(contour, a, b);
      if (cut) {
        changed = true;
        cutPieces.push(...orderClosedPiecesBySide(cut, a, b));
        continue;
      }
      // Неразрезанный замкнутый контур (например, дырка стены) остаётся
      // замкнутой обводкой: его кольцо уже приходит в начало.
      uncut.push([...contour.segments]);
      continue;
    }
    const cut = splitOpenBoundaryByLine(contour.segments, a, b);
    if (cut.length >= 2) {
      changed = true;
      cutPieces.push(...cut);
    } else {
      uncut.push([...contour.segments]);
    }
  }
  if (!changed) return null;
  return [...cutPieces, ...uncut];
}

/**
 * Разрезать кривую стену (`ellipse`, `arc`, `path`) бесконечной прямой.
 * Эллипс — аналитически на две дуги; `arc`/`path` — по контурам ядра.
 */
export function splitCurveWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  if (primitive.kind === 'ellipse') {
    return splitEllipseWall(primitive, a, b, grid);
  }
  if (primitive.kind !== 'arc' && primitive.kind !== 'path') return null;
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.segments.length > 0,
  );
  if (contours.length === 0) return null;
  const pieces = splitCurveWallContours(contours, a, b);
  if (!pieces) return null;
  return wallPiecesToPrimitives(
    pieces,
    primitive,
    primitive.kind === 'arc',
    grid,
  );
}

/**
 * Вырезать проём в кривой стене (`ellipse`, `arc`, `path`): в каждом
 * пересечении конечного отрезка с контуром удаляется участок длиной
 * `windowSize` по половине в обе стороны; перекрытия объединяются, остаток —
 * открытые `arc`/`path` с точными концами. `null` — отрезок не задел стену
 * или проём съел её целиком.
 */
export function windowCurveWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  if (primitive.kind === 'ellipse') {
    return windowEllipseWall(primitive, a, b, windowSize, grid);
  }
  if (primitive.kind !== 'arc' && primitive.kind !== 'path') return null;
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.segments.length > 0,
  );
  if (contours.length === 0) return null;
  const pieces: CurveSegment[][] = [];
  let changed = false;
  for (const contour of contours) {
    const segments = contour.segments;
    const lengths = segments.map((segment) => segmentLength(segment));
    const total = lengths.reduce((sum, value) => sum + value, 0);
    if (!(total > CURVE_EPS.length)) continue;
    const hitPositions = contourSegmentHitPositions(
      segments,
      lengths,
      total,
      a,
      b,
      contour.closed,
    );
    if (hitPositions.length === 0) {
      pieces.push([...segments]);
      continue;
    }
    const remaining = windowRemainingIntervals(
      hitPositions,
      windowSize,
      total,
      contour.closed,
    );
    if (remaining.length === 0) {
      changed = true;
      continue;
    }
    changed = true;
    for (const [start, end] of remaining) {
      const chain = extractChainByLength(
        segments,
        lengths,
        total,
        start,
        end,
        contour.closed,
      );
      if (chain.length > 0) pieces.push(chain);
    }
  }
  if (!changed || pieces.length === 0) return null;
  return wallPiecesToPrimitives(
    pieces,
    primitive,
    primitive.kind === 'arc',
    grid,
  );
}

/**
 * Пересекает ли конечный отрезок `a`–`b` контур стены (для выбора цели
 * окна и открытых стен в Split). Эллипс — аналитика; `arc`/`path` — S0 по
 * сегментам (касание и конец отрезка на контуре считаются пересечением;
 * отрезок целиком внутри замкнутой стены контур не пересекает).
 */
export function wallCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  if (primitive.kind === 'ellipse') {
    return ellipseOf(primitive).intersect(a, b, true).length > 0;
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return curveWallCrossedBySegment(primitive, a, b);
  }
  for (const contour of legacyWallContours(primitive)) {
    const layout = createContourLayout(contour);
    if (layout && contourSegmentHits(layout, a, b).length > 0) return true;
  }
  return false;
}
