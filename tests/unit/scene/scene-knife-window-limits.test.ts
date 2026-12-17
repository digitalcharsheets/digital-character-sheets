import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makeEllipse,
  makeLabel,
  makeRect,
  parseSceneValue,
  splitClosedPrimitivesByLine,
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
 * ─── LANDMARK: SCENE KNIFE: WINDOW LIMITS ─────────────────────────────────
 * Границы режима «Окно»: `windowSize` зажимается в 0.5…5 (по умолчанию 1),
 * слишком большой проём не съедает стену молча, дырка polygon-стены остаётся
 * обводкой, а не-стены и метки в режиме окна не трогаются вовсе.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const WALL = 'wall' as const;

type KnifeShape = SceneShapePrimitive & {
  points: ScenePoint[];
  width?: number;
  closed?: boolean;
};

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

function expectValid(record: SceneRecord): void {
  expect(() => parseSceneValue(record, null, true)).not.toThrow();
}

function length(points: readonly ScenePoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
  }
  return total;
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

const WALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), WALL)!,
  id: 'sp_0000000002',
  label: 'Комната',
};
const SMALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(3, 3), WALL)!,
  id: 'sp_0000000012',
};
const DONUT: SceneShapePrimitive = {
  id: 'sp_0000000008',
  kind: 'polygon',
  role: WALL,
  opacity: 1,
  label: 'Кольцо',
  points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
  holes: [[point(6, 6), point(8, 6), point(8, 8), point(6, 8)]],
};
const FLOOR_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(8, 8), 'floor')!,
  id: 'sp_0000000006',
  label: 'Пол',
};
const WATER_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(10, 2), point(16, 8), 'water')!,
  id: 'sp_0000000007',
};

describe('window: размеры и границы', () => {
  it('windowSize зажимается в 0.5…5, по умолчанию 1', () => {
    const gapFor = (options: { windowSize?: number }): number => {
      const result = splitClosedPrimitivesByLine(
        sceneWith(WALL_RECT),
        [WALL_RECT.id],
        point(6, 0.5),
        point(6, 4),
        { mode: 'window', ...options },
      )!;
      const [part] = createdShapes(result);
      return 32 - length(part.points);
    };
    expect(gapFor({ windowSize: 0.1 })).toBeCloseTo(0.5, 5);
    expect(gapFor({ windowSize: 10 })).toBeCloseTo(5, 5);
    expect(gapFor({ windowSize: Number.NaN })).toBeCloseTo(1, 5);
    expect(gapFor({})).toBeCloseTo(1, 5);
    // Проём больше периметра съедает стену целиком — она не меняется.
    expect(
      splitClosedPrimitivesByLine(
        sceneWith(SMALL_RECT),
        [SMALL_RECT.id],
        point(2.5, 1),
        point(2.5, 3),
        { mode: 'window', windowSize: 5 },
      ),
    ).toBeNull();
  });

  it('полигон-стена с дыркой: проём в контуре, дырка остаётся обводкой', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(DONUT),
      [DONUT.id],
      point(3, 1),
      point(3, 4),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result.cutIds).toEqual([DONUT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.kind === 'polyline')).toBe(true);
    expect(parts[0].points).toEqual([
      point(4, 2),
      point(12, 2),
      point(12, 12),
      point(2, 12),
      point(2, 2),
    ]);
    expect(parts[1].points).toEqual([
      point(6, 6),
      point(8, 6),
      point(8, 8),
      point(6, 8),
      point(6, 6),
    ]);
    expect(parts[0].label).toBe('Кольцо');
    expect(parts[1].label).toBeUndefined();
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValid(result.scene);
  });

  it('окно игнорирует не-стены и метки', () => {
    const label = makeLabel(GRID, point(12, 12), 'Метка');
    const source = sceneWith(FLOOR_RECT, WATER_ELLIPSE, label);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FLOOR_RECT.id, WATER_ELLIPSE.id, label.id],
        point(4, 0),
        point(4, 14),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
    // В смешанной сцене режется только стена; пол остаётся как был.
    const mixed = sceneWith(FLOOR_RECT, WALL_RECT);
    const result = splitClosedPrimitivesByLine(
      mixed,
      [FLOOR_RECT.id, WALL_RECT.id],
      point(6, 0.5),
      point(6, 4),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result.cutIds).toEqual([WALL_RECT.id]);
    expect(result.createdIds).toHaveLength(1);
    expect(
      result.scene.primitives.find(
        (primitive) => primitive.id === FLOOR_RECT.id,
      ),
    ).toEqual(FLOOR_RECT);
    expect(
      splitClosedPrimitivesByLine(
        mixed,
        [FLOOR_RECT.id],
        point(6, 0.5),
        point(6, 4),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
    expectValid(result.scene);
  });

  it('вырожденный отрезок и пустые ids — null', () => {
    const source = sceneWith(WALL_RECT);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(6, 6),
        point(6, 6),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(Number.NaN, 0),
        point(6, 12),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(source, [], point(6, 0), point(6, 12), {
        mode: 'window',
      }),
    ).toBeNull();
  });
});
