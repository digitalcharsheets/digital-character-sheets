import {
  addPrimitive,
  booleanCurved,
  makeEllipse,
  toCurveRegion,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { rect } from './curve-ops-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from './scene-fixtures';

/**
 * ─── LANDMARK: BOOLEAN RESULT SHAPES ──────────────────────────────────────
 * Общие фикстуры и проверки результата точного Boolean для старых
 * `scene-boolean*` тестов: квадрат с кругом внутри, площадь замкнутой фигуры
 * любого вида (`polygon`, `arc`, `ellipse`, `path`) по ядру кривых и признак
 * строгой дуги. Только тесты; отдельный файл, чтобы не пересекаться с
 * фикстурами CSG-корпуса.
 */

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
