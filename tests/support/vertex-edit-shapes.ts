import { expect } from 'vitest';

import {
  parseScenePatch,
  parseSceneValue,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type VertexHandle,
  type VertexHandleSet,
} from '@/lib/scene';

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
