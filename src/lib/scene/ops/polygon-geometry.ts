import polygonClipping from 'polygon-clipping';

import { SCENE_LIMITS } from '../limits';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from '../model';
import { pathToPolyline } from '../path-geometry';

/**
 * ─── LANDMARK: SCENE POLYGONS ─────────────────────────────────────────────
 * Общая полигональная геометрия для булевых операций и ножа: перевод
 * замкнутой фигуры (rect/ellipse/polygon/closed path) в кольца
 * `polygon-clipping`, привязка результата к сетке 0.5 и прореживание до
 * лимита точек. Эллипс аппроксимируется 32 отрезками, замкнутая кривая —
 * сэмплами Catmull-Rom. Открытые линии и метки полигонами не являются.
 */

export type Pair = [number, number];
export type Ring = Pair[];
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];

const ELLIPSE_SEGMENTS = 32;

// Типы библиотеки объявлены как ambient-модуль без default-экспорта, а
// ESM-сборка отдаёт объект по умолчанию. Держим локальные типы, чтобы не
// зависеть от формы её d.ts.
export const clipping = polygonClipping as unknown as {
  union: (geom: Polygon, ...geoms: Polygon[]) => MultiPolygon;
  intersection: (geom: Polygon, ...geoms: Polygon[]) => MultiPolygon;
  difference: (subject: Polygon, ...clips: Polygon[]) => MultiPolygon;
};

export function closeRing(points: readonly ScenePoint[]): Ring {
  const ring: Ring = points.map(
    (point) => [point.x, point.y] as [number, number],
  );
  ring.push([...ring[0]] as Pair);
  return ring;
}

/**
 * Замкнутая фигура как кольца polygon-clipping: внешнее кольцо первым,
 * дырки — внутренними. `null` у polyline, label и открытой кривой: это не
 * заливка, в булевых операциях и ноже они не участвуют.
 */
export function primitivePolygon(primitive: ScenePrimitive): Polygon | null {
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
    const ring: Ring = [];
    for (let index = 0; index < ELLIPSE_SEGMENTS; index += 1) {
      const angle = (index / ELLIPSE_SEGMENTS) * Math.PI * 2;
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
  if (primitive.kind === 'path' && primitive.closed) {
    if (primitive.points.length < 3) return null;
    const ring = pathToPolyline(primitive);
    if (ring.length < 3) return null;
    return [closeRing(ring)];
  }
  return null;
}

/**
 * Замкнутая фигура (rect/ellipse/polygon с ≥3 точками/closed path): только
 * такие участвуют в булевых операциях и могут быть базой вычитания.
 */
export function isClosedPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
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

/** Размер лимита точек в одном контуре — один для boolean и ножа. */
export const RING_POINT_LIMIT = SCENE_LIMITS.pointsPerPrimitive;
