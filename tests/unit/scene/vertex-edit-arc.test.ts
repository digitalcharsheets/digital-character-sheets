import { describe, expect, it } from 'vitest';

import {
  describeVertexHandles,
  moveVertexHandle,
  primitiveBounds,
  primitiveMoveBounds,
  VERTEX_ARC_MIN_RADIUS,
  type SceneArcPrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { sceneWith } from '@tests/support/curve-ops-shapes';
import { arcPrimitive } from '@tests/support/scene-affine-fixtures';
import {
  expectPointClose,
  expectStrictVertexScene,
  handleOf,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * `arc` в vertex editing, часть 1: дескриптор ручек (центр, радиусы по
 * локальным осям, концы) и перетаскивание центра/радиусов с клэмпом полного
 * эллипса в сетку. Углы/нормализация/`closed`/`matrix` — в
 * `vertex-edit-arc-angles.test.ts`.
 */

function arcOf(record: SceneRecord, id: string): SceneArcPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'arc') throw new Error('expected arc');
  return primitive;
}

function worldPoint(
  angleDegrees: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) {
  const angle = (angleDegrees * Math.PI) / 180;
  return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
}

describe('дескриптор arc: центр, радиусы, концы', () => {
  it('отдаёт пять ручек в локальных и мировых координатах', () => {
    const shape = arcPrimitive();
    const set = describeVertexHandles(shape);
    expect(set.kind).toBe('arc');
    expect(set.editable).toBe(true);
    expect(set.handles.map((handle) => handle.id)).toEqual([
      'arc:center',
      'arc:rx',
      'arc:ry',
      'arc:start',
      'arc:end',
    ]);
    expect(handleOf(set, 'arc:center')).toMatchObject({
      kind: 'arc-center',
      local: { x: 8, y: 8 },
      world: { x: 8, y: 8 },
    });
    const rx = handleOf(set, 'arc:rx');
    expect(rx).toMatchObject({
      kind: 'arc-radius',
      axis: 'rx',
      radius: 4,
      local: { x: 12, y: 8 },
    });
    expect(rx.guide).toEqual({ from: { x: 8, y: 8 }, to: { x: 12, y: 8 } });
    const ry = handleOf(set, 'arc:ry');
    expect(ry).toMatchObject({
      kind: 'arc-radius',
      axis: 'ry',
      radius: 2,
      local: { x: 8, y: 10 },
    });
    expect(ry.guide).toEqual({ from: { x: 8, y: 8 }, to: { x: 8, y: 10 } });
    const start = handleOf(set, 'arc:start');
    expect(start.kind).toBe('arc-start');
    expect(start.angle).toBe(30);
    expectPointClose(start.local, worldPoint(30, 8, 8, 4, 2));
    expectPointClose(start.world, start.local);
    expect(start.guide?.to).toEqual(start.world);
    const end = handleOf(set, 'arc:end');
    expect(end.kind).toBe('arc-end');
    expect(end.angle).toBe(200);
    expectPointClose(end.local, worldPoint(200, 8, 8, 4, 2));
    expect(set.bounds).toEqual(primitiveBounds(shape));
    expect(set.pathArcs).toEqual([]);
  });
});

