import { describe, expect, it } from 'vitest';

import {
  addVertexAt,
  deleteVertexHandle,
  describeVertexHandles,
  isClosedPrimitive,
  moveVertexHandle,
  primitiveBounds,
  primitiveContainsPoint,
  scenePointCount,
  subtractFromPrimitives,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  point,
  rect,
  ringWithHole,
  sceneWith,
} from '@tests/support/curve-ops-shapes';
import { arcPrimitive } from '@tests/support/scene-affine-fixtures';
import {
  circlePath,
  line,
  pathPrimitive,
} from '@tests/support/scene-knife-curves';
import {
  expectStrictVertexScene,
  handleOf,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * Лимиты и строгость vertex editing: кольцо polygon ≤ 64, бюджет точек сцены
 * ≤ 600, сегменты `path` ≤ 256; bounds/contains обновлённой геометрии;
 * CSG-результаты (`polygon` с дырками, `path` из дуг) редактируются как
 * обычная геометрия и остаются пригодными для strict и следующего CSG.
 */

type PolygonPrimitive = Extract<ScenePrimitive, { kind: 'polygon' }>;

function snake(count: number, modulo: number): ScenePoint[] {
  return Array.from({ length: count }, (_, index) =>
    point(1 + (index % modulo), 1 + Math.floor(index / modulo)),
  );
}

function zigzag(segmentCount: number): ScenePathPrimitive {
  const ends = Array.from({ length: segmentCount }, (_, index) =>
    index % 2 === 0 ? line(2, 1) : line(1, 1),
  );
  return pathPrimitive('sp_0000000099', [
    { closed: false, start: point(1, 1), segments: ends },
  ]);
}

function polygonWithId(id: string, points: ScenePoint[]): PolygonPrimitive {
  return {
    id,
    kind: 'polygon',
    role: 'floor',
    opacity: 1,
    points: points.map((item) => ({ ...item })),
  };
}

function createdOf(
  before: SceneRecord,
  after: SceneRecord,
): ScenePrimitive | undefined {
  const known = new Set(before.primitives.map((item) => item.id));
  return after.primitives.find((item) => !known.has(item.id));
}

describe('лимиты вершин и бюджета', () => {
  it('кольцо polygon: 64 вершины — предел; удаление освобождает место', () => {
    const shape = polygonWithId('sp_0000000050', snake(64, 8));
    const source = sceneWith(shape);
    expect(scenePointCount(source)).toBe(64);
    // Клик по ребру (1;1)–(2;1) дал бы 65-ю вершину — отказ.
    expect(addVertexAt(source, shape.id, { x: 1.5, y: 1.1 })).toBe(source);

    const shortened = deleteVertexHandle(source, shape.id, 'poly:0:0');
    const after = primitiveOf(shortened, shape.id);
    expect(after.kind === 'polygon' && after.points).toHaveLength(63);
    expectStrictVertexScene(shortened);
    // Теперь место есть: (2;1)–(3;1) → 64 вершины, strict.
    const added = addVertexAt(shortened, shape.id, { x: 2.5, y: 1.1 });
    const addedShape = primitiveOf(added, shape.id);
    expect(addedShape.kind === 'polygon' && addedShape.points).toHaveLength(64);
    expectStrictVertexScene(added);
    // Снова 64 — следующее добавление отклоняется.
    expect(addVertexAt(added, shape.id, { x: 3.5, y: 1.1 })).toBe(added);
  });

  it('бюджет сцены 600 точек: polygon-добавление не выводит сцену за лимит', () => {
    const primitives = Array.from({ length: 10 }, (_, index) =>
      polygonWithId(`sp_${String(index).padStart(10, '0')}`, snake(60, 6)),
    );
    const source = sceneWith(...primitives);
    expect(scenePointCount(source)).toBe(600);
    expect(addVertexAt(source, primitives[0].id, { x: 1.5, y: 1.1 })).toBe(
      source,
    );
    // Удаление вершины освобождает бюджет, и добавление снова проходит.
    const freed = deleteVertexHandle(source, primitives[0].id, 'poly:0:0');
    expect(scenePointCount(freed)).toBe(599);
    // После удаления (1;1) первое ребро — (2;1)–(3;1): клик в его середину.
    const added = addVertexAt(freed, primitives[0].id, { x: 2.5, y: 1.1 });
    expect(scenePointCount(added)).toBe(600);
    expectStrictVertexScene(added);
  });

  it('бюджет сцены: добавление якоря path при 600 точках отклоняется', () => {
    const polygons = Array.from({ length: 9 }, (_, index) =>
      polygonWithId(`sp_${String(index).padStart(10, '0')}`, snake(60, 6)),
    );
    const curve = zigzag(59);
    const source = sceneWith(...polygons, curve);
    expect(scenePointCount(source)).toBe(600);
    expect(addVertexAt(source, curve.id, { x: 1.5, y: 1.1 })).toBe(source);
  });

  it('path: 256 сегментов — предел; 257-й отклоняется, удаление освобождает', () => {
    const curve = zigzag(255);
    const source = sceneWith(curve);
    expect(scenePointCount(source)).toBe(256);
    const added = addVertexAt(source, curve.id, { x: 1.5, y: 1.1 });
    expect(added).not.toBe(source);
    const path = primitiveOf(added, curve.id);
    expect(path.kind === 'path' && path.contours[0].segments).toHaveLength(256);
    expectStrictVertexScene(added);
    // Второе добавление дало бы 257 сегментов — strict-предел, отказ.
    expect(addVertexAt(added, curve.id, { x: 1.5, y: 1.1 })).toBe(added);

    const removed = deleteVertexHandle(added, curve.id, 'path:0:anchor:1');
    const shortened = primitiveOf(removed, curve.id);
    expect(
      shortened.kind === 'path' && shortened.contours[0].segments,
    ).toHaveLength(255);
    expectStrictVertexScene(removed);
    const reAdded = addVertexAt(removed, curve.id, { x: 1.5, y: 1.1 });
    const reAddedPath = primitiveOf(reAdded, curve.id);
    expect(
      reAddedPath.kind === 'path' && reAddedPath.contours[0].segments,
    ).toHaveLength(256);
    expectStrictVertexScene(reAdded);
  });
});

describe('bounds/contains обновлённой геометрии', () => {
  it('path: перенос якоря меняет габариты и попадание', () => {
    const shape = pathPrimitive('sp_0000000060', [
      { closed: false, start: point(2, 4), segments: [line(8, 4)] },
    ]);
    const source = sceneWith(shape);
    expect(primitiveBounds(shape)).toEqual({ x: 2, y: 4, w: 6, h: 0 });
    const moved = moveVertexHandle(source, shape.id, 'path:0:anchor:1', {
      x: 8,
      y: 8,
    });
    const result = primitiveOf(moved, shape.id);
    expect(primitiveBounds(result)).toEqual({ x: 2, y: 4, w: 6, h: 4 });
    expect(primitiveContainsPoint(result, point(5, 6))).toBe(true);
    expect(primitiveContainsPoint(shape, point(5, 6))).toBe(false);
    expect(primitiveContainsPoint(result, point(5, 4))).toBe(false);
    expectStrictVertexScene(moved);
    // Попадание в новую ручку: мировая позиция якоря обновилась.
    expect(
      handleOf(describeVertexHandles(result), 'path:0:anchor:1').world,
    ).toEqual(point(8, 8));
  });

  it('arc: смена радиуса меняет габариты и попадание на дугу', () => {
    const shape = arcPrimitive({
      cx: 10,
      cy: 10,
      rx: 4,
      ry: 2,
      start: 0,
      end: 90,
      closed: false,
    });
    delete shape.width;
    const source = sceneWith(shape);
    expect(primitiveBounds(shape)).toEqual({ x: 10, y: 10, w: 4, h: 2 });
    const moved = moveVertexHandle(source, shape.id, 'arc:rx', {
      x: 16,
      y: 10,
    });
    const result = primitiveOf(moved, shape.id);
    expect(primitiveBounds(result)).toEqual({ x: 10, y: 10, w: 6, h: 2 });
    expect(primitiveContainsPoint(result, point(16, 10))).toBe(true);
    expect(primitiveContainsPoint(result, point(15.2, 10))).toBe(false);
    expect(primitiveContainsPoint(shape, point(16, 10))).toBe(false);
    expectStrictVertexScene(moved);
  });
});

describe('CSG-результаты редактируются как обычная геометрия', () => {
  it('polygon с дырками: вершина дырки двигается, strict и следующий CSG проходят', () => {
    const base = ringWithHole();
    const clip = rect(9, 2, 3, 2);
    const source = sceneWith(base, clip);
    const csg = subtractFromPrimitives(source, base.id, [base.id, clip.id]);
    expect(csg).not.toBeNull();
    if (!csg) return;
    const created = createdOf(source, csg);
    expect(created).toBeDefined();
    if (!created) return;
    expect(created.kind).toBe('polygon');
    const set = describeVertexHandles(created);
    expect(set.editable).toBe(true);
    const holeHandle = set.handles.find(
      (handle) => handle.ring === 1 && handle.index === 0,
    );
    expect(holeHandle).toBeDefined();
    if (!holeHandle) return;
    const edited = moveVertexHandle(csg, created.id, holeHandle.id, {
      x: 4.6,
      y: 3.4,
    });
    expect(edited).not.toBe(csg);
    const editedShape = primitiveOf(edited, created.id);
    expect(
      editedShape.kind === 'polygon' && editedShape.holes?.[0]?.[0],
    ).toEqual(point(4.5, 3.5));
    expect(isClosedPrimitive(editedShape)).toBe(true);
    expectStrictVertexScene(edited);

    // Редактированный CSG-результат снова участвует в вычитании.
    const nextClip = rect(4, 4, 1, 1);
    const nextSource = sceneWith(editedShape, nextClip);
    const nextCsg = subtractFromPrimitives(nextSource, editedShape.id, [
      editedShape.id,
      nextClip.id,
    ]);
    expect(nextCsg).not.toBeNull();
    if (nextCsg) expectStrictVertexScene(nextCsg);
  });

  it('CSG-результат path из строгих дуг: ручки, перенос якоря, strict и CSG повторно', () => {
    const circle = circlePath('sp_0000000070', 8, 8, 4);
    const clip = rect(6, 6, 4, 2);
    const source = sceneWith(circle, clip);
    const csg = subtractFromPrimitives(source, circle.id, [circle.id, clip.id]);
    expect(csg).not.toBeNull();
    if (!csg) return;
    const created = createdOf(source, csg);
    expect(created).toBeDefined();
    if (!created) return;
    expect(['path', 'arc']).toContain(created.kind);
    const set = describeVertexHandles(created);
    expect(set.editable).toBe(true);
    expect(set.handles.length).toBeGreaterThan(0);
    const anchor = set.handles.find((handle) => handle.kind === 'anchor');
    expect(anchor).toBeDefined();
    if (!anchor) return;
    const edited = moveVertexHandle(csg, created.id, anchor.id, {
      x: anchor.world.x + 0.4,
      y: anchor.world.y + 0.3,
    });
    expect(edited).not.toBe(csg);
    const editedShape = primitiveOf(edited, created.id);
    expect(editedShape.kind).toBe(created.kind);
    expectStrictVertexScene(edited);
    expect(
      handleOf(describeVertexHandles(editedShape), anchor.id).world,
    ).toBeDefined();

    // Повторный CSG по редактированному результату не ломается.
    const againClip = rect(10, 3, 2, 2);
    const againSource = sceneWith(editedShape, againClip);
    const again = subtractFromPrimitives(againSource, editedShape.id, [
      editedShape.id,
      againClip.id,
    ]);
    expect(again).not.toBeNull();
    if (again) expectStrictVertexScene(again);
  });
});
