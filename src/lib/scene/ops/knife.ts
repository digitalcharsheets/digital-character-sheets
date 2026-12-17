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
  isWallPrimitive,
  splitFilledEllipsePrimitive,
  splitWallPrimitive,
  wallCrossedBySegment,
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
 *  - замкнутые не-стены (rect/polygon/closed path) считаются `polygon-clipping`
 *    как пересечение с двумя полуплоскостями: дырки сохраняются, стиль и
 *    группа наследуются, вершины привязаны к сетке 0.5;
 *  - заполненный эллипс режется на две замкнутые `path`-половины с плавной
 *    дугой и прямой хордой (а не на 32-угольник);
 *  - стена (`role: 'wall'`) любой формы режется на ОТКРЫТЫЕ части: эллипс —
 *    на `path`-дуги, rect/polygon — на `polyline` без замыкания и крышек,
 *    замкнутая кривая — на открытые `path`, открытая линия — на два куска.
 *    Стена не превращается в polygon-блок: это контур, а не заливка.
 *
 * Режим `window` — конечный отрезок a–b: в каждом пересечении со стеной
 * вырезается участок длиной `windowSize` клеток по длине контура, остаток
 * становится открытыми частями (замкнутая стена — дугой с проёмом). Не-стены
 * в этом режиме не трогаются.
 *
 * Линия/отрезок, не задевающие фигуру, её не меняют. Если после привязки к
 * сетке одна сторона схлопнулась, возвращается одна часть. Подпись остаётся
 * у большей/самой длинной части. `null` — ничего не разрезано (или `ids` пуст
 * / точки совпали / ошибка геометрии).
 */

const AREA_EPSILON = 1e-9;
const WINDOW_SIZE_MIN = 0.5;
const WINDOW_SIZE_MAX = 5;
const WINDOW_SIZE_DEFAULT = 1;

export type KnifeMode = 'split' | 'window';

export interface KnifeOptions {
  /** `split` — разрез бесконечной прямой, `window` — проём вокруг отрезка. */
  mode?: KnifeMode;
  /** Длина проёма в клетках для `window`: UI даёт 1/2/3, clamp 0.5…5. */
  windowSize?: number;
}

export interface SplitClosedPrimitivesResult {
  scene: SceneRecord;
  /** Новые части в порядке вставки (в порядке сцены, затем части). */
  createdIds: string[];
  /** Исходные id, заменённые частями. */
  cutIds: string[];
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

/** Ошибка геометрии одной фигуры не должна ронять весь разрез. */
function safeCut(cut: () => ScenePrimitive[] | null): ScenePrimitive[] | null {
  try {
    return cut();
  } catch {
    return null;
  }
}

/**
 * Можно ли резать примитив этим режимом ножа.
 * `split` — любая замкнутая фигура или любая стена (замкнутая/открытая);
 * `window` — только стена (замкнутая/открытая). Метки и открытые не-стены
 * не режутся.
 */
export function isKnifeEligible(
  primitive: ScenePrimitive,
  mode: KnifeMode = 'split',
): boolean {
  if (primitive.kind === 'label') return false;
  if (mode === 'window') return isWallPrimitive(primitive);
  return isWallPrimitive(primitive) || isClosedPrimitive(primitive);
}

/**
 * Разрезать выбранные примитивы по линии `a`–`b`.
 *
 * `split` (по умолчанию): не-стены — как раньше (`polygon` для
 * rect/polygon/closed path, плавные `path`-половины для эллипса); стены —
 * открытые части (`path`-дуги у эллипса, `polyline` у rect/polygon,
 * открытые `path`/`polyline` у кривых и линий). `window`: только стены,
 * вокруг пересечений отрезка вырезаются проёмы длиной `windowSize`.
 *
 * Части встают на место оригинала; стиль/группа наследуются, подпись
 * остаётся у большей/самой длинной части. `null`, если ничего не разрезано.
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
  const cutIds: string[] = [];
  const createdIds: string[] = [];
  const primitives: ScenePrimitive[] = [];
  for (const primitive of scene.primitives) {
    if (!wanted.has(primitive.id) || primitive.kind === 'label') {
      primitives.push(primitive);
      continue;
    }
    const wall = primitive.role === 'wall';
    if (mode === 'window') {
      if (!wall) {
        primitives.push(primitive);
        continue;
      }
      const created = safeCut(() =>
        windowWallPrimitive(primitive, a, b, windowSize, scene.grid),
      );
      if (!created || created.length === 0) {
        primitives.push(primitive);
        continue;
      }
      cutIds.push(primitive.id);
      createdIds.push(...created.map((item) => item.id));
      primitives.push(...created);
      continue;
    }
    if (wall) {
      const created = safeCut(() =>
        splitWallPrimitive(primitive, a, b, scene.grid),
      );
      if (!created || created.length === 0) {
        primitives.push(primitive);
        continue;
      }
      cutIds.push(primitive.id);
      createdIds.push(...created.map((item) => item.id));
      primitives.push(...created);
      continue;
    }
    if (primitive.kind === 'ellipse') {
      const created = safeCut(() =>
        splitFilledEllipsePrimitive(primitive, a, b, scene.grid),
      );
      if (!created || created.length === 0) {
        primitives.push(primitive);
        continue;
      }
      cutIds.push(primitive.id);
      createdIds.push(...created.map((item) => item.id));
      primitives.push(...created);
      continue;
    }
    if (!isClosedPrimitive(primitive)) {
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
  if (!validSegment(a, b)) return [];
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

/**
 * Примитивы, которые нож заденет отрезком `a`–`b`, если ничего не выделено.
 * `split`: замкнутые не-стены, которые отрезок пересекает или накрывает
 * (как `closedPrimitiveIdsCrossedBySegment`), плюс стены — замкнутые по тому
 * же правилу и открытые, которые отрезок пересекает/задевает. `window`:
 * только стены, контур/ломаная которых пересекается отрезком.
 * Порядок — как в сцене, без дублей.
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
      if (!isWallPrimitive(primitive)) continue;
      if (wallCrossedSafely(primitive, a, b)) ids.push(primitive.id);
    }
    return ids;
  }
  // Замкнутые (включая замкнутые стены) ищутся старым правилом: конец
  // отрезка внутри контура тоже повод разрезать бесконечной прямой.
  const closedCrossed = new Set(
    closedPrimitiveIdsCrossedBySegment(scene, a, b),
  );
  for (const primitive of scene.primitives) {
    if (closedCrossed.has(primitive.id)) {
      ids.push(primitive.id);
      continue;
    }
    if (!isWallPrimitive(primitive)) continue;
    if (wallCrossedSafely(primitive, a, b)) ids.push(primitive.id);
  }
  return ids;
}
