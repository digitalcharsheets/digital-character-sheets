import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makeLabel,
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
 * ─── LANDMARK: SCENE KNIFE: OPEN WALLS ────────────────────────────────────
 * Нож режет и открытые стены: замкнутая кривая-стена становится открытыми
 * `path`-дугами, открытая polyline — двумя `polyline`, открытая кривая —
 * двумя открытыми `path`. Толщина (`width`), стиль и группа наследуются;
 * подпись остаётся у длинной части. Замкнутые стены — в
 * `scene-knife-walls.test.ts`.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const WALL = 'wall' as const;
const GROUP = 'grp_0000000001';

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

function expectSnapped(record: SceneRecord): void {
  for (const primitive of record.primitives) {
    if (primitive.kind === 'label' || !('points' in primitive)) continue;
    for (const vertex of primitive.points) {
      expect(Number.isInteger(vertex.x * 2)).toBe(true);
      expect(Number.isInteger(vertex.y * 2)).toBe(true);
    }
  }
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

function pathParts(result: SplitClosedPrimitivesResult): ScenePathPrimitive[] {
  return createdShapes(result).filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

const WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(3, 3), point(9, 3), point(9, 9), point(3, 9)], {
    role: WALL,
    closed: true,
    label: 'Стена',
    opacity: 0.7,
  }),
  id: 'sp_0000000003',
};
const WALL_OPEN_POLYLINE: PolylineShape = {
  id: 'sp_0000000004',
  kind: 'polyline',
  role: WALL,
  opacity: 0.7,
  label: 'Забор',
  width: 0.4,
  groupId: GROUP,
  points: [point(2, 10), point(14, 10)],
};
const KEEPER: SceneShapePrimitive = {
  ...makeRect(GRID, point(18, 2), point(22, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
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

describe('split: кривые и открытые стены', () => {
  it('режет замкнутую кривую-стену на открытые path-дуги', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_CLOSED_PATH),
      [WALL_CLOSED_PATH.id],
      point(6, 0),
      point(6, 12),
    )!;
    expect(result.cutIds).toEqual([WALL_CLOSED_PATH.id]);
    const parts = pathParts(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.24);
      expect(part.opacity).toBe(0.7);
      expect(part.points.length).toBeGreaterThanOrEqual(12);
    }
    expect(parts.filter((part) => part.label === 'Стена')).toHaveLength(1);
    expect(pathToSvgD(parts[0])).toContain(' C ');
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectSnapped(result.scene);
    expectValid(result.scene);
  });

  it('режет открытую polyline-стену, сохраняя толщину, стиль и группу', () => {
    const source = sceneWith(WALL_OPEN_POLYLINE, KEEPER);
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_OPEN_POLYLINE.id],
      point(6, 0),
      point(6, 12),
    )!;
    expect(result.cutIds).toEqual([WALL_OPEN_POLYLINE.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part.points)).toEqual([
      [point(2, 10), point(6, 10)],
      [point(6, 10), point(14, 10)],
    ]);
    for (const part of parts) {
      expect(part.kind).toBe('polyline');
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.4);
      expect(part.opacity).toBe(0.7);
      expect(part.groupId).toBe(GROUP);
    }
    // Длинная часть (справа) получает подпись.
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Забор');
    // Сосед по группе остался нетронутым, группа не распалась.
    expect(
      result.scene.primitives.find((primitive) => primitive.id === KEEPER.id),
    ).toEqual(KEEPER);
    expectValid(result.scene);
  });

  it('режет открытую path-стену на два открытых path', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_OPEN_PATH),
      [WALL_OPEN_PATH.id],
      point(6, 0),
      point(6, 14),
    )!;
    expect(result.cutIds).toEqual([WALL_OPEN_PATH.id]);
    const parts = pathParts(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.5);
      expect(part.opacity).toBe(0.9);
    }
    expect(parts[0].points[0]).toEqual(point(3, 12));
    expect(parts[0].points[parts[0].points.length - 1]).toEqual(point(6, 12));
    expect(parts[1].points[0]).toEqual(point(6, 12));
    expect(parts[1].points[parts[1].points.length - 1]).toEqual(point(11, 12));
    // Правый кусок длиннее — подпись у него.
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Дуга');
    expectSnapped(result.scene);
    expectValid(result.scene);
  });

  it('не режет открытую стену мимо и вдоль неё; метка и не-стена не трогаются', () => {
    const open = sceneWith(WALL_OPEN_POLYLINE, KEEPER);
    // Открытая стена на y=10, прямая y=4 её не задевает.
    expect(
      splitClosedPrimitivesByLine(
        open,
        [WALL_OPEN_POLYLINE.id],
        point(0, 4),
        point(16, 4),
      ),
    ).toBeNull();
    // Прямая совпадает с самой стеной — резать нечего.
    expect(
      splitClosedPrimitivesByLine(
        open,
        [WALL_OPEN_POLYLINE.id],
        point(0, 10),
        point(16, 10),
      ),
    ).toBeNull();

    // Метка и открытая не-стена не режутся.
    const label = makeLabel(GRID, point(6, 6), 'Метка');
    const decor = makePolyline([point(2, 6), point(10, 6)], 'decor');
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(label, decor),
        [label.id, decor.id],
        point(6, 0),
        point(6, 12),
      ),
    ).toBeNull();
    // Вырожденный отрезок.
    expect(
      splitClosedPrimitivesByLine(
        open,
        [WALL_OPEN_POLYLINE.id],
        point(6, 10),
        point(6, 10),
      ),
    ).toBeNull();
    expectValid(open);
  });
});
