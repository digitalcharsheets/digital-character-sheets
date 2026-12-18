import polygonClipping from 'polygon-clipping';

import { SCENE_LIMITS } from '../limits';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from '../model';

/**
 * ─── LANDMARK: SCENE POLYGONS ─────────────────────────────────────────────
 * Полигональная геометрия старого ножа и признак замкнутой фигуры для
 * Boolean: перевод старых фигур (rect/ellipse/polygon) в кольца
 * `polygon-clipping`, привязка результата к сетке 0.5 и прореживание до
 * лимита точек. Эллипс здесь аппроксимируется 32 отрезками, потому что нож
 * режет старые прямые заливки через `polygon-clipping`; точный CSG Boolean
 * этот модуль не использует, кривые `arc`/`path` он обрабатывает ядром.
 * Открытые линии и метки полигонами не являются.
 */

export type Pair = [number, number];
export type Ring = Pair[];
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];

/** Аргумент `polygon-clipping`: один полигон (кольца) или мультиполигон. */
export type ClippingGeom = Polygon | MultiPolygon;

const ELLIPSE_SEGMENTS = 32;

// Типы библиотеки объявлены как ambient-модуль без default-экспорта, а
// ESM-сборка отдаёт объект по умолчанию. Держим локальные типы, чтобы не
// зависеть от формы её d.ts.
export const clipping = polygonClipping as unknown as {
  union: (geom: ClippingGeom, ...geoms: ClippingGeom[]) => MultiPolygon;
  intersection: (geom: ClippingGeom, ...geoms: ClippingGeom[]) => MultiPolygon;
  difference: (subject: ClippingGeom, ...clips: ClippingGeom[]) => MultiPolygon;
  xor: (geom: ClippingGeom, ...geoms: ClippingGeom[]) => MultiPolygon;
};

export function closeRing(points: readonly ScenePoint[]): Ring {
  const ring: Ring = points.map(
    (point) => [point.x, point.y] as [number, number],
  );
  ring.push([...ring[0]] as Pair);
  return ring;
}

/**
 * Старая замкнутая фигура как кольца polygon-clipping: внешнее кольцо первым,
 * дырки — внутренними. `null` у polyline, label, `arc` и `path`: кривые нож
 * режет ядром, а точный CSG Boolean этот модуль не вызывает.
 */
export function primitivePolygon(
  primitive: ScenePrimitive,
  options: { ellipseSegments?: number } = {},
): Polygon | null {
  if (primitive.kind === 'rect') {
    return [
      [
        [primitive.x, primitive.y],
        [primitive.x + primitive.w, primitive.y],
        [primitive.x + primitive.w, primitive.y + primitive.h],
        [primitive.x, primitive.y + primitive.h],
        [primitive.x, primitive.y],
      ],
    ];
  }
  if (primitive.kind === 'ellipse') {
    // Дефолт — прежние 32 сегмента: от него зависят CSG/нож-результат и
    // `isClosedPrimitive`. Другой размер просит только таргетинг ножа,
    // которому нужна адаптивная точность выбора, а не геометрия результата.
    const segments =
      options.ellipseSegments !== undefined &&
      Number.isFinite(options.ellipseSegments) &&
      options.ellipseSegments >= 3
        ? Math.floor(options.ellipseSegments)
        : ELLIPSE_SEGMENTS;
    const ring: Ring = [];
    for (let index = 0; index < segments; index += 1) {
      const angle = (index / segments) * Math.PI * 2;
      ring.push([
        primitive.cx + Math.cos(angle) * primitive.rx,
        primitive.cy + Math.sin(angle) * primitive.ry,
      ]);
    }
    ring.push([...ring[0]] as Pair);
    return [ring];
  }
  if (primitive.kind === 'polygon') {
    if (primitive.points.length < 3) return null;
    return [
      closeRing(primitive.points),
      ...(primitive.holes ?? []).map((ring) => closeRing(ring)),
    ];
  }
  return null;
}

/**
 * Замкнутая фигура: rect/ellipse/polygon с ≥3 точками, closed `arc` и v7
 * `path` хотя бы с одним замкнутым контуром. Только такие участвуют в
 * булевых операциях и могут быть базой вычитания; у `path` открытые контуры
 * в Boolean не идут, но не мешают остальным замкнутым.
 */
export function isClosedPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  if (primitive.kind === 'arc') return primitive.closed;
  if (primitive.kind === 'path') {
    return primitive.contours.some(
      (contour) => contour.closed && contour.segments.length > 0,
    );
  }
  return primitivePolygon(primitive) !== null;
}

export function snap(value: number): number {
  return Math.round(value * 2) / 2;
}

export function ringToPoints(
  ring: Ring,
  cols: number,
  rows: number,
): ScenePoint[] {
  const points = ring
    .slice(0, -1)
    .map(([x, y]) => ({
      x: Math.min(cols, Math.max(0, snap(x))),
      y: Math.min(rows, Math.max(0, snap(y))),
    }))
    // Схлопнувшиеся после привязки вершины не нужны.
    .filter(
      (point, index, list) =>
        index === 0 ||
        point.x !== list[index - 1].x ||
        point.y !== list[index - 1].y,
    );
  if (points.length > 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first.x === last.x && first.y === last.y) points.pop();
  }
  return points;
}

/** Равномерное прореживание кольца до лимита точек сцены. */
export function simplify(points: ScenePoint[], max: number): ScenePoint[] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const result: ScenePoint[] = [];
  for (let index = 0; index < max; index += 1) {
    result.push(points[Math.floor(index * step)]);
  }
  return result;
}

/** Размер лимита точек в одном контуре — для склейки частей ножа. */
export const RING_POINT_LIMIT = SCENE_LIMITS.pointsPerPrimitive;
