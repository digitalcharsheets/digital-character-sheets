import { describe, expect, it } from 'vitest';

import {
  describeVertexHandles,
  moveVertexHandle,
  primitiveBounds,
  setPathArcFlags,
  type ScenePathPrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { sceneWith } from '@tests/support/curve-ops-shapes';
import {
  pathPrimitive as affinePath,
  polylinePrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';
import {
  arcSeg,
  cubic,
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
 * `path` в vertex editing: дескриптор якорей и контрольных `C` с
 * направляющими, метаданные `A`, перетаскивание off-grid, обратный перевод
 * указателя под `matrix`, переключатели `largeArc`/`sweep` и strict-проверка
 * каждого результата.
 */

function curvePath(): ScenePathPrimitive {
  return pathPrimitive(
    'sp_0000000010',
    [
      {
        closed: false,
        start: point(2, 4),
        segments: [
          cubic(2, 2.5, 8, 2.5, 8, 4),
          arcSeg(14, 4, { rx: 3, ry: 3, sweep: true, largeArc: false }),
          { type: 'L', x: 16, y: 6 },
        ],
      },
    ],
    { role: 'water' },
  );
}

function pathOf(record: SceneRecord, id: string): ScenePathPrimitive {
  const primitive = primitiveOf(record, id);
  if (primitive.kind !== 'path') throw new Error('expected path');
  return primitive;
}

describe('дескриптор path: якоря, контрольные C, направляющие, A', () => {
  it('отдаёт якоря, c1/c2 с направляющими и метаданные A-сегмента', () => {
    const shape = curvePath();
    const set = describeVertexHandles(shape);
    expect(set.kind).toBe('path');
    expect(set.editable).toBe(true);
    expect(set.handles.map((handle) => handle.id)).toEqual([
      'path:0:anchor:0',
      'path:0:anchor:1',
      'path:0:anchor:2',
      'path:0:anchor:3',
      'path:0:control:0:c1',
      'path:0:control:0:c2',
    ]);
    expect(handleOf(set, 'path:0:anchor:2')).toMatchObject({
      kind: 'anchor',
      contour: 0,
      index: 2,
      local: { x: 14, y: 4 },
      world: { x: 14, y: 4 },
    });
    const c1 = handleOf(set, 'path:0:control:0:c1');
    expect(c1).toMatchObject({
      kind: 'control',
      contour: 0,
      segment: 0,
      control: 'c1',
      local: { x: 2, y: 2.5 },
    });
    expect(c1.guide).toEqual({
      from: { x: 2, y: 4 },
      to: { x: 2, y: 2.5 },
    });
    const c2 = handleOf(set, 'path:0:control:0:c2');
    expect(c2.guide).toEqual({
      from: { x: 8, y: 4 },
      to: { x: 8, y: 2.5 },
    });
    expect(set.pathArcs).toEqual([
      {
        contour: 0,
        segment: 1,
        rx: 3,
        ry: 3,
        rotation: 0,
        largeArc: false,
        sweep: true,
        startHandleId: 'path:0:anchor:1',
        endHandleId: 'path:0:anchor:2',
        localStart: { x: 8, y: 4 },
        localEnd: { x: 14, y: 4 },
        worldStart: { x: 8, y: 4 },
        worldEnd: { x: 14, y: 4 },
      },
    ]);
    expect(set.bounds).toEqual(primitiveBounds(shape));
  });

  it('замкнутый контур с явным концом в start не дублирует якорь', () => {
    const shape = pathPrimitive('sp_0000000011', [
      {
        closed: true,
        start: point(2, 2),
        segments: [
          { type: 'L', x: 8, y: 2 },
          { type: 'L', x: 8, y: 8 },
          { type: 'L', x: 2, y: 8 },
          { type: 'L', x: 2, y: 2 },
        ],
      },
    ]);
    const set = describeVertexHandles(shape);
    expect(set.handles.map((handle) => handle.id)).toEqual([
      'path:0:anchor:0',
      'path:0:anchor:1',
      'path:0:anchor:2',
      'path:0:anchor:3',
    ]);
    expect(handleOf(set, 'path:0:anchor:0').local).toEqual(point(2, 2));
  });
});

describe('перетаскивание якорей и контрольных точек', () => {
  it('якорь двигается off-grid, без snap; соседние сегменты следуют за ним', () => {
    const shape = curvePath();
    const source = sceneWith(shape);
    const moved = moveVertexHandle(source, shape.id, 'path:0:anchor:2', {
      x: 13.7,
      y: 4.3,
    });
    expect(moved).not.toBe(source);
    const result = pathOf(moved, shape.id);
    expect(result).not.toBe(shape);
    const changedArc = result.contours[0].segments[1];
    expect(changedArc).toMatchObject({
      type: 'A',
      rx: 3,
      ry: 3,
      rotation: 0,
      largeArc: false,
      sweep: true,
    });
    expect(changedArc.x).toBeCloseTo(13.7, 9);
    expect(changedArc.y).toBeCloseTo(4.3, 9);
    expect(result.contours[0].segments[2]).toMatchObject({
      type: 'L',
      x: 16,
      y: 6,
    });
    // C и его контрольные точки не тронуты; исходник не мутирован.
    expect(result.contours[0].segments[0]).toEqual(
      shape.contours[0].segments[0],
    );
    expect(shape.contours[0].segments[1]).toMatchObject({ x: 14, y: 4 });
    expectStrictVertexScene(moved);

    const startMoved = moveVertexHandle(source, shape.id, 'path:0:anchor:0', {
      x: 1.6,
      y: 4.4,
    });
    const startResult = pathOf(startMoved, shape.id);
    expectPointClose(startResult.contours[0].start, { x: 1.6, y: 4.4 });
    expect(startResult.contours[0].segments[0]).toEqual(
      shape.contours[0].segments[0],
    );
    expect(startResult.contours[0].segments[1]).toEqual(
      shape.contours[0].segments[1],
    );
    expectStrictVertexScene(startMoved);
  });

  it('контрольная точка C двигается off-grid и клэмпится в запас 2·max(cols, rows)', () => {
    const shape = curvePath();
    const source = sceneWith(shape);
    const moved = moveVertexHandle(source, shape.id, 'path:0:control:0:c1', {
      x: 2.4,
      y: 0.6,
    });
    const result = pathOf(moved, shape.id);
    const c1 = result.contours[0].segments[0];
    expect(c1).toMatchObject({ type: 'C', c1x: 2.4, c1y: 0.6 });
    expect(c1).toMatchObject({ c2x: 8, c2y: 2.5, x: 8, y: 4 });
    expect(result.contours[0].start).toEqual(point(2, 4));
    expectStrictVertexScene(moved);

    // Запас C: 2 × max(24, 16) = 48; указатель далеко за сеткой клэмпится.
    const clamped = moveVertexHandle(source, shape.id, 'path:0:control:0:c2', {
      x: 100,
      y: -100,
    });
    const clampedResult = pathOf(clamped, shape.id);
    expect(clampedResult.contours[0].segments[0]).toMatchObject({
      type: 'C',
      c2x: 72,
      c2y: -48,
    });
    expectStrictVertexScene(clamped);

    // Повтор в ту же точку — no-op.
    expect(
      moveVertexHandle(source, shape.id, 'path:0:control:0:c1', {
        x: 2,
        y: 2.5,
      }),
    ).toBe(source);
  });

  it('под matrix ручки и направляющие в мире, указатель переводится обратно', () => {
    const shape = affinePath({ matrix: ROTATE_30 });
    const source = sceneWith(shape);
    const set = describeVertexHandles(shape);
    const [a, b, c, d, e, f] = ROTATE_30;
    const world = (x: number, y: number) => ({
      x: a * x + c * y + e,
      y: b * x + d * y + f,
    });
    const anchor = handleOf(set, 'path:0:anchor:1');
    expect(anchor.local).toEqual(point(8, 6));
    expectPointClose(anchor.world, world(8, 6));
    const c1 = handleOf(set, 'path:0:control:1:c1');
    expectPointClose(c1.world, world(8.5, 3));
    expect(c1.guide).toBeDefined();
    expectPointClose(c1.guide!.from, world(8, 6));
    expectPointClose(c1.guide!.to, world(8.5, 3));
    expect(set.bounds).toEqual(primitiveBounds(shape));

    // Указатель в мире для локальной цели (9.2; 6.4) → локально ровно она.
    const target = world(9.2, 6.4);
    const moved = moveVertexHandle(source, shape.id, 'path:0:anchor:1', target);
    const result = pathOf(moved, shape.id);
    const movedLine = result.contours[0].segments[0];
    expect(movedLine.type).toBe('L');
    expect(movedLine.x).toBeCloseTo(9.2, 9);
    expect(movedLine.y).toBeCloseTo(6.4, 9);
    expect(result.contours[0].start).toEqual(point(2, 6));
    expect(result.matrix).toEqual(ROTATE_30);
    expectStrictVertexScene(moved);

    const nextAnchor = handleOf(
      describeVertexHandles(result),
      'path:0:anchor:1',
    );
    expectPointClose(nextAnchor.local, { x: 9.2, y: 6.4 });
    expectPointClose(nextAnchor.world, world(9.2, 6.4));

    const controlTarget = world(10.3, 2.4);
    const movedControl = moveVertexHandle(
      source,
      shape.id,
      'path:0:control:1:c2',
      controlTarget,
    );
    const controlResult = pathOf(movedControl, shape.id);
    const movedCubic = controlResult.contours[0].segments[1];
    expect(movedCubic).toMatchObject({ type: 'C', c1x: 8.5, c1y: 3 });
    expect(movedCubic.type === 'C' && movedCubic.c2x).toBeCloseTo(10.3, 9);
    expect(movedCubic.type === 'C' && movedCubic.c2y).toBeCloseTo(2.4, 9);
    expect(movedCubic.x).toBe(11);
    expect(movedCubic.y).toBe(6);
    expectStrictVertexScene(movedControl);
  });
});

describe('A-сегмент path: переключатели largeArc/sweep', () => {
  function arcPath(): ScenePathPrimitive {
    return pathPrimitive('sp_0000000012', [
      {
        closed: false,
        start: point(10.5, 12),
        segments: [
          arcSeg(15.5, 12, {
            rx: 3,
            ry: 3,
            largeArc: true,
            sweep: true,
          }),
        ],
      },
    ]);
  }

  it('валидная смена флагов сохраняет концы и проходит strict', () => {
    const shape = arcPath();
    const source = sceneWith(shape);
    expectStrictVertexScene(source);
    const flipped = setPathArcFlags(source, shape.id, 0, 0, {
      largeArc: false,
      sweep: false,
    });
    expect(flipped).not.toBe(source);
    const result = pathOf(flipped, shape.id);
    expect(result.contours[0].segments[0]).toEqual({
      type: 'A',
      rx: 3,
      ry: 3,
      rotation: 0,
      largeArc: false,
      sweep: false,
      x: 15.5,
      y: 12,
    });
    expect(result.contours[0].start).toEqual(point(10.5, 12));
    expectStrictVertexScene(flipped);
    // Флаги уже такие — no-op.
    expect(setPathArcFlags(flipped, shape.id, 0, 0, { largeArc: false })).toBe(
      flipped,
    );
  });

  it('флаг, уводящий полный эллипс из сетки, отклоняется; не-A и чужие индексы — no-op', () => {
    const shape = arcPath();
    const source = sceneWith(shape);
    // sweep=true, largeArc=false → центр (13; 14.5): эллипс выходит за y=16.
    expect(setPathArcFlags(source, shape.id, 0, 0, { largeArc: false })).toBe(
      source,
    );
    // largeArc=true, sweep=false → тот же центр (13; 14.5).
    expect(setPathArcFlags(source, shape.id, 0, 0, { sweep: false })).toBe(
      source,
    );
    expect(setPathArcFlags(source, shape.id, 0, 5, { sweep: false })).toBe(
      source,
    );
    expect(setPathArcFlags(source, shape.id, 1, 0, { sweep: false })).toBe(
      source,
    );
    expect(setPathArcFlags(source, shape.id, 0, 0, {})).toBe(source);

    // Смена флага у L-сегмента не применима.
    const lPath = pathPrimitive('sp_0000000013', [
      {
        closed: false,
        start: point(2, 2),
        segments: [{ type: 'L', x: 8, y: 2 }],
      },
    ]);
    const lSource = sceneWith(lPath);
    expect(setPathArcFlags(lSource, lPath.id, 0, 0, { sweep: false })).toBe(
      lSource,
    );
    // Не-path примитив — no-op.
    const line = polylinePrimitive();
    const other = sceneWith(line);
    expect(setPathArcFlags(other, line.id, 0, 0, { sweep: false })).toBe(other);
  });
});
