import { newScenePrimitiveId } from '@/lib/storage/shared';

import { pointInPolygon, polygonArea, segmentsIntersect } from '../geometry';
import type {
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { pruneSingletonGroups } from './group-membership';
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
 * Нож режет замкнутые фигуры (rect/ellipse/polygon/closed path) бесконечной
 * прямой через a–b на две части и заменяет оригинал полигонами на его месте
 * в z-order. Части считаются `polygon-clipping` как пересечение фигуры с
 * двумя полуплоскостями: дырки сохраняются, вершины результата привязываются
 * к сетке 0.5, как у булевых операций. Стиль (роль/opacity/dash/groupId)
 * наследуется; подпись остаётся у большей части (при равенстве — у первой).
 *
 * Линия, не пересекающая фигуру, её не меняет; если после привязки к сетке
 * одна сторона схлопнулась, возвращается одна часть — это всё ещё разрез.
 * Открытые линии, метки и открытые кривые нож не трогает.
 */

const AREA_EPSILON = 1e-9;

export interface SplitClosedPrimitivesResult {
  scene: SceneRecord;
  /** Новые полигоны в порядке вставки (в порядке сцены, затем части). */
  createdIds: string[];
  /** Исходные id, заменённые частями. */
  cutIds: string[];
}

interface CutPart {
  points: ScenePoint[];
  holes: ScenePoint[][];
  area: number;
}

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
 * (куда смотрит нормаль (−dy, dx)), `side: -1` — отрицательная. Прямоугольник
 * тянется вдоль прямой и в сторону нормали на `reach`, с запасом больше
 * сцены, поэтому отсекает только нужную сторону.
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
  // Прямая, не задевающая фигуру (касание/вдоль ребра), разрезом не считается:
  // иначе нож «пересоздавал» бы фигуру, не меняя её.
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

/**
 * Разрезать выбранные замкнутые фигуры бесконечной прямой через `a`–`b`.
 * `ids` — любые id примитивов: незамкнутые и метки пропускаются. `null`,
 * если ничего не разрезано (или `ids` пуст / точки совпали). Части встают
 * на место оригинала: прямоугольник/эллипс/полигон/замкнутая кривая
 * становятся одним или двумя `polygon` с тем же стилем и группой.
 */
export function splitClosedPrimitivesByLine(
  scene: SceneRecord,
  ids: string[],
  a: ScenePoint,
  b: ScenePoint,
): SplitClosedPrimitivesResult | null {
  if (ids.length === 0) return null;
  if (a.x === b.x && a.y === b.y) return null;
  if (![a.x, a.y, b.x, b.y].every((value) => Number.isFinite(value))) {
    return null;
  }
  const wanted = new Set(ids);
  const cutIds: string[] = [];
  const createdIds: string[] = [];
  const primitives: ScenePrimitive[] = [];
  for (const primitive of scene.primitives) {
    if (!wanted.has(primitive.id) || !isClosedPrimitive(primitive)) {
      primitives.push(primitive);
      continue;
    }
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
    if (!parts || parts.length === 0) {
      primitives.push(primitive);
      continue;
    }
    // Подпись — только у большей части; при равной площади — у первой.
    let labelIndex = 0;
    for (let index = 1; index < parts.length; index += 1) {
      if (parts[index].area > parts[labelIndex].area) labelIndex = index;
    }
    const created = parts.map((part, index) =>
      partToPolygon(
        part,
        primitive,
        index === labelIndex ? primitive.label : undefined,
      ),
    );
    cutIds.push(primitive.id);
    createdIds.push(...created.map((item) => item.id));
    primitives.push(...created);
  }
  if (cutIds.length === 0) return null;
  return {
    scene: pruneSingletonGroups({ ...scene, primitives }),
    createdIds,
    cutIds,
  };
}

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
 * Замкнутые фигуры, которые пересекает отрезок `a`–`b`: нужен ножу, когда
 * ничего не выделено. Считается по внешнему контуру (дырки не уточняют:
 * фигура, через которую прошёл отрезок, режется целиком); конец отрезка
 * внутри контура тоже считается пересечением.
 */
export function closedPrimitiveIdsCrossedBySegment(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
): string[] {
  if (a.x === b.x && a.y === b.y) return [];
  if (![a.x, a.y, b.x, b.y].every((value) => Number.isFinite(value))) {
    return [];
  }
  const ids: string[] = [];
  for (const primitive of scene.primitives) {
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
