import { newScenePrimitiveId } from '@/lib/storage/shared';

import { pointInPolygon, polygonArea, segmentsIntersect } from '../geometry';
import type {
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { intersectSegments, pointInContour, toCurveContours } from './curve';
import { pruneSingletonGroups } from './group-membership';
import { curveLineSegment } from './knife-curves';
import {
  fillCrossedBySegment,
  splitFillPrimitive,
  windowFillPrimitive,
} from './knife-fills';
import {
  isWallPrimitive,
  splitCurveWallPrimitive,
  splitWallPrimitive,
  wallCrossedBySegment,
  windowCurveWallPrimitive,
  windowWallPrimitive,
} from './knife-walls';
import {
  clipping,
  isClosedPrimitive,
  primitivePolygon,
  RING_POINT_LIMIT,
  ringToPoints,
  simplify,
  type Polygon,
} from './polygon-geometry';

/**
 * ─── LANDMARK: SCENE KNIFE ────────────────────────────────────────────────
 * Нож режет выбранные примитивы по проведённой линии и заменяет оригинал
 * частями на его месте в z-order.
 *
 * Режим `split` (по умолчанию) — бесконечная прямая через a–b:
 *  - старые замкнутые не-стены (rect/polygon) считаются `polygon-clipping`
 *    как пересечение с двумя полуплоскостями: дырки сохраняются, вершины
 *    привязаны к сетке 0.5;
 *  - заполненный эллипс делится на две закрытые `arc` (дуга + хорда) с
 *    точными углами; закрытые `arc`/`path` — на замкнутые `path` (дырки и
 *    части сохраняются, `C` — de Casteljau, `A` — по углу);
 *  - стена (`role: 'wall'`) любой формы режется на ОТКРЫТЫЕ части:
 *    эллипс — на открытые `arc`, rect/polygon — на `polyline` без крышек и
 *    замыкания, `arc`/`path` — на открытые `arc`/`path`. Стена не
 *    превращается в polygon-блок: это контур, а не заливка.
 *
 * Режим `window` — конечный отрезок a–b:
 *  - в стене в каждом пересечении вырезается участок длиной `windowSize`
 *    клеток по длине контура (перекрытия объединяются); у кривых стен концы
 *    точные (off-grid), у старых — привязка к 0.5;
 *  - из заливки вычитается полоса (щель) ширины `windowSize` вдоль a–b с
 *    квадратными торцами: rect/polygon — `polygon-clipping` (off-grid
 *    вершины → `path` L), L/A-кривые — ядро (строгие дуги), `path` с `C` —
 *    временное уплотнение до `path` L (до точного CSG).
 *
 * `null` — ничего не разрезано (промах, касание, прямая вдоль ребра/хорды).
 * Геометрический сбой ядра или вырожденный случай — отмена ВСЕЙ операции:
 * сцена возвращается нетронутой, в результате `failure: 'geometry'`, чтобы
 * UI показал отдельный тост, а не «ничего не пересечено».
 */

const AREA_EPSILON = 1e-9;
const WINDOW_SIZE_MIN = 0.5;
const WINDOW_SIZE_MAX = 5;
const WINDOW_SIZE_DEFAULT = 1;

export type KnifeMode = 'split' | 'window';

export interface KnifeOptions {
  /** `split` — разрез бесконечной прямой, `window` — проём/щель вокруг отрезка. */
  mode?: KnifeMode;
  /** Длина проёма/ширина щели в клетках для `window`: clamp 0.5…5. */
  windowSize?: number;
}

export interface SplitClosedPrimitivesResult {
  scene: SceneRecord;
  /** Новые части в порядке вставки (в порядке сцены, затем части). */
  createdIds: string[];
  /** Исходные id, заменённые частями. */
  cutIds: string[];
  /**
   * `geometry` — операция отменена из-за геометрического сбоя/вырожденного
   * случая: сцена идентична исходной, `createdIds`/`cutIds` пусты.
   */
  failure?: 'geometry';
}

interface CutPart {
  points: ScenePoint[];
  holes: ScenePoint[][];
  area: number;
}

function resolveMode(options: KnifeOptions | undefined): KnifeMode {
  return options?.mode === 'window' ? 'window' : 'split';
}

function resolveWindowSize(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return WINDOW_SIZE_DEFAULT;
  }
  return Math.min(WINDOW_SIZE_MAX, Math.max(WINDOW_SIZE_MIN, value));
}

function validSegment(a: ScenePoint, b: ScenePoint): boolean {
  if (a.x === b.x && a.y === b.y) return false;
  return [a.x, a.y, b.x, b.y].every((value) => Number.isFinite(value));
}

/** Кривая форма: геометрия считается ядром L/A/C, а не полигонами. */
function isCurvePrimitive(primitive: SceneShapePrimitive): boolean {
  return (
    primitive.kind === 'ellipse' ||
    primitive.kind === 'arc' ||
    primitive.kind === 'path'
  );
}

