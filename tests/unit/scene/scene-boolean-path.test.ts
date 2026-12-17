import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  canBoolean,
  groupPrimitives,
  isClosedPrimitive,
  makePath,
  makeRect,
  mergePrimitives,
  parseSceneValue,
  subtractFromPrimitives,
  subtractPrimitives,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Булевы операции с замкнутой кривой: `primitivePolygon` берёт её сэмплы,
 * `canBoolean`/merge/subtract принимают наравне с полигонами, результат —
 * обычный polygon. Открытая кривая и полилиния не участвуют.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });

const PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(2, 2), point(8, 2), point(8, 8), point(2, 8)], {
    role: 'water',
    closed: true,
    label: 'Озеро',
  }),
  dash: true,
};
const RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(5, 5), point(11, 11), 'hazard')!,
  id: 'sp_0000000001',
};

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

/** Только полигоны результата: у них есть `points`/`holes`. */
type PolygonPrimitive = Extract<SceneShapePrimitive, { kind: 'polygon' }>;

function polygons(record: SceneRecord): PolygonPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is PolygonPrimitive => primitive.kind === 'polygon',
  );
}

describe('булевы операции: замкнутая кривая', () => {
  it('isClosedPrimitive и canBoolean понимают closed path, но не open', () => {
    const open = makePath(GRID, [point(1, 1), point(5, 5)], {
      role: 'wall',
      closed: false,
    });
    expect(isClosedPrimitive(PATH)).toBe(true);
    expect(isClosedPrimitive(open)).toBe(false);
    expect(
      isClosedPrimitive({
        id: 'sp_0000000002',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [point(1, 1), point(5, 5)],
      }),
    ).toBe(false);
    expect(canBoolean(sceneWith(PATH, RECT), [PATH.id, RECT.id])).toBe(true);
    expect(canBoolean(sceneWith(PATH, open), [PATH.id, open.id])).toBe(false);
    expect(canBoolean(sceneWith(PATH, RECT), [PATH.id])).toBe(false);
  });

  it('объединяет closed path с прямоугольником в polygon', () => {
    const source = sceneWith(PATH, RECT);
    const merged = mergePrimitives(source, [PATH.id, RECT.id])!;
    expect(merged).not.toBeNull();
    const result = polygons(merged);
    expect(result).toHaveLength(1);
    expect(merged.primitives).toHaveLength(1);
    // Стиль — с верхней фигуры (RECT), геометрия покрывает обе.
    expect(result[0]).toMatchObject({
      kind: 'polygon',
      role: 'hazard',
    });
    expect(result[0]).not.toHaveProperty('label');
    expect(result[0].id).not.toBe(PATH.id);
    expect(result[0].id).not.toBe(RECT.id);
    expect(result[0].points.length).toBeGreaterThanOrEqual(3);
    expect(() => parseSceneValue(merged, null, true)).not.toThrow();
  });

  it('объединяет две замкнутые кривые', () => {
    const second = makePath(
      GRID,
      [point(6, 6), point(12, 6), point(12, 12), point(6, 12)],
      { role: 'floor', closed: true },
    );
    const merged = mergePrimitives(sceneWith(PATH, second), [
      PATH.id,
      second.id,
    ])!;
    expect(polygons(merged)).toHaveLength(1);
    expect(() => parseSceneValue(merged, null, true)).not.toThrow();
  });

  it('вычитает closed path: стиль берётся с верхней фигуры, как у форм', () => {
    // База — нижняя кривая, вырезаем верхний прямоугольник: стиль верхнего.
    const basePath = subtractPrimitives(sceneWith(PATH, RECT), [
      PATH.id,
      RECT.id,
    ])!;
    const left = polygons(basePath);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ role: 'hazard' });
    expect(left[0].label).toBeUndefined();
    // База — прямоугольник, вырезаем кривую: стиль верхней (кривой).
    const baseRect = subtractFromPrimitives(sceneWith(RECT, PATH), RECT.id, [
      PATH.id,
      RECT.id,
    ])!;
    const right = polygons(baseRect);
    expect(right).toHaveLength(1);
    expect(right[0]).toMatchObject({
      role: 'water',
      label: 'Озеро',
      dash: true,
    });
    expect(() => parseSceneValue(basePath, null, true)).not.toThrow();
    expect(() => parseSceneValue(baseRect, null, true)).not.toThrow();
  });

  it('subtractFromPrimitives принимает closed path как явную базу', () => {
    // Кривая — верхняя в сцене, поэтому её стиль и подпись сохраняются.
    const result = subtractFromPrimitives(sceneWith(RECT, PATH), PATH.id, [
      RECT.id,
      PATH.id,
    ])!;
    expect(result).not.toBeNull();
    const parts = polygons(result);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({
      role: 'water',
      label: 'Озеро',
      dash: true,
    });
    // Неверная база (открытая кривая) — null.
    const open = makePath(GRID, [point(1, 1), point(5, 5)], {
      role: 'wall',
      closed: false,
    });
    expect(
      subtractFromPrimitives(sceneWith(RECT, open), open.id, [
        RECT.id,
        open.id,
      ]),
    ).toBeNull();
  });

  it('открытая кривая не участвует в булевых операциях', () => {
    const open = makePath(GRID, [point(2, 2), point(8, 8)], {
      role: 'wall',
      closed: false,
    });
    const source = sceneWith(RECT, open);
    expect(mergePrimitives(source, [RECT.id, open.id])).toBeNull();
    expect(subtractPrimitives(source, [RECT.id, open.id])).toBeNull();
    expect(canBoolean(source, [RECT.id, open.id])).toBe(false);
  });

  it('группа операндов чистится после объединения', () => {
    let source = groupPrimitives(sceneWith(PATH, RECT), [PATH.id, RECT.id])!;
    source = mergePrimitives(source, [PATH.id, RECT.id])!;
    // Обе фигуры были в одной группе; результат один — группа растворяется.
    expect(
      source.primitives.every((primitive) => primitive.groupId === undefined),
    ).toBe(true);
  });
});
