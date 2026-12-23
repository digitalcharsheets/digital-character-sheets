import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  clampSceneToGrid,
  duplicatePrimitives,
  isClosedPrimitive,
  makeRect,
  movePrimitivesInGrid,
  primitiveBounds,
  resizePrimitiveInGrid,
  scenePointCount,
  selectionBounds,
  translateSelectionInGrid,
  updatePolylineWidth,
  updateShapeDash,
  updateShapeDashSpacing,
  updateShapeGeometry,
  updateShapeLabel,
  updateShapeOpacity,
  updateShapeRole,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  closedCurvePath as closedPath,
  lContour,
  lPath,
  openCurvePath as openPath,
  point,
  SQUARE_POINTS as SQUARE,
} from '@tests/support/curve-render-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * v7 `path` в редакторских операциях: сдвиг start/концов/контрольных точек,
 * клэмп под сетку без ломки формы, отказ масштабирования, толщина/роль/
 * пунктир/подпись, признак замкнутости и дубликат с бюджетом точек.
 */

describe('операции редактора с path', () => {
  it('перемещает start/концы/контрольные точки, не меняя форму', () => {
    const square = lPath([lContour(SQUARE)], { role: 'floor' });
    const source = addPrimitive(scene(), square);
    const moved = movePrimitivesInGrid(source, [square.id], 1.5, 0.5);
    expect(moved.primitives[0]).toMatchObject({
      kind: 'path',
      contours: [
        {
          closed: true,
          start: point(2.5, 1.5),
          segments: [
            { type: 'L', x: 6.5, y: 1.5 },
            { type: 'L', x: 6.5, y: 5.5 },
            { type: 'L', x: 2.5, y: 5.5 },
          ],
        },
      ],
    });
    expect(primitiveBounds(moved.primitives[0]).x).toBeCloseTo(
      primitiveBounds(square).x + 1.5,
      5,
    );

    const shifted = translateSelectionInGrid(
      source,
      { kind: 'primitive', ids: [square.id] },
      1,
      2,
    );
    const shiftedPath = shifted.primitives[0] as ScenePathPrimitive;
    expect(shiftedPath.contours[0].start).toEqual(point(2, 3));
    expect(shiftedPath.contours[0].segments[0]).toMatchObject({
      type: 'L',
      x: 6,
      y: 3,
    });
    const shiftedBounds = selectionBounds(shifted, {
      kind: 'primitive',
      ids: [square.id],
    });
    expect(shiftedBounds?.x).toBeCloseTo(primitiveBounds(square).x + 1, 5);
    expect(shiftedBounds?.y).toBeCloseTo(primitiveBounds(square).y + 2, 5);
  });

  it('clampSceneToGrid переносит кривую целиком, не ломая форму', () => {
    const square = lPath(
      [lContour([point(10, 6), point(13, 6), point(13, 9), point(10, 9)])],
      { role: 'floor' },
    );
    const clamped = clampSceneToGrid({
      ...addPrimitive(scene(), square),
      grid: { ...GRID, cols: 12, rows: 8 },
    });
    const result = clamped.primitives[0] as ScenePathPrimitive;
    // Квадрат 3×3 у края: сдвиг на (−1;−1) вписывает его в сетку 12×8.
    expect(result.contours[0].start).toEqual(point(9, 5));
    expect(
      result.contours[0].segments.map((segment) => [segment.x, segment.y]),
    ).toEqual([
      [12, 5],
      [12, 8],
      [9, 8],
    ]);
  });

  it('масштаб кривой и сгруппированных фигур не меняет сцену', () => {
    const path = closedPath();
    const grouped = makeRect(GRID, point(1, 1), point(4, 4), 'floor')!;
    const source = addPrimitive(addPrimitive(scene(), path), {
      ...grouped,
      groupId: 'grp_0123456789',
    });
    expect(resizePrimitiveInGrid(source, path.id, 'se', point(8, 8))).toBe(
      source,
    );
    expect(resizePrimitiveInGrid(source, grouped.id, 'se', point(8, 8))).toBe(
      source,
    );
    expect(updateShapeGeometry(source, path.id, { x: 2 })).toBe(source);
  });

  it('толщина, роль, пунктир, прозрачность и подпись кривой', () => {
    const open = openPath();
    let source = addPrimitive(scene(), open);
    source = updatePolylineWidth(source, open.id, 0.37);
    expect(source.primitives[0]).toMatchObject({ width: 0.35 });
    source = updatePolylineWidth(source, open.id, 99);
    expect(source.primitives[0]).toMatchObject({ width: 2 });

    source = updateShapeRole(source, open.id, 'door');
    source = updateShapeDash(source, open.id, true);
    source = updateShapeDashSpacing(source, open.id, 4);
    source = updateShapeOpacity(source, open.id, 0.4);
    source = updateShapeLabel(source, open.id, 'Дверь');
    expect(source.primitives[0]).toMatchObject({
      kind: 'path',
      role: 'door',
      width: 2,
      dash: true,
      dashSpacing: 4,
      opacity: 0.4,
      label: 'Дверь',
    });

    // v7: width допустим у любого path, в том числе с замкнутым контуром.
    const closed = closedPath();
    const closedScene = updatePolylineWidth(
      addPrimitive(scene(), closed),
      closed.id,
      0.5,
    );
    expect(closedScene.primitives[0]).toMatchObject({ width: 0.5 });
  });

  it('isClosedPrimitive различает closed/open path, arc и линии', () => {
    expect(isClosedPrimitive(closedPath())).toBe(true);
    expect(isClosedPrimitive(openPath())).toBe(false);
    // Смешанный путь с одним замкнутым контуром — замкнутая фигура.
    expect(
      isClosedPrimitive(
        lPath([lContour(SQUARE), lContour([point(8, 8), point(9, 9)], false)]),
      ),
    ).toBe(true);
    const arcBase = {
      id: 'sp_ARC0000001',
      kind: 'arc' as const,
      role: 'wall' as const,
      opacity: 1,
      cx: 5,
      cy: 5,
      rx: 2,
      ry: 2,
      start: 0,
      end: 180,
    };
    expect(isClosedPrimitive({ ...arcBase, closed: true })).toBe(true);
    expect(isClosedPrimitive({ ...arcBase, closed: false })).toBe(false);
    expect(
      isClosedPrimitive({
        id: 'sp_AAAAAAAAAA',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [point(1, 1), point(2, 2)],
      }),
    ).toBe(false);
  });

  it('дубликат копирует кривую с новым id и сдвигом, точки считаются', () => {
    const path = lPath([lContour(SQUARE)], { role: 'floor' });
    const source = addPrimitive(scene(), path);
    const { scene: next, ids } = duplicatePrimitives(source, [path.id]);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(path.id);
    const copy = next.primitives[1] as ScenePathPrimitive;
    expect(copy).toMatchObject({
      kind: 'path',
      role: 'floor',
      contours: [
        {
          closed: true,
          start: point(1.5, 1.5),
          segments: [
            { type: 'L', x: 5.5, y: 1.5 },
            { type: 'L', x: 5.5, y: 5.5 },
            { type: 'L', x: 1.5, y: 5.5 },
          ],
        },
      ],
    });
    // Бюджет точек сцены: start + 3 L (замыкающая L неявная) = 4 якоря.
    expect(scenePointCount(source)).toBe(4);
  });
});
