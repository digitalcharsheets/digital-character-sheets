import { newScenePrimitiveId } from '@/lib/storage/shared';

import { polygonArea } from '../geometry';
import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneShapePrimitive,
} from '../model';
import { PATH_DEFAULT_WIDTH, pathToPolyline } from '../path-geometry';
import {
  contourSegmentHits,
  createContourLayout,
  dedupeAdjacent,
  polylineLength,
  simplifyWithEnds,
  splitContourByLine,
  windowContour,
  windowRemainingIntervals,
  type PolylineContour,
} from './knife-contours';
import {
  ellipseAnglesForLengths,
  ellipseArcPoints,
  ellipseGeometry,
  type EllipseGeometry,
} from './knife-ellipse';
import { snap } from './polygon-geometry';

/**
 * ─── LANDMARK: KNIFE WALLS ────────────────────────────────────────────────
 * Стены для ножа — это открытые линии, а не заливки: разрез превращает
 * стену в открытые `polyline`/`path`-части (круглая стена — в дуги), а режим
 * «Окно» вырезает участок стены вокруг отрезка. Поэтому прямоугольная стена
 * не становится polygon-блоком, а эллипс — 32-угольником.
 *
 * Контуры стен: rect и polygon (внешний + дырки) режутся как ломаные, эллипс
 * и замкнутая кривая — по дугам/сэмплам. Все точки результата привязываются
 * к сетке 0.5: строгий разбор сцены не принимает другие координаты, а
 * плавность даёт Catmull-Rom-интерполяция `path` через частые опорные точки.
 * Подпись остаётся у самой длинной части (по длине дуги/ломаной).
 */

const TWO_PI = Math.PI * 2;
/** Лимит точек контура одного примитива: столько же, сколько у валидатора. */
const POINT_LIMIT = SCENE_LIMITS.pointsPerPrimitive;
/** Число интервалов дуги эллипса: больше — плавнее, но точки после снапа дрожат. */
const ELLIPSE_WALL_INTERVALS = 32;
const ELLIPSE_HALF_INTERVALS = 28;
const ELLIPSE_WINDOW_INTERVALS = 36;

type EllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

export interface WallPiece {
  kind: 'polyline' | 'path';
  points: ScenePoint[];
}

/** Примитив роли `wall` любой формы: замкнутая фигура или открытая линия. */
export function isWallPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  return primitive.kind !== 'label' && primitive.role === 'wall';
}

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
 * Собрать часть стены: привязать точки к сетке 0.5, убрать схлопнувшиеся
 * после привязки вершины и проредить до лимита. `closedLoop` — несрезанный
 * контур polygon-стены с дыркой: он остаётся замкнутой обводкой, но без
 * polygon-блока (первая точка повторяется в конце `polyline`).
 */
function pieceFromPoints(
  kind: WallPiece['kind'],
  rawPoints: readonly ScenePoint[],
  grid: SceneGrid,
  closedLoop = false,
): WallPiece | null {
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
  return { kind, points: result };
}

function wallWidth(source: SceneShapePrimitive): number {
  const raw = 'width' in source ? source.width : undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(
      SCENE_LIMITS.strokeWidthMax,
      Math.max(SCENE_LIMITS.strokeWidthMin, raw),
    );
  }
  return PATH_DEFAULT_WIDTH;
}

function styleFields(source: SceneShapePrimitive): {
  role: SceneShapePrimitive['role'];
  opacity: number;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
} {
  return {
    role: source.role,
    opacity: source.opacity,
    ...(source.dash === undefined ? {} : { dash: source.dash }),
    ...(source.dashSpacing === undefined
      ? {}
      : { dashSpacing: source.dashSpacing }),
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
  };
}

function buildWallPrimitive(
  piece: WallPiece,
  source: SceneShapePrimitive,
  label: string | undefined,
): ScenePrimitive {
  const common = {
    id: newScenePrimitiveId(),
    ...styleFields(source),
    ...(label === undefined ? {} : { label }),
    points: piece.points,
  };
  if (piece.kind === 'polyline') {
    return {
      ...common,
      kind: 'polyline',
      width: wallWidth(source),
    };
  }
  return {
    ...common,
    kind: 'path',
    closed: false,
    width: wallWidth(source),
  };
}

