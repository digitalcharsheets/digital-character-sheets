import polygonClipping from 'polygon-clipping';

import { SCENE_LIMITS } from '../limits';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from '../model';
import {
  CURVE_EPS,
  flattenContour,
  toCurveContours,
  type CurveContour,
} from './curve';

/**
 * ─── LANDMARK: SCENE POLYGONS ─────────────────────────────────────────────
 * Общая полигональная геометрия для булевых операций и ножа: перевод
 * замкнутой фигуры (rect/ellipse/polygon/closed path) в кольца
 * `polygon-clipping`, привязка результата к сетке 0.5 и прореживание до
 * лимита точек. Эллипс аппроксимируется 32 отрезками, замкнутая кривая —
 * сэмплами Catmull-Rom. Открытые линии и метки полигонами не являются.
 *
 * Для `arc` и v7 `path` полигон — временный: контуры уплотняются ядром
 * кривых с допуском `CURVE_BOOLEAN_TOLERANCE` (без привязки к 0.5, чтобы
 * Boolean не давал ступенек). Это компромисс до точного CSG; результат
 * временного Boolean — тоже `path` из `L`-сегментов (см. `ops/boolean.ts`).
 */

export type Pair = [number, number];
export type Ring = Pair[];
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];

/** Аргумент `polygon-clipping`: один полигон (кольца) или мультиполигон. */
export type ClippingGeom = Polygon | MultiPolygon;

const ELLIPSE_SEGMENTS = 32;

/**
 * Допуск адаптивного уплотнения временного Boolean/полигона: стрелка
 * 0.015 клетки. Заметно меньше 32-угольной «пилы» на больших радиусах и
 * не раздувает результат до лимита сегментов.
 */
export const CURVE_BOOLEAN_TOLERANCE = 0.015;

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
 * Кольца polygon-clipping из замкнутых контуров примитива (временное
 * уплотнение). Для старых фигур тоже работает через адаптеры ядра, но
 * `primitivePolygon` их по-прежнему строит точно и на 0.5.
 */
export function closedCurveRings(primitive: ScenePrimitive): Ring[] {
  const rings: Ring[] = [];
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  for (const contour of contours) {
    const ring = flattenClosedContour(contour);
    if (ring) rings.push(ring);
  }
  return rings;
}

/**
 * Уплотнить замкнутый контур в кольцо. Если на грубом допуске контур
 * схлопнулся в две точки (очень маленькая дуга/петля), пробуем точный
 * допуск ядра: иначе крошечная, но валидная фигура выпала бы из Boolean.
 */
function flattenClosedContour(contour: CurveContour): Ring | null {
  const coarse = flattenContour(contour, CURVE_BOOLEAN_TOLERANCE);
  if (coarse.length >= 3) return closeRing(coarse);
  const fine = flattenContour(contour, CURVE_EPS.flatten);
  return fine.length >= 3 ? closeRing(fine) : null;
}

/**
 * Замкнутая фигура как кольца polygon-clipping: внешнее кольцо первым,
 * дырки — внутренними. `null` у polyline, label и открытой кривой: это не
 * заливка, в булевых операциях и ноже они не участвуют.
 *
 * Старые фигуры (rect/ellipse/polygon) остаются точными и на 0.5; для `arc`
 * и v7 `path` кольца — уплотнение замкнутых контуров (временный путь).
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
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    const rings = closedCurveRings(primitive);
    return rings.length > 0 ? rings : null;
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

/** Размер лимита точек в одном контуре — один для boolean и ножа. */
export const RING_POINT_LIMIT = SCENE_LIMITS.pointsPerPrimitive;
