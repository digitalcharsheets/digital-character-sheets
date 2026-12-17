import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makePath,
  makePolyline,
  makeRect,
  parseSceneValue,
  pathToSvgD,
  splitClosedPrimitivesByLine,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON OPEN WALLS ──────────────────────────
 * «Окно» в открытых и кривых стенах: в каждом пересечении отрезка с контуром
 * вырезается участок длиной `windowSize` по длине дуги; остаток — открытые
 * части нужного вида (`polyline`/`path`). Проём у конца не создаёт пустых
 * частей, несколько пересечений дают несколько частей.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const WALL = 'wall' as const;
const GROUP = 'grp_0000000003';

type KnifeShape = SceneShapePrimitive & {
  points: ScenePoint[];
  width?: number;
  closed?: boolean;
};
type PolylineShape = SceneShapePrimitive & { kind: 'polyline' };

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

function expectValid(record: SceneRecord): void {
  expect(() => parseSceneValue(record, null, true)).not.toThrow();
}

function expectClose(actual: number, expected: number, tolerance = 0.25): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function distance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function createdShapes(result: SplitClosedPrimitivesResult): KnifeShape[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter(
    (primitive): primitive is KnifeShape =>
      primitive.kind !== 'label' &&
      created.has(primitive.id) &&
      'points' in primitive,
  );
}

function paths(result: SplitClosedPrimitivesResult): ScenePathPrimitive[] {
  return createdShapes(result).filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

const WALL_POLYLINE: PolylineShape = {
  id: 'sp_0000000003',
  kind: 'polyline',
  role: WALL,
  opacity: 0.7,
  label: 'Забор',
  width: 0.4,
  groupId: GROUP,
  points: [point(2, 6), point(10, 6)],
};
const KEEPER: SceneShapePrimitive = {
  ...makeRect(GRID, point(18, 2), point(22, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
};
const WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 3), point(9, 3), point(9, 9), point(3, 9)], {
    role: WALL,
    closed: true,
    label: 'Стена',
  }),
  id: 'sp_0000000004',
};
const WALL_OPEN_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 12), point(7, 12), point(11, 12)], {
    role: WALL,
    closed: false,
    label: 'Дуга',
    width: 0.5,
    opacity: 0.9,
  }),
  id: 'sp_0000000005',
};
const V_WALL: SceneShapePrimitive = {
  ...makePolyline([point(2, 4), point(6, 8), point(10, 4)], WALL),
  id: 'sp_0000000010',
  label: 'Изгородь',
};

describe('window: открытые стены и кривые', () => {
  it('режет открытую polyline-стену на две части, сохраняя ширину и группу', () => {
    const source = sceneWith(WALL_POLYLINE, KEEPER);
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_POLYLINE.id],
      point(6, 5),
      point(6, 7),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.points)).toEqual([
      [point(2, 6), point(5, 6)],
      [point(7, 6), point(10, 6)],
    ]);
    for (const part of parts) {
      expect(part.kind).toBe('polyline');
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.4);
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBeUndefined();
      expect(part.groupId).toBe(GROUP);
    }
    // Части равны — подпись у первой.
    expect(parts[0].label).toBe('Забор');
    expect(parts[1].label).toBeUndefined();
    expect(
      result.scene.primitives.find((primitive) => primitive.id === KEEPER.id),
    ).toEqual(KEEPER);
    expectValid(result.scene);
    expect(source.primitives).toEqual([WALL_POLYLINE, KEEPER]);
  });

  it('проём у конца открытой стены не создаёт пустых частей', () => {
    // Пересечение в (9.5,6) у правого конца: проём [8.5..10] съедает хвост.
    const fromEnd = splitClosedPrimitivesByLine(
      sceneWith(WALL_POLYLINE, KEEPER),
      [WALL_POLYLINE.id],
      point(9.5, 5),
      point(9.5, 7),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(createdShapes(fromEnd)).toHaveLength(1);
    expect(createdShapes(fromEnd)[0].points).toEqual([
      point(2, 6),
      point(8.5, 6),
    ]);
    expect(createdShapes(fromEnd)[0].label).toBe('Забор');
    expect(createdShapes(fromEnd)[0].groupId).toBe(GROUP);
    // Отрезок начинается ровно в конце стены: проём [2..3].
    const fromStart = splitClosedPrimitivesByLine(
      sceneWith(WALL_POLYLINE, KEEPER),
      [WALL_POLYLINE.id],
      point(2, 6),
      point(2, 10),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(createdShapes(fromStart)).toHaveLength(1);
    expect(createdShapes(fromStart)[0].points).toEqual([
      point(3, 6),
      point(10, 6),
    ]);
    expectValid(fromEnd.scene);
    expectValid(fromStart.scene);
  });

  it('несколько пересечений открытой стены — три части', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(V_WALL),
      [V_WALL.id],
      point(1, 6),
      point(11, 6),
      { mode: 'window', windowSize: 1 },
    )!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(3);
    expect(parts[0].points).toEqual([point(2, 4), point(3.5, 5.5)]);
    expect(parts[1].points).toEqual([
      point(4.5, 6.5),
      point(6, 8),
      point(7.5, 6.5),
    ]);
    expect(parts[2].points).toEqual([point(8.5, 5.5), point(10, 4)]);
    // Средняя часть длиннее — подпись у неё.
    expect(parts[1].label).toBe('Изгородь');
    expect(parts[0].label).toBeUndefined();
    expect(parts[2].label).toBeUndefined();
    expectValid(result.scene);
  });

  it('замкнутая кривая-стена: окно даёт C-образную открытую дугу', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_CLOSED_PATH),
      [WALL_CLOSED_PATH.id],
      point(6, 0.5),
      point(6, 4),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.closed).toBe(false);
    expect(part.role).toBe(WALL);
    expect(part.width).toBe(0.24);
    expect(part.label).toBe('Стена');
    expect(part.points.length).toBeGreaterThanOrEqual(20);
    expect(part.points[0]).toEqual(point(7, 2.5));
    expect(part.points[part.points.length - 1]).toEqual(point(5, 2.5));
    expectClose(
      distance(part.points[0], part.points[part.points.length - 1]),
      2,
    );
    expect(pathToSvgD(part)).toContain(' C ');
    expectValid(result.scene);
  });

  it('открытая path-стена: окно даёт две части, подпись у длинной', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_OPEN_PATH),
      [WALL_OPEN_PATH.id],
      point(6, 10),
      point(6, 14),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.5);
      expect(part.opacity).toBe(0.9);
    }
    expect(parts[0].points[0]).toEqual(point(3, 12));
    expect(parts[0].points[parts[0].points.length - 1]).toEqual(point(5, 12));
    expect(parts[1].points[0]).toEqual(point(7, 12));
    expect(parts[1].points[parts[1].points.length - 1]).toEqual(point(11, 12));
    expectClose(
      distance(parts[0].points[parts[0].points.length - 1], parts[1].points[0]),
      2,
    );
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Дуга');
    expectValid(result.scene);
  });
});
