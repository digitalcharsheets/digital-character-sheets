import { describe, expect, it } from 'vitest';

import {
  addVertexAt,
  describeVertexHandles,
  segmentPointAt,
  toCurveContours,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type SceneRecord,
} from '@/lib/scene';

import { sceneWith } from '@tests/support/curve-ops-shapes';
import { ROTATE_30 } from '@tests/support/scene-affine-fixtures';
import {
  arcSeg,
  cubic,
  line,
  pathPrimitive,
  point,
} from '@tests/support/scene-knife-curves';
import {
  expectPointClose,
  expectStrictVertexScene,
  handleOf,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * Добавление якоря `path`: разбиение `L` (проекция), `C` (де Кастело),
 * `A` (по углу), неявное замыкание, off-grid, `maxDistance` и `matrix`.
 * Удаление якорей и пары `c1/c2` — в `vertex-edit-path-delete.test.ts`.
 */

function pathOf(record: SceneRecord, id: string): ScenePathPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'path') throw new Error('expected path');
  return primitive;
}

function openPath(
  id: string,
  start: { x: number; y: number },
  segments: ScenePathSegment[],
  closed = false,
): ScenePathPrimitive {
  return pathPrimitive(id, [{ closed, start, segments }], { role: 'water' });
}

describe('добавление якоря на L и неявное замыкание', () => {
  it('L: якорь встаёт в проекцию указателя off-grid, отрезок делится на два', () => {
    const shape = openPath('sp_0000000020', point(2, 2), [
      line(8, 2),
      line(8, 8),
    ]);
    const source = sceneWith(shape);
    const added = addVertexAt(source, shape.id, { x: 5.2, y: 2.1 });
    expect(added).not.toBe(source);
    const result = pathOf(added, shape.id);
    expect(result.contours[0].segments).toHaveLength(3);
    const first = result.contours[0].segments[0];
    const second = result.contours[0].segments[1];
    expect(first.type).toBe('L');
    expect(second.type).toBe('L');
    expect(first.x).toBeCloseTo(5.2, 9);
    expect(first.y).toBeCloseTo(2, 9);
    expect(second).toMatchObject({ type: 'L', x: 8, y: 2 });
    expect(result.contours[0].segments[2]).toMatchObject({
      type: 'L',
      x: 8,
      y: 8,
    });
    expect(result.contours[0].start).toEqual(point(2, 2));
    expect(shape.contours[0].segments).toHaveLength(2);
    expectStrictVertexScene(added);
    // Новая ручка-якорь появилась между start и старым концом.
    expect(
      handleOf(describeVertexHandles(result), 'path:0:anchor:1').local,
    ).toEqual(point(5.2, 2));
    expect(result.contours[0].segments[0].x).toBeCloseTo(5.2, 9);
  });

  it('клик ровно в углу/конце сегмента и дальше maxDistance — no-op', () => {
    const shape = openPath('sp_0000000021', point(2, 2), [
      line(8, 2),
      line(8, 8),
    ]);
    const source = sceneWith(shape);
    expect(addVertexAt(source, shape.id, { x: 8, y: 2 })).toBe(source);
    expect(
      addVertexAt(source, shape.id, { x: 5, y: 2.05 }, { maxDistance: 1 }),
    ).not.toBe(source);
    expect(
      addVertexAt(source, shape.id, { x: 5, y: 4 }, { maxDistance: 0.1 }),
    ).toBe(source);
  });

  it('замкнутый контур без явного конца: новый L дописывается в конец цепочки', () => {
    const shape = pathPrimitive('sp_0000000022', [
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8)],
      },
    ]);
    const source = sceneWith(shape);
    const added = addVertexAt(source, shape.id, { x: 5, y: 5.2 });
    const result = pathOf(added, shape.id);
    expect(result.contours[0].closed).toBe(true);
    expect(result.contours[0].segments).toHaveLength(3);
    const appended = result.contours[0].segments[2];
    expect(appended.type).toBe('L');
    expect(appended.x).toBeCloseTo(5.1, 9);
    expect(appended.y).toBeCloseTo(5.1, 9);
    expect(
      handleOf(describeVertexHandles(result), 'path:0:anchor:3'),
    ).toBeDefined();
    expectStrictVertexScene(added);
    // Ровно в существующей вершине ничего не добавляется.
    expect(addVertexAt(source, shape.id, { x: 2, y: 2 })).toBe(source);
  });

  it('замкнутый контур с явным концом в start: замыкание не считается ребром для добавления', () => {
    const shape = pathPrimitive('sp_0000000023', [
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8), line(2, 8), line(2, 2)],
      },
    ]);
    const source = sceneWith(shape);
    const added = addVertexAt(source, shape.id, { x: 5, y: 2.1 });
    const result = pathOf(added, shape.id);
    expect(result.contours[0].segments).toHaveLength(5);
    expect(result.contours[0].segments[0]).toMatchObject({ type: 'L', y: 2 });
    expect(result.contours[0].segments[0].x).toBeCloseTo(5, 9);
    expect(result.contours[0].segments[4]).toMatchObject({
      type: 'L',
      x: 2,
      y: 2,
    });
    const set = describeVertexHandles(result);
    expect(handleOf(set, 'path:0:anchor:1').local).toEqual(point(5, 2));
    expect(handleOf(set, 'path:0:anchor:4').local).toEqual(point(2, 8));
    expectStrictVertexScene(added);
  });

  it('под matrix якорь добавляется в ближайший сегмент локальной геометрии', () => {
    const shape = {
      ...openPath('sp_0000000024', point(2, 2), [line(8, 2)]),
      matrix: ROTATE_30,
    };
    const source = sceneWith(shape);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = { x: a * 5 + c * 2.3 + e, y: b * 5 + d * 2.3 + f };
    const added = addVertexAt(source, shape.id, world);
    const result = pathOf(added, shape.id);
    expect(result.contours[0].segments).toHaveLength(2);
    const first = result.contours[0].segments[0];
    expect(first.type).toBe('L');
    expect(first.x).toBeCloseTo(5, 9);
    expect(first.y).toBeCloseTo(2, 9);
    expect(result.matrix).toEqual(ROTATE_30);
    expectStrictVertexScene(added);
  });
});