/**
 * Замкнутая фигура: rect, эллипс, polygon (≥3 точек), closed `arc` или
 * `path` с хотя бы одним замкнутым контуром. Полилиния и открытая кривая —
 * не фигура (они режутся только как стена).
 */
function isClosedFigure(primitive: SceneShapePrimitive): boolean {
  if (primitive.kind === 'rect' || primitive.kind === 'ellipse') return true;
  if (primitive.kind === 'polygon') return primitive.points.length >= 3;
  if (primitive.kind === 'arc') return primitive.closed;
  if (primitive.kind === 'path') {
    return primitive.contours.some(
      (contour) => contour.closed && contour.segments.length > 0,
    );
  }
  return false;
}

/**
 * Заливка для «Окна»: замкнутая фигура с ролью не `wall`/`door`. Стены и
 * двери в этом режиме обрабатываются как контуры, а не как области.
 */
function isWindowFill(primitive: SceneShapePrimitive): boolean {
  if (primitive.role === 'wall' || primitive.role === 'door') return false;
  return isClosedFigure(primitive);
}

// ─── Старые заливки (rect/polygon): привязка к 0.5 ──────────────────────────

function toPoint(pair: [number, number]): ScenePoint {
  return { x: pair[0], y: pair[1] };
}

function outerPoints(polygon: Polygon): ScenePoint[] {
  const outer = polygon[0];
  if (!outer || outer.length === 0) return [];
  const closed =
    outer.length > 1 &&
    outer[0][0] === outer[outer.length - 1][0] &&
    outer[0][1] === outer[outer.length - 1][1];
  return (closed ? outer.slice(0, -1) : outer).map(toPoint);
}

function polygonToPart(
  polygon: Polygon,
  cols: number,
  rows: number,
): CutPart | null {
  const outer = polygon[0];
  if (!outer) return null;
  const points = simplify(ringToPoints(outer, cols, rows), RING_POINT_LIMIT);
  if (points.length < 3) return null;
  const holes = polygon
    .slice(1)
    .map((ring) => simplify(ringToPoints(ring, cols, rows), RING_POINT_LIMIT))
    .filter((ring) => ring.length >= 3);
  const area = polygonArea(points);
  if (area <= AREA_EPSILON) return null;
  return { points, holes, area };
}

/**
 * Полуплоскость по одну сторону прямой a→b: `side: 1` — положительная
 * (куда смотрит нормаль (−dy, dx)), `side: -1` — отрицательная.
 */
function halfPlane(
  a: ScenePoint,
  b: ScenePoint,
  side: 1 | -1,
  reach: number,
): Polygon {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * side;
  const ny = ux * side;
  const start = { x: a.x - ux * reach, y: a.y - uy * reach };
  const end = { x: a.x + ux * reach, y: a.y + uy * reach };
  return [
    [
      [start.x + nx * reach, start.y + ny * reach],
      [end.x + nx * reach, end.y + ny * reach],
      [end.x, end.y],
      [start.x, start.y],
    ],
  ];
}

function lineCrossesOuter(
  ring: ScenePoint[],
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let positive = false;
  let negative = false;
  for (const point of ring) {
    const side = dx * (point.y - a.y) - dy * (point.x - a.x);
    if (side > 1e-9) positive = true;
    else if (side < -1e-9) negative = true;
    if (positive && negative) return true;
  }
  return false;
}

/**
 * Старая замкнутая заливка (rect/polygon) на две полуплоскости
 * `polygon-clipping`. Прямая, не задевающая фигуру (касание/вдоль ребра),
 * разрезом не считается.
 */
function cutClosedPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  cols: number,
  rows: number,
): CutPart[] | null {
  const polygon = primitivePolygon(primitive);
  if (!polygon) return null;
  const outer = outerPoints(polygon);
  if (outer.length < 3) return null;
  if (!lineCrossesOuter(outer, a, b)) return null;
  const reach =
    Math.max(
      cols,
      rows,
      Math.abs(a.x),
      Math.abs(a.y),
      Math.abs(b.x),
      Math.abs(b.y),
    ) *
      4 +
    100;
  const positive = clipping.intersection(polygon, halfPlane(a, b, 1, reach));
  const negative = clipping.intersection(polygon, halfPlane(a, b, -1, reach));
  const parts: CutPart[] = [];
  for (const piece of [...positive, ...negative]) {
    const part = polygonToPart(piece, cols, rows);
    if (part) parts.push(part);
  }
  return parts.length === 0 ? null : parts;
}