describe('центр и радиусы: off-grid, клэмп полного эллипса в сетку', () => {
  it('центр двигается свободно и клэмпится так, чтобы полный эллипс остался в сетке', () => {
    const shape = arcPrimitive();
    const source = sceneWith(shape);
    const moved = moveVertexHandle(source, shape.id, 'arc:center', {
      x: 10.3,
      y: 7.2,
    });
    const result = arcOf(moved, shape.id);
    expect(result).toMatchObject({
      cx: 10.3,
      cy: 7.2,
      rx: 4,
      ry: 2,
      start: 30,
      end: 200,
      closed: false,
      width: 0.5,
    });
    expect(shape).toMatchObject({ cx: 8, cy: 8 });
    expect(moved.rev).toBe(source.rev);
    expectStrictVertexScene(moved);

    const clamped = moveVertexHandle(source, shape.id, 'arc:center', {
      x: 23,
      y: 15,
    });
    const clampedArc = arcOf(clamped, shape.id);
    // cx ≤ cols − rx = 20, cy ≤ rows − ry = 14.
    expect(clampedArc).toMatchObject({ cx: 20, cy: 14 });
    // Полный эллипс (move bounds) упирается ровно в правый/нижний край.
    const full = primitiveMoveBounds(clampedArc);
    expect(full.x).toBe(16);
    expect(full.x + full.w).toBe(24);
    expect(full.y).toBe(12);
    expect(full.y + full.h).toBe(16);
    expect(primitiveBounds(clampedArc).x).toBeGreaterThanOrEqual(0);
    expect(
      primitiveBounds(clampedArc).x + primitiveBounds(clampedArc).w,
    ).toBeLessThanOrEqual(24);
    expectStrictVertexScene(clamped);

    expect(
      moveVertexHandle(source, shape.id, 'arc:center', { x: 8, y: 8 }),
    ).toBe(source);
  });

  it('rx/ry тянутся по локальным осям, клэмпятся к сетке и минимуму; форма не теряется', () => {
    const shape = arcPrimitive();
    const source = sceneWith(shape);
    const wider = moveVertexHandle(source, shape.id, 'arc:rx', {
      x: 13.5,
      y: 8,
    });
    expect(arcOf(wider, shape.id)).toMatchObject({
      cx: 8,
      cy: 8,
      rx: 5.5,
      ry: 2,
      start: 30,
      end: 200,
      width: 0.5,
    });
    expectStrictVertexScene(wider);

    // maxRx = min(cx; cols − cx) = 8: полный эллипс 0…16 остаётся в сетке.
    const maxed = moveVertexHandle(source, shape.id, 'arc:rx', {
      x: 23,
      y: 8,
    });
    expect(arcOf(maxed, shape.id)).toMatchObject({ rx: 8, cx: 8 });
    expectStrictVertexScene(maxed);

    // Указатель на центре/левее — радиус не меньше половины клетки.
    const tiny = moveVertexHandle(source, shape.id, 'arc:rx', {
      x: 8,
      y: 8,
    });
    expect(arcOf(tiny, shape.id)).toMatchObject({ rx: VERTEX_ARC_MIN_RADIUS });
    expectStrictVertexScene(tiny);

    const taller = moveVertexHandle(source, shape.id, 'arc:ry', {
      x: 8,
      y: 11.5,
    });
    expect(arcOf(taller, shape.id)).toMatchObject({ rx: 4, ry: 3.5 });
    expectStrictVertexScene(taller);

    // maxRy = min(cy; rows − cy) = 8.
    const maxedY = moveVertexHandle(source, shape.id, 'arc:ry', {
      x: 8,
      y: 16,
    });
    expect(arcOf(maxedY, shape.id)).toMatchObject({ ry: 8, cy: 8 });
    expectStrictVertexScene(maxedY);
  });

  it('радиус не выходит за сетку из-за центра у края: клэмп, а не ошибка', () => {
    const edge = arcPrimitive({
      cx: 2,
      cy: 8,
      rx: 2,
      ry: 2,
      start: 0,
      end: 90,
      closed: false,
      width: undefined,
    });
    const source = sceneWith(edge);
    // maxRx = min(cx=2; 24−2) = 2 — радиус уже максимальный, рост невозможен.
    expect(moveVertexHandle(source, edge.id, 'arc:rx', { x: 10, y: 8 })).toBe(
      source,
    );
    // Уменьшить до нуля нельзя — минимум половина клетки.
    const shrunk = moveVertexHandle(source, edge.id, 'arc:rx', {
      x: 2,
      y: 8,
    });
    expect(arcOf(shrunk, edge.id)).toMatchObject({ rx: VERTEX_ARC_MIN_RADIUS });
    expectStrictVertexScene(shrunk);
  });
});
