import { expect } from 'vitest';

import {
  addPrimitive,
  booleanCurved,
  curveLoopSignedArea,
  makeEllipse,
  makePath,
  toCurveContours,
  toCurveRegion,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { path, paths, point, rect } from './curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from './scene-fixtures';

/**
 * ─── LANDMARK: BOOLEAN RESULT SHAPES ──────────────────────────────────────
 * Общие фикстуры и проверки результата точного Boolean для старых
 * `scene-boolean*` тестов: квадрат с кругом внутри, C-блобы и смешанный
 * C+A+L-контур, площадь замкнутой фигуры любого вида (`polygon`, `arc`,
 * `ellipse`, `path`) по ядру кривых и точная площадь по Грину, признаки
 * строгой дуги/кубики. Только тесты; отдельный файл, чтобы не пересекаться с
 * фикстурами CSG-корпуса.
 */

/** Опорные точки замкнутого C-блоба 2…8 (центр 5,5): площадь 49.2. */
export const BLOB_SQUARE: readonly ScenePoint[] = [
  point(2, 2),
  point(8, 2),
  point(8, 8),
  point(2, 8),
];

/** Опорные точки вложенного C-блоба 4…8 (центр 6,6): площадь 328/15. */
export const BLOB_INNER: readonly ScenePoint[] = [
  point(4, 4),
  point(8, 4),
  point(8, 8),
  point(4, 8),
];

export interface CubicPathOptions {
  role?: ScenePrimitiveRole;
  label?: string;
  opacity?: number;
  dash?: boolean;
  dashSpacing?: number;
}

/** Замкнутый Catmull-Rom `path` из опорных точек — заливка со строгими C. */
export function cubicPath(
  points: readonly ScenePoint[],
  options: CubicPathOptions = {},
): ScenePathPrimitive {
  const created = makePath(GRID, [...points], {
    role: options.role ?? 'water',
    closed: true,
    ...(options.opacity === undefined ? {} : { opacity: options.opacity }),
    ...(options.label === undefined ? {} : { label: options.label }),
  });
  return {
    ...created,
    ...(options.dash === undefined ? {} : { dash: options.dash }),
    ...(options.dashSpacing === undefined
      ? {}
      : { dashSpacing: options.dashSpacing }),
  };
}

/**
 * Замкнутый смешанный контур C+A+L: нижняя сторона 6×6, справа полукруг
 * r=3 (A) и прямая верхняя сторона (C с коллинеарными контролами). Площадь
 * 36 + 4.5π; в результате Boolean должны остаться все три вида сегментов.
 */
export function mixedCurvePath(
  options: { role?: ScenePrimitiveRole; label?: string } = {},
): ScenePathPrimitive {
  const contour: ScenePathContour = {
    closed: true,
    start: point(2, 2),
    segments: [
      { type: 'C', c1x: 4, c1y: 2, c2x: 6, c2y: 2, x: 8, y: 2 },
      {
        type: 'A',
        rx: 3,
        ry: 3,
        rotation: 0,
        largeArc: false,
        sweep: true,
        x: 8,
        y: 8,
      },
      { type: 'L', x: 2, y: 8 },
    ],
  };
  return path([contour], {
    role: options.role ?? 'water',
    ...(options.label === undefined ? {} : { label: options.label }),
  });
}

/**
 * Квадрат 5…15 с кругом 6…14 строго внутри: круг не касается границ, поэтому
 * вычитание круга из квадрата даёт дырку с дугами, а обратное — пусто.
 */
export function squareWithCircle(): {
  source: SceneRecord;
  square: SceneShapePrimitive;
  circle: SceneShapePrimitive;
} {
  const square = rect(5, 1, 10, 10, 'floor');
  const circle = makeEllipse(GRID, { x: 6, y: 2 }, { x: 14, y: 10 }, 'water')!;
  return {
    source: addPrimitive(addPrimitive(scene(), square), circle),
    square,
    circle,
  };
}

/** Площадь заливки любого замкнутого примитива (evenodd) по ядру S0. */
export function shapeArea(primitive: ScenePrimitive): number {
  const region = toCurveRegion(primitive);
  if (!region) throw new Error('expected closed shape');
  const result = booleanCurved('union', region, { contours: [] });
  if (!result.ok) throw new Error(`booleanCurved: ${result.reason}`);
  return result.area;
}

/** Суммарная площадь всех фигур сцены результата. */
export function totalShapeArea(record: SceneRecord): number {
  return record.primitives.reduce(
    (sum, primitive) => sum + shapeArea(primitive),
    0,
  );
}

/**
 * Есть ли в результате строгая дуга: `arc`/`ellipse` или `A`-сегмент `path`.
 * Так тесты отличают точный результат от 32-угольной/хордовой подмены.
 */
export function hasArcGeometry(primitive: ScenePrimitive): boolean {
  if (primitive.kind === 'arc' || primitive.kind === 'ellipse') return true;
  if (primitive.kind !== 'path') return false;
  return primitive.contours.some((contour) =>
    contour.segments.some((segment) => segment.type === 'A'),
  );
}

/** Есть ли в результате строгая кубика: `C`-сегмент `path`. */
export function hasCubicGeometry(primitive: ScenePrimitive): boolean {
  if (primitive.kind !== 'path') return false;
  return primitive.contours.some((contour) =>
    contour.segments.some((segment) => segment.type === 'C'),
  );
}

/** Типы сегментов `path` по порядку контуров: для проверки strict L/A/C. */
export function pathSegmentTypes(
  primitive: ScenePrimitive,
): ScenePathSegment['type'][] {
  if (primitive.kind !== 'path') return [];
  return primitive.contours.flatMap((contour) =>
    contour.segments.map((segment) => segment.type),
  );
}

/**
 * Точная площадь замкнутой фигуры по формуле Грина из её сегментов (L/A/C).
 * Независимый от булева конвейера оракул: в отличие от `shapeArea` не
 * запускает `booleanCurved`, поэтому годится для C-результатов.
 */
export function exactShapeArea(primitive: ScenePrimitive): number {
  const contours = toCurveContours(primitive).filter(
    (contour) => contour.closed,
  );
  if (contours.length === 0) return 0;
  const magnitudes = contours.map((contour) =>
    Math.abs(curveLoopSignedArea(contour.segments)),
  );
  return (
    magnitudes[0] - magnitudes.slice(1).reduce((sum, value) => sum + value, 0)
  );
}

/** Суммарная точная площадь всех фигур сцены результата. */
export function totalExactArea(record: SceneRecord): number {
  return record.primitives.reduce(
    (sum, primitive) => sum + exactShapeArea(primitive),
    0,
  );
}

/** `path` результата: evenodd, все контуры замкнуты, сегментов ≥2. */
export function expectClosedPath(
  primitive: ScenePrimitive,
): ScenePathPrimitive {
  expect(primitive.kind).toBe('path');
  if (primitive.kind !== 'path') throw new Error('expected path');
  expect(primitive.fillRule).toBe('evenodd');
  expect(primitive.contours.length).toBeGreaterThan(0);
  for (const contour of primitive.contours) {
    expect(contour.closed).toBe(true);
    expect(contour.segments.length).toBeGreaterThanOrEqual(2);
  }
  return primitive;
}

/** Единственный `path` результата, прошедший `expectClosedPath`. */
export function singleClosedPath(record: SceneRecord): ScenePathPrimitive {
  const parts = paths(record);
  expect(parts).toHaveLength(1);
  return expectClosedPath(parts[0]);
}
