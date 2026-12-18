import { expect } from 'vitest';

import {
  addPrimitive,
  makePolygon,
  makeRect,
  type SceneArcPrimitive,
  type SceneMatrix,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: SCENE TRANSFORM TEST HELPERS ───────────────────────────────
 * Общая обвязка тестов `scene-transform-*`: id, прямоугольник/полигон/дуга,
 * сцена из примитивов, выборка, поиск примитива и сверка матриц/точек с
 * допуском 1e-6. Вынесено в support, чтобы тестовые файлы не дублировали
 * фикстуры (dedupe) и оставались в бюджете строк.
 */

export const TRANSFORM_GRID = TEST_SCENE_GRID;

export const A = 'sp_AAAAAAAAAA';
export const B = 'sp_BBBBBBBBBB';
export const C = 'sp_CCCCCCCCCC';
export const D = 'sp_DDDDDDDDDD';
export const LABEL = 'sp_EEEEEEEEEE';
export const TOKEN = 'tk_AAAAAAAAAA';

export function rect(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  matrix?: SceneMatrix,
): ScenePrimitive {
  const shape = makeRect(
    TRANSFORM_GRID,
    { x, y },
    { x: x + w, y: y + h },
    'floor',
  )!;
  return matrix ? { ...shape, id, matrix } : { ...shape, id };
}

export function polygon(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
): ScenePrimitive {
  const shape = makePolygon(
    [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    'floor',
  );
  return { ...shape, id };
}

export function arc(
  id: string,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start = 0,
  end = 180,
): SceneArcPrimitive {
  return {
    id,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx,
    cy,
    rx,
    ry,
    start,
    end,
    closed: false,
    width: 0.24,
  };
}

export function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  return primitives.reduce(
    (scene, primitive) => addPrimitive(scene, primitive),
    makeTestScene(),
  );
}

export const select = (...ids: string[]): SceneSelection => ({
  kind: 'primitive',
  ids,
});

export function primitiveOf(scene: SceneRecord, id: string): ScenePrimitive {
  const found = scene.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`missing primitive ${id}`);
  return found;
}

export function groupOf(scene: SceneRecord, id: string): string | undefined {
  return primitiveOf(scene, id).groupId;
}

export function expectPoint(point: ScenePoint, x: number, y: number): void {
  expect(point.x).toBeCloseTo(x, 6);
  expect(point.y).toBeCloseTo(y, 6);
}

export function expectMatrix(
  matrix: SceneMatrix | undefined,
  expected: readonly number[],
): void {
  expect(matrix).toBeDefined();
  matrix!.forEach((value, index) => {
    expect(value).toBeCloseTo(expected[index], 6);
  });
}