describe('добавление якоря на C (де Кастело) и A (по углу)', () => {
  it('C: разбиение де Кастело сохраняет форму, контрольные точки — из алгоритма', () => {
    const shape = openPath('sp_0000000025', point(2, 4), [
      cubic(2, 1, 8, 1, 8, 4),
    ]);
    const source = sceneWith(shape);
    const added = addVertexAt(source, shape.id, { x: 5, y: 1.75 });
    const result = pathOf(added, shape.id);
    expect(result.contours[0].segments).toHaveLength(2);
    const [left, right] = result.contours[0].segments;
    expect(left.type).toBe('C');
    expect(right.type).toBe('C');
    if (left.type !== 'C' || right.type !== 'C') return;
    expect(left.c1x).toBe(2);
    expect(left.c1y).toBeCloseTo(2.5, 5);
    expect(left.c2x).toBeCloseTo(3.5, 5);
    expect(left.c2y).toBeCloseTo(1.75, 5);
    expect(left.x).toBe(5);
    expect(left.y).toBe(1.75);
    expect(right.c1x).toBeCloseTo(6.5, 5);
    expect(right.c1y).toBeCloseTo(1.75, 5);
    expect(right.c2x).toBeCloseTo(8, 5);
    expect(right.c2y).toBeCloseTo(2.5, 5);
    expect(right.x).toBe(8);
    expect(right.y).toBe(4);
    // Форма сохранена: старые t=0.25/0.75 равны новым t=0.5 на половинках.
    const original = toCurveContours(shape)[0].segments[0];
    const parts = toCurveContours(result)[0].segments;
    expect(parts).toHaveLength(2);
    const oldQuarter = segmentPointAt(original, 0.25);
    const oldThreeQuarters = segmentPointAt(original, 0.75);
    const newHalfLeft = segmentPointAt(parts[0], 0.5);
    const newHalfRight = segmentPointAt(parts[1], 0.5);
    expectPointClose(newHalfLeft, oldQuarter, 5);
    expectPointClose(newHalfRight, oldThreeQuarters, 5);
    expectStrictVertexScene(added);
    const set = describeVertexHandles(result);
    expect(handleOf(set, 'path:0:anchor:1').local.x).toBeCloseTo(5, 9);
    expect(handleOf(set, 'path:0:control:1:c1').local.x).toBeCloseTo(6.5, 9);
    // Исходник не мутирован.
    expect(shape.contours[0].segments[0]).toEqual(cubic(2, 1, 8, 1, 8, 4));
  });

  it('A: якорь ставится по углу точки на эллипсе; вне дуги — no-op', () => {
    // Полуокружность start (2;4) → end (8;4), центр (5;4): sweep=true идёт
    // через верх (5;1).
    const shape = openPath('sp_0000000026', point(2, 4), [
      arcSeg(8, 4, { rx: 3, ry: 3, largeArc: false, sweep: true }),
    ]);
    const source = sceneWith(shape);
    const added = addVertexAt(source, shape.id, { x: 5, y: 1 });
    const result = pathOf(added, shape.id);
    expect(result.contours[0].segments).toHaveLength(2);
    const [left, right] = result.contours[0].segments;
    expect(left).toMatchObject({
      type: 'A',
      rx: 3,
      ry: 3,
      rotation: 0,
      largeArc: false,
      sweep: true,
    });
    expect(right).toMatchObject({
      type: 'A',
      rx: 3,
      ry: 3,
      rotation: 0,
      largeArc: false,
      sweep: true,
    });
    expect(left.x).toBeCloseTo(5, 9);
    expect(left.y).toBeCloseTo(1, 9);
    expect(right).toMatchObject({ x: 8, y: 4 });
    expectStrictVertexScene(added);
    // Точка на другой половине эллипса (угол вне sweep) — не якорь.
    expect(addVertexAt(source, shape.id, { x: 5, y: 7 })).toBe(source);
  });
});
