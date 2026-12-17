import { describe, expect, it } from 'vitest';

import {
  duplicatePrimitives,
  groupPrimitives,
  movePrimitivesInGrid,
  primitiveBounds,
  translatePrimitive,
} from '@/lib/scene';

import {
  arc,
  line,
  path,
  point,
  rect,
  sceneWith,
} from '@tests/support/curve-ops-shapes';

/**
 * Редактор для `arc` и v7 `path`: сдвиг (arc — центр; path — start, концы и
 * контрольные `C`, радиусы/флаги `A` не меняются), перемещение с клэмпом у
 * края и дубликат со сдвигом 0.5 и новой группой.
 */

describe('сдвиг, дубликат и подгонка под сетку', () => {
  it('translatePrimitive: arc двигает центр, path — концы и контрольные C', () => {
    const a = arc({
      cx: 10,
      cy: 8,
      rx: 4,
      ry: 2,
      start: 30,
      end: 120,
      closed: false,
    });
    const movedArc = translatePrimitive(a, 1.5, -0.5);
    expect(movedArc).toMatchObject({
      cx: 11.5,
      cy: 7.5,
      rx: 4,
      ry: 2,
      start: 30,
      end: 120,
    });
    expect(a).toMatchObject({ cx: 10, cy: 8 });

    const shape = path([
      {
        closed: false,
        start: point(2, 2),
        segments: [
          line(6, 2),
          { type: 'C', c1x: 7, c1y: 1, c2x: 8, c2y: 1, x: 9, y: 2 },
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 30,
            largeArc: false,
            sweep: true,
            x: 11,
            y: 4,
          },
        ],
      },
    ]);
    const moved = translatePrimitive(shape, 1, 0.5);
    expect(moved.kind).toBe('path');
    if (moved.kind !== 'path') return;
    expect(moved.contours[0].start).toEqual(point(3, 2.5));
    expect(moved.contours[0].segments).toEqual([
      line(7, 2.5),
      { type: 'C', c1x: 8, c1y: 1.5, c2x: 9, c2y: 1.5, x: 10, y: 2.5 },
      {
        type: 'A',
        rx: 2,
        ry: 2,
        rotation: 30,
        largeArc: false,
        sweep: true,
        x: 12,
        y: 4.5,
      },
    ]);
    // Исходник не мутирован.
    expect(shape.contours[0].start).toEqual(point(2, 2));
    expect(shape.contours[0].segments[1]).toMatchObject({ c1x: 7, c1y: 1 });
    // Габариты сдвинулись ровно на сдвиг.
    const before = primitiveBounds(shape);
    const after = primitiveBounds(moved);
    expect(after.x).toBeCloseTo(before.x + 1, 9);
    expect(after.y).toBeCloseTo(before.y + 0.5, 9);
  });

  it('movePrimitivesInGrid: arc упирается в край, path двигается шагом 0.5', () => {
    const edgeArc = arc({
      cx: 20,
      cy: 8,
      rx: 2,
      ry: 2,
      start: 0,
      end: 180,
      closed: false,
    });
    const source = sceneWith(edgeArc);
    const moved = movePrimitivesInGrid(source, [edgeArc.id], 5, 0);
    const movedArc = moved.primitives[0];
    expect(movedArc).toMatchObject({ cx: 22, cy: 8 });
    expect(primitiveBounds(movedArc).x + primitiveBounds(movedArc).w).toBe(24);

    const offGrid = path(
      [
        {
          closed: false,
          start: point(2.3, 2.1),
          segments: [line(8.7, 3.4)],
        },
      ],
      { role: 'wall' },
    );
    const shifted = movePrimitivesInGrid(
      sceneWith(offGrid),
      [offGrid.id],
      1.2,
      0.3,
    );
    const movedPath = shifted.primitives[0];
    expect(movedPath.kind).toBe('path');
    if (movedPath.kind !== 'path') return;
    // Сдвиг кратен 0.5; дробные координаты сохраняются.
    expect(movedPath.contours[0].start).toEqual(point(3.3, 2.6));
    expect(movedPath.contours[0].segments[0]).toEqual(line(9.7, 3.9));

    // Четверть эллипса у края: сдвиг ограничен полным эллипсом, а не только
    // видимой дугой, — иначе полный эллипс вышел бы за сетку и PATCH отверг
    // бы сцену. Полный эллипс x 6…14: влево можно на 6, вправо на 10.
    const quarter = arc({
      cx: 10,
      cy: 8,
      rx: 4,
      ry: 2,
      start: 0,
      end: 90,
      closed: false,
    });
    const quarterLeft = movePrimitivesInGrid(
      sceneWith(quarter),
      [quarter.id],
      -10,
      0,
    ).primitives[0];
    expect(quarterLeft).toMatchObject({ kind: 'arc', cx: 4, cy: 8 });
    const quarterRight = movePrimitivesInGrid(
      sceneWith(quarter),
      [quarter.id],
      10,
      0,
    ).primitives[0];
    expect(quarterRight).toMatchObject({ kind: 'arc', cx: 20, cy: 8 });
  });

  it('duplicatePrimitives: новые id, сдвиг 0.5, C/A сохраняют форму', () => {
    const shape = path([
      {
        closed: false,
        start: point(2, 2),
        segments: [
          { type: 'C', c1x: 3, c1y: 1, c2x: 4, c2y: 1, x: 5, y: 2 },
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 7,
            y: 4,
          },
        ],
      },
    ]);
    const { scene: next, ids } = duplicatePrimitives(sceneWith(shape), [
      shape.id,
    ]);
    const copy = next.primitives[1];
    expect(copy.id).toBe(ids[0]);
    expect(copy.id).not.toBe(shape.id);
    if (copy.kind !== 'path') throw new Error('expected path');
    expect(copy.contours[0].start).toEqual(point(2.5, 2.5));
    expect(copy.contours[0].segments[0]).toMatchObject({
      type: 'C',
      c1x: 3.5,
      c1y: 1.5,
      c2x: 4.5,
      c2y: 1.5,
      x: 5.5,
      y: 2.5,
    });
    expect(copy.contours[0].segments[1]).toMatchObject({
      type: 'A',
      rx: 2,
      ry: 2,
      rotation: 0,
      largeArc: false,
      sweep: true,
      x: 7.5,
      y: 4.5,
    });

    // У правого края дубликат сдвигается внутрь, а не за сетку.
    const edge = arc({
      cx: 22.5,
      cy: 8,
      rx: 1.5,
      ry: 1.5,
      start: 0,
      end: 180,
      closed: true,
    });
    const edgeCopy = duplicatePrimitives(sceneWith(edge), [edge.id]).scene
      .primitives[1];
    // По x дубликат упирается в край и уходит влево, по y — сдвигается на 0.5.
    expect(edgeCopy).toMatchObject({ kind: 'arc', cx: 22, cy: 8.5 });
    expect(
      primitiveBounds(edgeCopy).x + primitiveBounds(edgeCopy).w,
    ).toBeLessThanOrEqual(24);
    expect(
      primitiveBounds(edgeCopy).y + primitiveBounds(edgeCopy).h,
    ).toBeLessThanOrEqual(16);

    // Дубликат группы получает новый groupId; кривая едет вместе с группой.
    const block = rect(12, 2, 2, 2, 'floor');
    const withBlock = sceneWith(shape, block);
    const paired = groupPrimitives(withBlock, [shape.id, block.id])!;
    const { scene: dup, ids: dupIds } = duplicatePrimitives(paired, [
      shape.id,
      block.id,
    ]);
    const groupId = paired.primitives.find(
      (item) => item.id === shape.id,
    )!.groupId!;
    const copiedPath = dup.primitives.find((item) => item.id === dupIds[0])!;
    const copiedRect = dup.primitives.find((item) => item.id === dupIds[1])!;
    expect(copiedPath.groupId).toBe(copiedRect.groupId);
    expect(copiedPath.groupId).not.toBe(groupId);
  });
});
