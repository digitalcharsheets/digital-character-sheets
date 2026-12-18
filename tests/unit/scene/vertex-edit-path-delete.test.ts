import { describe, expect, it } from 'vitest';

import {
  deleteVertexHandle,
  describeVertexHandles,
  moveVertexHandle,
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
  expectStrictVertexScene,
  primitiveOf,
} from '@tests/support/vertex-edit-shapes';

/**
 * Удаление якорей `path`: соседи соединяются прямой `L` (для `C`/`A` —
 * осознанная деградация), удаление пары `c1/c2`, минимумы контуров,
 * замкнутое явное/неявное замыкание, off-grid и `matrix`.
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

describe('удаление якоря: соседи соединяются прямой L, минимумы', () => {
  it('открытый L-контур: удаление начала, середины и конца', () => {
    const shape = openPath('sp_0000000027', point(2, 2), [
      line(5, 2),
      line(8, 2),
    ]);
    const source = sceneWith(shape);
    const middle = deleteVertexHandle(source, shape.id, 'path:0:anchor:1');
    const middleResult = pathOf(middle, shape.id);
    expect(middleResult.contours[0].start).toEqual(point(2, 2));
    expect(middleResult.contours[0].segments).toEqual([line(8, 2)]);
    expectStrictVertexScene(middle);

    const first = deleteVertexHandle(source, shape.id, 'path:0:anchor:0');
    const firstResult = pathOf(first, shape.id);
    expect(firstResult.contours[0].start).toEqual(point(5, 2));
    expect(firstResult.contours[0].segments).toEqual([line(8, 2)]);
    expectStrictVertexScene(first);

    const last = deleteVertexHandle(source, shape.id, 'path:0:anchor:2');
    const lastResult = pathOf(last, shape.id);
    expect(lastResult.contours[0].start).toEqual(point(2, 2));
    expect(lastResult.contours[0].segments).toEqual([line(5, 2)]);
    expectStrictVertexScene(last);

    // В контуре остался один сегмент — минимум, удалять больше нечего.
    expect(deleteVertexHandle(middle, shape.id, 'path:0:anchor:0')).toBe(
      middle,
    );
    expect(deleteVertexHandle(middle, shape.id, 'path:0:anchor:1')).toBe(
      middle,
    );
  });

  it('C-якорь удаляется с деградацией в L; последний якорь убирает сегмент', () => {
    const shape = openPath('sp_0000000028', point(2, 2), [
      cubic(3, 1, 5, 1, 6, 2),
      line(8, 2),
    ]);
    const source = sceneWith(shape);
    const removedMiddle = deleteVertexHandle(
      source,
      shape.id,
      'path:0:anchor:1',
    );
    const middleResult = pathOf(removedMiddle, shape.id);
    expect(middleResult.contours[0].start).toEqual(point(2, 2));
    expect(middleResult.contours[0].segments).toEqual([line(8, 2)]);
    expectStrictVertexScene(removedMiddle);

    const removedLast = deleteVertexHandle(source, shape.id, 'path:0:anchor:2');
    const lastResult = pathOf(removedLast, shape.id);
    expect(lastResult.contours[0].segments).toEqual([cubic(3, 1, 5, 1, 6, 2)]);
    expect(
      describeVertexHandles(lastResult).handles.map((handle) => handle.id),
    ).toEqual([
      'path:0:anchor:0',
      'path:0:anchor:1',
      'path:0:control:0:c1',
      'path:0:control:0:c2',
    ]);
    expectStrictVertexScene(removedLast);
  });

  it('замкнутый контур с явным концом: удаление якоря 0 и среднего', () => {
    const shape = pathPrimitive('sp_0000000029', [
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8), line(2, 8), line(2, 2)],
      },
    ]);
    const source = sceneWith(shape);
    const removedMiddle = deleteVertexHandle(
      source,
      shape.id,
      'path:0:anchor:1',
    );
    const middleResult = pathOf(removedMiddle, shape.id);
    expect(middleResult.contours[0].closed).toBe(true);
    expect(middleResult.contours[0].start).toEqual(point(2, 2));
    expect(middleResult.contours[0].segments).toEqual([
      line(8, 8),
      line(2, 8),
      line(2, 2),
    ]);
    expectStrictVertexScene(removedMiddle);

    const removedStart = deleteVertexHandle(
      source,
      shape.id,
      'path:0:anchor:0',
    );
    const startResult = pathOf(removedStart, shape.id);
    expect(startResult.contours[0].closed).toBe(true);
    expect(startResult.contours[0].start).toEqual(point(8, 2));
    expect(startResult.contours[0].segments).toEqual([
      line(8, 8),
      line(2, 8),
      line(8, 2),
    ]);
    expectStrictVertexScene(removedStart);
  });

  it('замкнутый неявный контур: удаление даёт треугольник; чисто L-треугольник не уменьшается', () => {
    const square = pathPrimitive('sp_0000000030', [
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8), line(2, 8)],
      },
    ]);
    const squareSource = sceneWith(square);
    const cut = deleteVertexHandle(squareSource, square.id, 'path:0:anchor:1');
    const cutResult = pathOf(cut, square.id);
    expect(cutResult.contours[0].closed).toBe(true);
    expect(cutResult.contours[0].segments).toEqual([line(8, 8), line(2, 8)]);
    expectStrictVertexScene(cut);

    const triangle = pathPrimitive('sp_0000000031', [
      {
        closed: true,
        start: point(2, 2),
        segments: [line(8, 2), line(8, 8)],
      },
    ]);
    const triangleSource = sceneWith(triangle);
    for (const anchor of [0, 1, 2]) {
      expect(
        deleteVertexHandle(
          triangleSource,
          triangle.id,
          `path:0:anchor:${anchor}`,
        ),
      ).toBe(triangleSource);
    }
  });

  it('замкнутая дуга с хордой (2 якоря) не уменьшается ниже минимума', () => {
    const shape = pathPrimitive('sp_0000000032', [
      {
        closed: true,
        start: point(2, 4),
        segments: [
          arcSeg(8, 4, { rx: 3, ry: 3, largeArc: false, sweep: true }),
          line(2, 4),
        ],
      },
    ]);
    const source = sceneWith(shape);
    expectStrictVertexScene(source);
    expect(deleteVertexHandle(source, shape.id, 'path:0:anchor:0')).toBe(
      source,
    );
    expect(deleteVertexHandle(source, shape.id, 'path:0:anchor:1')).toBe(
      source,
    );
  });

  it('удаление контрольной точки C убирает пару c1/c2 и превращает C в L', () => {
    const shape = openPath('sp_0000000033', point(2, 2), [
      cubic(3, 1, 5, 1, 6, 2),
      line(8, 2),
    ]);
    const source = sceneWith(shape);
    const removed = deleteVertexHandle(source, shape.id, 'path:0:control:0:c1');
    const result = pathOf(removed, shape.id);
    expect(result.contours[0].start).toEqual(point(2, 2));
    expect(result.contours[0].segments).toEqual([line(6, 2), line(8, 2)]);
    expectStrictVertexScene(removed);
    expect(
      describeVertexHandles(result).handles.map((handle) => handle.id),
    ).toEqual(['path:0:anchor:0', 'path:0:anchor:1', 'path:0:anchor:2']);
    // Любая из пары даёт тот же результат; исходник не мутирован.
    expect(
      pathOf(
        deleteVertexHandle(source, shape.id, 'path:0:control:0:c2'),
        shape.id,
      ).contours[0].segments,
    ).toEqual([line(6, 2), line(8, 2)]);
    expect(shape.contours[0].segments[0].type).toBe('C');

    // C с совпавшими концами в L не превращается: нулевой L отклоняется.
    const loop = openPath('sp_0000000034', point(2, 2), [
      cubic(2, 2, 2, 2, 2, 2),
    ]);
    const loopSource = sceneWith(loop);
    expectStrictVertexScene(loopSource);
    expect(deleteVertexHandle(loopSource, loop.id, 'path:0:control:0:c1')).toBe(
      loopSource,
    );
  });

  it('под matrix удаление якоря меняет локальную геометрию, матрица сохраняется', () => {
    const shape = {
      ...openPath('sp_0000000035', point(2, 2), [line(8, 2), line(8, 8)]),
      matrix: ROTATE_30,
    };
    const source = sceneWith(shape);
    const removed = deleteVertexHandle(source, shape.id, 'path:0:anchor:1');
    const result = pathOf(removed, shape.id);
    expect(result.matrix).toEqual(ROTATE_30);
    expect(result.contours[0].start).toEqual(point(2, 2));
    expect(result.contours[0].segments).toEqual([line(8, 8)]);
    expectStrictVertexScene(removed);
    const moved = moveVertexHandle(source, shape.id, 'path:0:anchor:1', {
      x: 9.3,
      y: 3.7,
    });
    expect(pathOf(moved, shape.id).contours[0].segments[0].x).not.toBe(8);
  });

  it('чужие id/ручки и не-path примитивы — no-op', () => {
    const shape = openPath('sp_0000000036', point(2, 2), [line(8, 2)]);
    const source = sceneWith(shape);
    expect(deleteVertexHandle(source, shape.id, 'path:0:anchor:9')).toBe(
      source,
    );
    expect(deleteVertexHandle(source, shape.id, 'poly:0:0')).toBe(source);
    expect(deleteVertexHandle(source, 'sp_NOPE00000', 'path:0:anchor:0')).toBe(
      source,
    );
  });
});