/** Подпись — только самой длинной части; при равенстве — первой. */
function wallPiecesToPrimitives(
  pieces: WallPiece[],
  source: SceneShapePrimitive,
): ScenePrimitive[] {
  let labelIndex = 0;
  let bestLength = -1;
  for (let index = 0; index < pieces.length; index += 1) {
    const length = polylineLength(pieces[index].points);
    if (length > bestLength) {
      bestLength = length;
      labelIndex = index;
    }
  }
  return pieces.map((piece, index) =>
    buildWallPrimitive(
      piece,
      source,
      index === labelIndex ? source.label : undefined,
    ),
  );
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

function pathSamples(
  primitive: Extract<SceneShapePrimitive, { kind: 'path' }>,
): ScenePoint[] {
  return pathToPolyline(primitive);
}

/**
 * Контуры стены для резания ломаной: rect/polygon — углы, polyline —
 * вершины, замкнутая/открытая кривая — сэмплы Catmull-Rom. Эллипс сюда не
 * входит: у него аналитические пересечения и дуги.
 */
function wallContours(primitive: SceneShapePrimitive): PolylineContour[] {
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
  if (primitive.kind === 'path') {
    return [{ points: pathSamples(primitive), closed: primitive.closed }];
  }
  return [];
}

function ellipseOf(primitive: EllipsePrimitive): EllipseGeometry {
  return ellipseGeometry({
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
  });
}

function splitClosedWallContours(
  contours: readonly ScenePoint[][],
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
  kind: WallPiece['kind'],
): WallPiece[] | null {
  let changed = false;
  const cutPieces: WallPiece[] = [];
  const uncut: ScenePoint[][] = [];
  for (const contour of contours) {
    const layout = createContourLayout({ points: contour, closed: true });
    if (!layout) continue;
    const arcs = splitContourByLine(layout, a, b);
    if (arcs.length === 0) {
      uncut.push(contour);
      continue;
    }
    changed = true;
    for (const arc of arcsPositiveFirst(arcs, a, b)) {
      const piece = pieceFromPoints(kind, arc, grid);
      if (piece) cutPieces.push(piece);
    }
  }
  if (!changed) return null;
  const pieces = [...cutPieces];
  // Контур, который прямая не задела, у polygon-стены с дыркой остаётся
  // замкнутой обводкой: иначе дырка или внешний контур пропали бы.
  for (const contour of uncut) {
    const piece = pieceFromPoints('polyline', contour, grid, true);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function splitOpenWallContour(
  contour: PolylineContour,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
  kind: WallPiece['kind'],
): WallPiece[] | null {
  const layout = createContourLayout(contour);
  if (!layout) return null;
  const parts = splitContourByLine(layout, a, b);
  if (parts.length === 0) return null;
  const pieces: WallPiece[] = [];
  for (const part of parts) {
    const piece = pieceFromPoints(kind, part, grid);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function splitEllipseWall(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): WallPiece[] | null {
  const geometry = ellipseOf(primitive);
  const hits = geometry.intersect(a, b, false);
  if (hits.length < 2) return null;
  const start = hits[0].angle;
  const end =
    hits[1].angle > start + 1e-9 ? hits[1].angle : hits[1].angle + TWO_PI;
  const arcs = [
    { start, end },
    { start: end, end: start + TWO_PI },
  ];
  const scored = arcs.map((arc) => ({
    arc,
    positive:
      sideOfLine(geometry.pointAt((arc.start + arc.end) / 2), a, b) >= 0,
  }));
  const ordered = [
    ...scored.filter((item) => item.positive),
    ...scored.filter((item) => !item.positive),
  ];
  const pieces: WallPiece[] = [];
  for (const item of ordered) {
    const anchors = ellipseArcPoints(
      geometry,
      item.arc.start,
      item.arc.end,
      ELLIPSE_WALL_INTERVALS,
    );
    const piece = pieceFromPoints('path', anchors, grid);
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
  kind: WallPiece['kind'],
): WallPiece[] | null {
  let changed = false;
  const cutPieces: WallPiece[] = [];
  const uncut: ScenePoint[][] = [];
  for (const contour of contours) {
    const layout = createContourLayout({ points: contour, closed: true });
    if (!layout) continue;
    const arcs = windowContour(layout, a, b, windowSize);
    if (arcs.length === 0) {
      // Либо отрезок не коснулся контура, либо проём съел контур целиком.
      // Различить нужно, чтобы не потерять несрезанный контур polygon-стены.
      if (contourSegmentHits(layout, a, b).length > 0) changed = true;
      else uncut.push(contour);
      continue;
    }
    changed = true;
    for (const arc of arcs) {
      const piece = pieceFromPoints(kind, arc, grid);
      if (piece) cutPieces.push(piece);
    }
  }
  if (!changed) return null;
  const pieces = [...cutPieces];
  for (const contour of uncut) {
    const piece = pieceFromPoints('polyline', contour, grid, true);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function windowOpenWallContour(
  contour: PolylineContour,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
  kind: WallPiece['kind'],
): WallPiece[] | null {
  const layout = createContourLayout(contour);
  if (!layout) return null;
  const arcs = windowContour(layout, a, b, windowSize);
  if (arcs.length === 0) return null;
  const pieces: WallPiece[] = [];
  for (const arc of arcs) {
    const piece = pieceFromPoints(kind, arc, grid);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

function windowEllipseWall(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): WallPiece[] | null {
  const geometry = ellipseOf(primitive);
  const hits = geometry.intersect(a, b, true);
  if (hits.length === 0) return null;
  const positions = hits.map((hit) => geometry.lengthAt(hit.angle));
  const remaining = windowRemainingIntervals(
    positions,
    windowSize,
    geometry.perimeter,
    true,
  );
  if (remaining.length === 0) return null;
  const pieces: WallPiece[] = [];
  for (const [start, end] of remaining) {
    const angles = ellipseAnglesForLengths(geometry, start, end);
    const anchors = ellipseArcPoints(
      geometry,
      angles.startAngle,
      angles.endAngle,
      ELLIPSE_WINDOW_INTERVALS,
    );
    const piece = pieceFromPoints('path', anchors, grid);
    if (piece) pieces.push(piece);
  }
  return pieces.length > 0 ? pieces : null;
}

/**
 * Разрезать стену бесконечной прямой `a`–`b` на открытые части.
 * Замкнутые контуры (rect/polygon/closed path/ellipse) дают дуги/куски без
 * замыкания и крышек, открытые линии режутся в точках пересечения.
 * `null` — прямая стену не задела.
 */
export function splitWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  let pieces: WallPiece[] | null = null;
  if (primitive.kind === 'ellipse') {
    pieces = splitEllipseWall(primitive, a, b, grid);
  } else if (primitive.kind === 'rect') {
    pieces = splitClosedWallContours(
      [rectContour(primitive)],
      a,
      b,
      grid,
      'polyline',
    );
  } else if (primitive.kind === 'polygon') {
    pieces = splitClosedWallContours(
      polygonContours(primitive),
      a,
      b,
      grid,
      'polyline',
    );
  } else if (primitive.kind === 'polyline') {
    pieces = splitOpenWallContour(
      { points: primitive.points, closed: false },
      a,
      b,
      grid,
      'polyline',
    );
  } else {
    pieces = primitive.closed
      ? splitClosedWallContours([pathSamples(primitive)], a, b, grid, 'path')
      : splitOpenWallContour(
          { points: pathSamples(primitive), closed: false },
          a,
          b,
          grid,
          'path',
        );
  }
  if (!pieces || pieces.length === 0) return null;
  return wallPiecesToPrimitives(pieces, primitive);
}

/**
 * Вырезать в стене проём вокруг конечного отрезка `a`–`b`: в каждом
 * пересечении удаляется `windowSize` клеток контура, остаток — открытые
 * части. `null` — отрезок стену не задел или проём съел её целиком.
 */
export function windowWallPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  let pieces: WallPiece[] | null = null;
  if (primitive.kind === 'ellipse') {
    pieces = windowEllipseWall(primitive, a, b, windowSize, grid);
  } else if (primitive.kind === 'rect') {
    pieces = windowClosedWallContours(
      [rectContour(primitive)],
      a,
      b,
      windowSize,
      grid,
      'polyline',
    );
  } else if (primitive.kind === 'polygon') {
    pieces = windowClosedWallContours(
      polygonContours(primitive),
      a,
      b,
      windowSize,
      grid,
      'polyline',
    );
  } else if (primitive.kind === 'polyline') {
    pieces = windowOpenWallContour(
      { points: primitive.points, closed: false },
      a,
      b,
      windowSize,
      grid,
      'polyline',
    );
  } else {
    pieces = primitive.closed
      ? windowClosedWallContours(
          [pathSamples(primitive)],
          a,
          b,
          windowSize,
          grid,
          'path',
        )
      : windowOpenWallContour(
          { points: pathSamples(primitive), closed: false },
          a,
          b,
          windowSize,
          grid,
          'path',
        );
  }
  if (!pieces || pieces.length === 0) return null;
  return wallPiecesToPrimitives(pieces, primitive);
}

/**
 * Промежуточные точки прямой хорды между `from` и `to`. Catmull-Rom через
 * одни только концы дуги скругляет углы половины; частые точки на хорде
 * (все на сетке 0.5) держат её прямой и делают скругление на стыке малым.
 * Дублировать концы нельзя: нулевой сегмент Catmull-Rom выворачивается
 * петлёй и выходит за габарит эллипса.
 */
function chordDividerPoints(
  from: ScenePoint,
  to: ScenePoint,
  grid: SceneGrid,
): ScenePoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length <= 0.5) return [];
  const count = Math.min(24, Math.max(2, Math.ceil(length / 0.6)));
  const points: ScenePoint[] = [];
  for (let index = 1; index <= count; index += 1) {
    const t = index / (count + 1);
    const snapped = snapToGrid(
      { x: from.x + dx * t, y: from.y + dy * t },
      grid,
    );
    const last = points[points.length - 1];
    if (snapped.x === from.x && snapped.y === from.y) continue;
    if (snapped.x === to.x && snapped.y === to.y) continue;
    if (last && last.x === snapped.x && last.y === snapped.y) continue;
    points.push(snapped);
  }
  return points;
}

/**
 * Разрезать заполненный эллипс (не-стену) на две замкнутые `path`-половины:
 * плавная дуга + прямая хорда. Углы пересечения — из аналитики эллипса;
 * опорные точки дуги и хорды привязаны к сетке 0.5.
 * `null` — прямая не пересекает эллипс (касание не режет).
 */
export function splitFilledEllipsePrimitive(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const geometry = ellipseOf(primitive);
  const hits = geometry.intersect(a, b, false);
  if (hits.length < 2) return null;
  const start = hits[0].angle;
  const end =
    hits[1].angle > start + 1e-9 ? hits[1].angle : hits[1].angle + TWO_PI;
  const arcs = [
    { start, end },
    { start: end, end: start + TWO_PI },
  ];
  const scored = arcs.map((arc) => ({
    arc,
    positive:
      sideOfLine(geometry.pointAt((arc.start + arc.end) / 2), a, b) >= 0,
  }));
  const ordered = [
    ...scored.filter((item) => item.positive),
    ...scored.filter((item) => !item.positive),
  ];
  const halves: Array<{ points: ScenePoint[]; area: number }> = [];
  for (const item of ordered) {
    let anchors = snapPoints(
      ellipseArcPoints(
        geometry,
        item.arc.start,
        item.arc.end,
        ELLIPSE_HALF_INTERVALS,
      ),
      grid,
    );
    // У почти касательной прямой концы дуги привязываются в одну точку:
    // дублировать её в замкнутом контуре нельзя (нулевой сегмент Catmull-Rom
    // выворачивается петлёй), поэтому оставляем один конец.
    if (
      anchors.length > 2 &&
      anchors[0].x === anchors[anchors.length - 1].x &&
      anchors[0].y === anchors[anchors.length - 1].y
    ) {
      anchors = anchors.slice(0, -1);
    }
    if (anchors.length < 2) continue;
    const area = polygonArea(anchors);
    if (area <= 1e-6) continue;
    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    const closedPoints = [...anchors, ...chordDividerPoints(last, first, grid)];
    if (closedPoints.length < 3) continue;
    halves.push({ points: closedPoints, area });
  }
  if (halves.length === 0) return null;
  let labelIndex = 0;
  for (let index = 1; index < halves.length; index += 1) {
    if (halves[index].area > halves[labelIndex].area) labelIndex = index;
  }
  return halves.map((half, index) => ({
    id: newScenePrimitiveId(),
    ...styleFields(primitive),
    ...(index === labelIndex && primitive.label !== undefined
      ? { label: primitive.label }
      : {}),
    kind: 'path' as const,
    points: half.points,
    closed: true,
  }));
}

/**
 * Пересекает ли конечный отрезок `a`–`b` контур стены (для выбора цели
 * окна). У эллипса — аналитика, у остальных — контуры стен; касание и
 * конец отрезка на контуре считаются пересечением.
 */
export function wallCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  if (primitive.kind === 'ellipse') {
    return ellipseOf(primitive).intersect(a, b, true).length > 0;
  }
  for (const contour of wallContours(primitive)) {
    const layout = createContourLayout(contour);
    if (layout && contourSegmentHits(layout, a, b).length > 0) return true;
  }
  return false;
}
