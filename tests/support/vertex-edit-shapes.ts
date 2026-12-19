import { expect } from 'vitest';

import {
  parseScenePatch,
  parseSceneValue,
  type SceneArcPrimitive,
  type SceneMatrix,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type VertexHandle,
  type VertexHandleSet,
} from '@/lib/scene';

import { pathPrimitive } from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: VERTEX EDIT TEST SHAPES ────────────────────────────────────
 * Общие проверки тестов `vertex-edit*`: строгий PATCH/разбор результата
 * (включая legacy-допуск для off-grid полигонов) и поиск ручки по id.
 * Фигуры и матрицы переиспользуются из `scene-affine-fixtures` /
 * `curve-ops-shapes`, чтобы тесты не дублировали boilerplate (`dedupe:check`).
 */

/** Сцена проходит строгий PATCH; с `legacy` — и полный разбор с тем же допуском. */
export function expectStrictVertexScene(
  record: SceneRecord,
  legacy?: SceneRecord,
): void {
  const options = legacy ? { legacy } : {};
  expect(() =>
    parseScenePatch({ primitives: record.primitives }, record.grid, options),
  ).not.toThrow();
  expect(() => parseSceneValue(record, null, false, options)).not.toThrow();
}

/** Ручка по id; отсутствие — ошибка теста, а не тихий пропуск. */
export function handleOf(set: VertexHandleSet, id: string): VertexHandle {
  const handle = set.handles.find((item) => item.id === id);
  if (!handle) {
    throw new Error(
      `handle ${id} not found: ${set.handles.map((item) => item.id).join(', ')}`,
    );
  }
  return handle;
}

/** Координаты точки с допуском 1e-9: геометрия `path`/`arc` дробная. */
export function expectPointClose(
  actual: ScenePoint,
  expected: ScenePoint,
  digits = 9,
): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

/** Примитив сцены по id; отсутствие — ошибка теста. */
export function primitiveOf(record: SceneRecord, id: string): ScenePrimitive {
  const found = record.primitives.find((item) => item.id === id);
  if (!found) throw new Error(`primitive ${id} not found`);
  return found;
}

/** `path`-примитив сцены по id; отсутствие/другой вид — ошибка теста. */
export function pathOf(record: SceneRecord, id: string): ScenePathPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'path') throw new Error('expected path');
  return primitive;
}

/** Открытый/замкнутый `path` из одного контура для тестов добавления. */
export function openPath(
  id: string,
  start: ScenePoint,
  segments: ScenePathSegment[],
  closed = false,
): ScenePathPrimitive {
  return pathPrimitive(id, [{ closed, start, segments }], { role: 'water' });
}

/** `arc`-примитив сцены по id; отсутствие/другой вид — ошибка теста. */
export function arcOf(record: SceneRecord, id: string): SceneArcPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'arc') throw new Error('expected arc');
  return primitive;
}

/** Точка на эллипсе дуги по углу в градусах (локальные координаты). */
export function worldPoint(
  angleDegrees: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): ScenePoint {
  const angle = (angleDegrees * Math.PI) / 180;
  return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
}

/** Точка локальной системы, переведённая в мир матрицей v8. */
export function matrixWorld(
  matrix: SceneMatrix,
): (x: number, y: number) => ScenePoint {
  const [a, b, c, d, e, f] = matrix;
  return (x, y) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
}