function partToPolygon(
  part: CutPart,
  source: SceneShapePrimitive,
  label: string | undefined,
): SceneShapePrimitive {
  return {
    id: newScenePrimitiveId(),
    kind: 'polygon',
    role: source.role,
    opacity: source.opacity,
    ...(label === undefined ? {} : { label }),
    ...(source.dash === undefined ? {} : { dash: source.dash }),
    ...(source.dashSpacing === undefined
      ? {}
      : { dashSpacing: source.dashSpacing }),
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
    points: part.points,
    ...(part.holes.length === 0 ? {} : { holes: part.holes }),
  };
}

/** Ошибка геометрии старой фигуры не должна ронять весь разрез. */
function safeCut(cut: () => ScenePrimitive[] | null): ScenePrimitive[] | null {
  try {
    return cut();
  } catch {
    return null;
  }
}

/**
 * Можно ли резать примитив этим режимом ножа.
 * `split` — любая замкнутая фигура (включая closed `arc`/`path`) или любая
 * стена (замкнутая/открытая); `window` — любая стена или заливка
 * (замкнутая фигура с ролью не `wall`/`door`). Метки и открытые не-стены не
 * режутся.
 */
export function isKnifeEligible(
  primitive: ScenePrimitive,
  mode: KnifeMode = 'split',
): boolean {
  if (primitive.kind === 'label') return false;
  if (mode === 'window') {
    return isWallPrimitive(primitive) || isWindowFill(primitive);
  }
  return isWallPrimitive(primitive) || isClosedFigure(primitive);
}

// ─── Диспетчер: один примитив → части или null ──────────────────────────────

function cutPrimitive(
  primitive: SceneShapePrimitive,
  mode: KnifeMode,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  scene: SceneRecord,
): ScenePrimitive[] | null {
  const wall = primitive.role === 'wall';
  if (mode === 'window') {
    if (wall) {
      if (isCurvePrimitive(primitive)) {
        return windowCurveWallPrimitive(
          primitive,
          a,
          b,
          windowSize,
          scene.grid,
        );
      }
      return safeCut(() =>
        windowWallPrimitive(primitive, a, b, windowSize, scene.grid),
      );
    }
    if (!isWindowFill(primitive)) return null;
    return windowFillPrimitive(primitive, a, b, windowSize, scene.grid);
  }
  if (wall) {
    if (isCurvePrimitive(primitive)) {
      return splitCurveWallPrimitive(primitive, a, b, scene.grid);
    }
    return safeCut(() => splitWallPrimitive(primitive, a, b, scene.grid));
  }
  if (isCurvePrimitive(primitive)) {
    if (primitive.kind === 'arc' && !primitive.closed) return null;
    if (primitive.kind === 'path' && !isClosedFigure(primitive)) return null;
    return splitFillPrimitive(primitive, a, b, scene.grid);
  }
  if (!isClosedPrimitive(primitive)) return null;
  let parts: CutPart[] | null = null;
  try {
    parts = cutClosedPrimitive(
      primitive,
      a,
      b,
      scene.grid.cols,
      scene.grid.rows,
    );
  } catch {
    parts = null;
  }
  if (!parts || parts.length === 0) return null;
  // Подпись — только у большей части; при равной площади — у первой.
  let labelIndex = 0;
  for (let index = 1; index < parts.length; index += 1) {
    if (parts[index].area > parts[labelIndex].area) labelIndex = index;
  }
  return parts.map((part, index) =>
    partToPolygon(
      part,
      primitive,
      index === labelIndex ? primitive.label : undefined,
    ),
  );
}

function geometryFailure(scene: SceneRecord): SplitClosedPrimitivesResult {
  return { scene, createdIds: [], cutIds: [], failure: 'geometry' };
}

/**
 * Разрезать выбранные примитивы по линии `a`–`b`.
 *
 * Двухфазно: сначала считаются все части; если геометрия любой кривой
 * фигуры дала сбой, возвращается `failure: 'geometry'` и сцена не меняется
 * (никаких частичных разрезов). Части встают на место оригинала; стиль и
 * группа наследуются, подпись — у большей/самой длинной части. `null` —
 * ничего не разрезано (в том числе вырожденный отрезок/пустые ids).
 */
export function splitClosedPrimitivesByLine(
  scene: SceneRecord,
  ids: string[],
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): SplitClosedPrimitivesResult | null {
  if (ids.length === 0) return null;
  if (!validSegment(a, b)) return null;
  const mode = resolveMode(options);
  const windowSize = resolveWindowSize(options.windowSize);
  const wanted = new Set(ids);
  const replacements = new Map<string, ScenePrimitive[]>();
  for (const primitive of scene.primitives) {
    if (!wanted.has(primitive.id) || primitive.kind === 'label') continue;
    let created: ScenePrimitive[] | null = null;
    try {
      created = cutPrimitive(primitive, mode, a, b, windowSize, scene);
    } catch {
      // Сбой ядра/вырожденный случай: отменяем операцию целиком.
      return geometryFailure(scene);
    }
    if (created && created.length > 0) {
      replacements.set(primitive.id, created);
    }
  }
  if (replacements.size === 0) return null;
  const cutIds: string[] = [];
  const createdIds: string[] = [];
  const primitives: ScenePrimitive[] = [];
  for (const primitive of scene.primitives) {
    const created = replacements.get(primitive.id);
    if (!created) {
      primitives.push(primitive);
      continue;
    }
    cutIds.push(primitive.id);
    createdIds.push(...created.map((item) => item.id));
    primitives.push(...created);
  }
  return {
    scene: pruneSingletonGroups({ ...scene, primitives }),
    createdIds,
    cutIds,
  };
}

