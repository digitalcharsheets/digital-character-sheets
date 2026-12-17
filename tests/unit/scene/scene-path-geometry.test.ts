import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  clampSceneToGrid,
  duplicatePrimitives,
  isClosedPrimitive,
  makePath,
  makeRect,
  movePrimitivesInGrid,
  PATH_DEFAULT_WIDTH,
  pathToPolyline,
  pathToSvgD,
  primitiveAtPoint,
  primitiveBounds,
  primitiveContainsPoint,
  resizePrimitiveInGrid,
  SCENE_CELL_PX,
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
  type ScenePoint,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Кривая `path`: Catmull-Rom → кубические Безье, сэмплы для bounds/hit-test,
 * SVG-`d`, создание из опорных точек и поведение в редакторских операциях.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });

function openPath(
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return {
    id: 'sp_AAAAAAAAAA',
    kind: 'path',
    role: 'wall',
    opacity: 1,
    points: [point(1, 1), point(5, 1), point(9, 5)],
    closed: false,
    ...overrides,
  };
}

function closedPath(
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return {
    id: 'sp_BBBBBBBBBB',
    kind: 'path',
    role: 'water',
    opacity: 1,
    points: [point(1, 1), point(5, 1), point(5, 5), point(1, 5)],
    closed: true,
    ...overrides,
  };
}

describe('makePath', () => {
  it('снапит и клэмпит опорные точки, ставит id sp_ и дефолты', () => {
    const primitive = makePath(GRID, [point(1.3, 1.2), point(24, -2)], {
      role: 'wall',
      closed: false,
    });
    expect(primitive.id).toMatch(/^sp_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(primitive).toMatchObject({
      kind: 'path',
      role: 'wall',
      closed: false,
      opacity: 1,
      width: PATH_DEFAULT_WIDTH,
      points: [point(1.5, 1), point(24, 0)],
    });
    expect(primitive).not.toHaveProperty('label');
    expect(primitive).not.toHaveProperty('groupId');
  });

  it('замкнутая кривая не получает width, даже если он передан', () => {
    const primitive = makePath(GRID, closedPath().points, {
      role: 'floor',
      closed: true,
      width: 0.8,
    });
    expect(primitive.closed).toBe(true);
    expect(primitive).not.toHaveProperty('width');
    expect(primitive).not.toHaveProperty('label');
  });

  it('применяет opacity/label/width с клэмпом', () => {
    const primitive = makePath(GRID, [point(1, 1), point(4, 4)], {
      role: 'door',
      closed: false,
      opacity: 0.5,
      label: '  Тропа  ',
      width: 0.37,
    });
    expect(primitive).toMatchObject({
      opacity: 0.5,
      label: 'Тропа',
      width: 0.37,
    });
    expect(
      makePath(GRID, [point(1, 1), point(4, 4)], {
        role: 'wall',
        closed: false,
        opacity: 0,
        width: 99,
        label: '   ',
      }),
    ).toMatchObject({ opacity: 0.05, width: 2 });
    expect(
      makePath(GRID, [point(1, 1), point(4, 4)], {
        role: 'wall',
        closed: false,
        label: '   ',
      }),
    ).not.toHaveProperty('label');
  });
});

describe('pathToPolyline: сэмплы плавной кривой', () => {
  it('открытая кривая идёт от первой опорной точки до последней', () => {
    const samples = pathToPolyline(openPath());
    // 3 опорные точки = 2 сегмента × 8 сэмплов + стартовая точка.
    expect(samples).toHaveLength(17);
    expect(samples[0]).toEqual(point(1, 1));
    expect(samples[8]).toEqual(point(5, 1));
    expect(samples[16]).toEqual(point(9, 5));
    // Середина первого сегмента не лежит на хорде (y=1): это кривая, не ломаная.
    expect(samples[4].y).toBeLessThan(0.95);
    expect(samples[4].y).toBeGreaterThan(0.5);
  });

  it('замкнутая кривая возвращает кольцо без дубля первой точки', () => {
    const samples = pathToPolyline(closedPath());
    expect(samples).toHaveLength(32);
    expect(samples[0]).toEqual(point(1, 1));
    expect(samples[8]).toEqual(point(5, 1));
    expect(samples[16]).toEqual(point(5, 5));
    expect(samples[24]).toEqual(point(1, 5));
    expect(samples[samples.length - 1]).not.toEqual(samples[0]);
  });

  it('уважает samplesPerSegment и не ломается на двух точках', () => {
    expect(pathToPolyline(openPath(), 2)).toHaveLength(5);
    expect(pathToPolyline(openPath(), 2)[2]).toEqual(point(5, 1));
    expect(pathToPolyline(closedPath(), 2)).toHaveLength(8);
    const straight = pathToPolyline(
      openPath({ points: [point(1, 1), point(9, 1)] }),
    );
    expect(straight).toHaveLength(9);
    expect(straight.every((sample) => sample.y === 1)).toBe(true);
    expect(straight[0]).toEqual(point(1, 1));
    expect(straight[8]).toEqual(point(9, 1));
  });
});

describe('pathToSvgD: C-команды и пиксели viewBox', () => {
  it('открытая кривая — M + C без Z', () => {
    const d = pathToSvgD(openPath());
    expect(d.startsWith(`M ${1 * SCENE_CELL_PX} ${1 * SCENE_CELL_PX} C `)).toBe(
      true,
    );
    expect(d).not.toMatch(/Z$/u);
    // 2 сегмента → 2 C-команды; последняя точка — в пикселях.
    expect(d.match(/C /gu)).toHaveLength(2);
    expect(d.endsWith(`${9 * SCENE_CELL_PX} ${5 * SCENE_CELL_PX}`)).toBe(true);
  });

  it('замкнутая кривая замыкается Z и содержит по C на сегмент', () => {
    const d = pathToSvgD(closedPath());
    expect(d.endsWith(' Z')).toBe(true);
    expect(d.match(/C /gu)).toHaveLength(4);
    expect(d).toMatch(/^M 40 40 C /u);
  });

  it('две точки дают одну C-команду, одна — только M', () => {
    expect(
      pathToSvgD(openPath({ points: [point(1, 1), point(3, 2)] })),
    ).toMatch(/^M 40 40 C [-\d.]+ [-\d.]+ [-\d.]+ [-\d.]+ 120 80$/u);
    expect(pathToSvgD(openPath({ points: [point(2, 3)] }))).toBe('M 80 120');
    expect(pathToSvgD(openPath({ points: [] }))).toBe('');
  });
});

describe('bounds и попадание курсора', () => {
  it('bounds прямой кривой — по сэмплам, у замкнутой охватывают опорные точки', () => {
    const straight = openPath({ points: [point(1, 1), point(5, 1)] });
    expect(primitiveBounds(straight)).toEqual({ x: 1, y: 1, w: 4, h: 0 });

    const closed = closedPath();
    const bounds = primitiveBounds(closed);
    expect(bounds.x).toBeLessThanOrEqual(1);
    expect(bounds.y).toBeLessThanOrEqual(1);
    expect(bounds.x + bounds.w).toBeGreaterThanOrEqual(5);
    expect(bounds.y + bounds.h).toBeGreaterThanOrEqual(5);
    // Замкнутая кривая с плавными углами выходит за опорный квадрат, но
    // остаётся рядом с ним.
    expect(bounds.w).toBeLessThan(6);
    expect(bounds.h).toBeLessThan(6);
  });

  it('замкнутая кривая: point-in-polygon и допуск у контура', () => {
    const closed = closedPath();
    expect(primitiveContainsPoint(closed, point(3, 3))).toBe(true);
    expect(primitiveContainsPoint(closed, point(10, 10))).toBe(false);
    // Точка чуть снаружи у опорной вершины ловится допуском.
    expect(primitiveContainsPoint(closed, point(0.9, 1))).toBe(true);
    expect(primitiveContainsPoint(closed, point(0, 1), 0.1)).toBe(false);
  });

  it('открытая кривая: расстояние до кривой с учётом половины ширины', () => {
    const straight = openPath({ points: [point(1, 1), point(9, 1)] });
    expect(primitiveContainsPoint(straight, point(5, 1.3))).toBe(true);
    expect(primitiveContainsPoint(straight, point(5, 1.6))).toBe(false);
    // Ширина 0.4 (половина 0.2) расширяет зону попадания до 0.45.
    const wide = { ...straight, width: 0.4 };
    expect(primitiveContainsPoint(wide, point(5, 1.4))).toBe(true);
    expect(primitiveContainsPoint(wide, point(5, 1.5))).toBe(false);
    // Узкая кривая: половина 0.12 → 1.4 уже вне.
    expect(
      primitiveContainsPoint({ ...straight, width: 0.1 }, point(5, 1.4)),
    ).toBe(false);
  });

  it('primitiveAtPoint выбирает верхнюю кривую', () => {
    const bottom = closedPath({ id: 'sp_CCCCCCCCCC' });
    const top = closedPath({ id: 'sp_DDDDDDDDDD', role: 'hazard' });
    const source = addPrimitive(addPrimitive(scene(), bottom), top);
    expect(primitiveAtPoint(source, point(3, 3))?.id).toBe(top.id);
  });
});

describe('операции редактора с path', () => {
  it('перемещает опорные точки и клэмпит сцену к сетке', () => {
    const path = closedPath();
    const source = addPrimitive(scene(), path);
    const moved = movePrimitivesInGrid(source, [path.id], 1.5, 0.5);
    expect(moved.primitives[0]).toMatchObject({
      kind: 'path',
      points: [
        point(2.5, 1.5),
        point(6.5, 1.5),
        point(6.5, 5.5),
        point(2.5, 5.5),
      ],
    });
    expect(primitiveBounds(moved.primitives[0]).x).toBeCloseTo(
      primitiveBounds(path).x + 1.5,
      5,
    );

    const shifted = translateSelectionInGrid(
      source,
      { kind: 'primitive', ids: [path.id] },
      1,
      2,
    );
    expect((shifted.primitives[0] as ScenePathPrimitive).points[0]).toEqual(
      point(2, 3),
    );
    const shiftedBounds = selectionBounds(shifted, {
      kind: 'primitive',
      ids: [path.id],
    });
    expect(shiftedBounds?.x).toBeCloseTo(primitiveBounds(path).x + 1, 5);
    expect(shiftedBounds?.y).toBeCloseTo(primitiveBounds(path).y + 2, 5);

    const clamped = clampSceneToGrid({
      ...addPrimitive(
        scene(),
        openPath({ points: [point(23, 15), point(24, 16)] }),
      ),
      grid: { ...GRID, cols: 12, rows: 8 },
    });
    expect(clamped.primitives[0]).toMatchObject({
      kind: 'path',
      points: [point(12, 8), point(12, 8)],
    });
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

    const closed = closedPath();
    const closedScene = updatePolylineWidth(
      addPrimitive(scene(), closed),
      closed.id,
      0.5,
    );
    expect(closedScene.primitives[0]).not.toHaveProperty('width');
  });

  it('isClosedPrimitive различает closed path, открытую кривую и линии', () => {
    expect(isClosedPrimitive(closedPath())).toBe(true);
    expect(isClosedPrimitive(openPath())).toBe(false);
    expect(
      isClosedPrimitive({
        id: 'sp_AAAAAAAAAA',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [point(1, 1), point(2, 2)],
      }),
    ).toBe(false);
    expect(
      isClosedPrimitive({
        id: 'sp_AAAAAAAAAA',
        kind: 'label',
        x: 1,
        y: 1,
        text: 'Метка',
        opacity: 1,
      }),
    ).toBe(false);
  });

  it('дубликат копирует кривую с новым id и сдвигом, точки считаются', () => {
    const path = closedPath({ width: undefined, role: 'floor' });
    const source = addPrimitive(scene(), path);
    const { scene: next, ids } = duplicatePrimitives(source, [path.id]);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe(path.id);
    const copy = next.primitives[1] as ScenePathPrimitive;
    expect(copy).toMatchObject({
      kind: 'path',
      closed: true,
      role: 'floor',
      points: [
        point(1.5, 1.5),
        point(5.5, 1.5),
        point(5.5, 5.5),
        point(1.5, 5.5),
      ],
    });
    expect(scenePointCount(source)).toBe(4);
  });
});