// ─── Таргетинг: что задето отрезком ─────────────────────────────────────────

function segmentCrossesRing(
  a: ScenePoint,
  b: ScenePoint,
  ring: ScenePoint[],
): boolean {
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    if (segmentsIntersect(a, b, ring[index], next)) return true;
  }
  return false;
}

/**
 * Замкнутая кривая (`arc`/`path`) задета отрезком: конец внутри любого
 * замкнутого контура (дырки не уточняют — как у старого внешнего контура)
 * или отрезок пересекает контур. Открытые `arc`/`path` сюда не входят.
 */
function curveClosedCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (contours.length === 0) return false;
  const line = curveLineSegment(a, b);
  try {
    for (const contour of contours) {
      if (pointInContour(a, contour) || pointInContour(b, contour)) return true;
      for (const segment of contour.segments) {
        if (intersectSegments(segment, line).length > 0) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Замкнутые фигуры, которые пересекает отрезок `a`–`b`: нужен ножу, когда
 * ничего не выделено. Старые формы считаются по внешнему контуру (дырки не
 * уточняют: фигура, через которую прошёл отрезок, режется целиком); для
 * `arc`/`path` — по замкнутым контурам ядра (конец внутри или пересечение
 * контура). Конец отрезка внутри контура тоже считается пересечением.
 */
export function closedPrimitiveIdsCrossedBySegment(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
): string[] {
  if (!validSegment(a, b)) return [];
  const ids: string[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') continue;
    if (primitive.kind === 'arc' || primitive.kind === 'path') {
      if (curveClosedCrossedBySegment(primitive, a, b)) {
        ids.push(primitive.id);
      }
      continue;
    }
    if (!isClosedPrimitive(primitive)) continue;
    const polygon = primitivePolygon(primitive);
    if (!polygon) continue;
    const outer = outerPoints(polygon);
    if (outer.length < 3) continue;
    if (
      pointInPolygon(a, outer) ||
      pointInPolygon(b, outer) ||
      segmentCrossesRing(a, b, outer)
    ) {
      ids.push(primitive.id);
    }
  }
  return ids;
}

function wallCrossedSafely(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  try {
    return wallCrossedBySegment(primitive, a, b);
  } catch {
    return false;
  }
}

function fillCrossedSafely(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  try {
    return fillCrossedBySegment(primitive, a, b);
  } catch {
    return false;
  }
}

/**
 * Примитивы, которые нож заденет отрезком `a`–`b`, если ничего не выделено.
 * `split`: замкнутые фигуры (старые — по внешнему контуру, `arc`/`path` —
 * по контурам ядра) плюс стены; открытые стены — по пересечению контура.
 * `window`: стены по пересечению контура и заливки (замкнутые фигуры с
 * ролью не `wall`/`door`) — если отрезок пересекает область/контур или
 * лежит внутри. Порядок — как в сцене, без дублей.
 */
export function knifePrimitiveIdsCrossedBySegment(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): string[] {
  if (!validSegment(a, b)) return [];
  const mode = resolveMode(options);
  const ids: string[] = [];
  if (mode === 'window') {
    for (const primitive of scene.primitives) {
      if (primitive.kind === 'label') continue;
      if (isWallPrimitive(primitive)) {
        if (wallCrossedSafely(primitive, a, b)) ids.push(primitive.id);
        continue;
      }
      if (isWindowFill(primitive) && fillCrossedSafely(primitive, a, b)) {
        ids.push(primitive.id);
      }
    }
    return ids;
  }
  // Замкнутые (включая замкнутые стены) ищутся правилом замкнутых фигур:
  // конец отрезка внутри контура тоже повод разрезать бесконечной прямой.
  const closedCrossed = new Set(
    closedPrimitiveIdsCrossedBySegment(scene, a, b),
  );
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') continue;
    if (closedCrossed.has(primitive.id)) {
      ids.push(primitive.id);
      continue;
    }
    if (!isWallPrimitive(primitive)) continue;
    if (wallCrossedSafely(primitive, a, b)) ids.push(primitive.id);
  }
  return ids;
}
