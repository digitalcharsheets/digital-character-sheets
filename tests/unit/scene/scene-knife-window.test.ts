import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makeEllipse,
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
 * ─── LANDMARK: SCENE KNIFE: WINDOW ────────────────────────────────────────
 * Режим «Окно»: конечный отрезок a–b пересекает стену, в каждом пересечении
 * вырезается участок длиной `windowSize` клеток по длине контура, остаток
 * становится открытыми частями (замкнутая стена — C-образной дугой, а
 * отрезок через обе стороны — двумя дугами/кусками с двумя проёмами).
 * Открытые и кривые стены — в `scene-knife-window-open.test.ts`, лимиты,
 * дырки и не-стены — в `scene-knife-window-limits.test.ts`.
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

function expectClose(actual: number, expected: number, tolerance = 0.25): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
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

const WALL_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), WALL)!,
  id: 'sp_0000000001',
  label: 'Башня',
  opacity: 0.8,
  dash: true,
  dashSpacing: 2,
};
const WALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), WALL)!,
  id: 'sp_0000000002',
  label: 'Комната',
  opacity: 0.6,
  dash: true,
  dashSpacing: 3,
};

describe('window: круглая стена', () => {
  it('вырезает проём в круглой стене: одна открытая дуга с проёмом', () => {
    const source = sceneWith(WALL_ELLIPSE);
    // Отрезок снаружи (4,8) внутрь (8,8) пересекает контур один раз — в (5,8).
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_ELLIPSE.id],
      point(4, 8),
      point(8, 8),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([WALL_ELLIPSE.id]);
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.closed).toBe(false);
    expect(part.role).toBe(WALL);
    expect(part.width).toBe(0.24);
    expect(part.opacity).toBe(0.8);
    expect(part.dash).toBe(true);
    expect(part.dashSpacing).toBe(2);
    expect(part.label).toBe('Башня');
    expect(part.points.length).toBeGreaterThanOrEqual(16);
    expect(pathToSvgD(part)).toContain(' C ');
    // Концы дуги не смыкаются: проём вокруг (5,8) длиной 2.
    const first = part.points[0];
    const last = part.points[part.points.length - 1];
    expect(first).toEqual(point(5, 7));
    expect(last).toEqual(point(5, 9));
    expect(distance(first, last)).toBeCloseTo(2, 5);
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectValid(result.scene);
    expect(source.primitives).toEqual([WALL_ELLIPSE]);
  });

  it('длина проёма растёт с windowSize 1/2/3', () => {
    const gaps: number[] = [];
    for (const windowSize of [1, 2, 3]) {
      const result = splitClosedPrimitivesByLine(
        sceneWith(WALL_ELLIPSE),
        [WALL_ELLIPSE.id],
        point(4, 8),
        point(8, 8),
        { mode: 'window', windowSize },
      )!;
      const parts = paths(result);
      expect(parts).toHaveLength(1);
      const first = parts[0].points[0];
      const last = parts[0].points[parts[0].points.length - 1];
      // Проём симметричен относительно (5,8): концы на x=5 или x=5.5.
      expectClose(distance(first, last), windowSize, 0.3);
      gaps.push(distance(first, last));
      expectValid(result.scene);
    }
    expect(gaps[0]).toBeLessThan(gaps[1]);
    expect(gaps[1]).toBeLessThan(gaps[2]);
  });

  it('отрезок поперёк обеих сторон — две дуги и два проёма', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_ELLIPSE),
      [WALL_ELLIPSE.id],
      point(2, 8),
      point(14, 8),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.24);
    }
    // Разрезы на (5,8) и (11,8): нижняя и верхняя дуги, каждая с концами
    // на y=7/y=9; проёмы слева и справа длиной 2.
    const first = parts[0].points;
    const second = parts[1].points;
    expect(first[0]).toEqual(point(11, 9));
    expect(first[first.length - 1]).toEqual(point(5, 9));
    expect(second[0]).toEqual(point(5, 7));
    expect(second[second.length - 1]).toEqual(point(11, 7));
    expectClose(distance(first[first.length - 1], second[0]), 2);
    expectClose(distance(second[second.length - 1], first[0]), 2);
    // Подпись — ровно у одной, самой длинной части.
    expect(parts.filter((part) => part.label === 'Башня')).toHaveLength(1);
    const longest = length(parts[0].points) >= length(parts[1].points) ? 0 : 1;
    expect(parts[longest].label).toBe('Башня');
    expectValid(result.scene);
  });

  it('отрезок внутри или мимо контура не режет круглую стену', () => {
    const source = sceneWith(WALL_ELLIPSE);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_ELLIPSE.id],
        point(6, 6),
        point(7, 7),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_ELLIPSE.id],
        point(0, 0),
        point(1, 1),
        { mode: 'window' },
      ),
    ).toBeNull();
  });
});

describe('window: прямоугольная стена', () => {
  it('вырезает проём в прямоугольной стене — открытый polyline', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_RECT),
      [WALL_RECT.id],
      point(6, 0.5),
      point(6, 4),
      { mode: 'window', windowSize: 2 },
    )!;
    expect(result.cutIds).toEqual([WALL_RECT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.kind).toBe('polyline');
    expect(part.role).toBe(WALL);
    expect(part.width).toBe(0.24);
    expect(part.opacity).toBe(0.6);
    expect(part.dash).toBe(true);
    expect(part.dashSpacing).toBe(3);
    expect(part).not.toHaveProperty('closed');
    expect(part.label).toBe('Комната');
    // Верхняя сторона 2..10, проём вокруг x=6 длиной 2: (5,2)-(7,2).
    expect(part.points).toEqual([
      point(7, 2),
      point(10, 2),
      point(10, 10),
      point(2, 10),
      point(2, 2),
      point(5, 2),
    ]);
    expect(32 - length(part.points)).toBeCloseTo(2, 5);
    expectValid(result.scene);
  });

  it('отрезок через обе стены — два открытых куска и два проёма', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_RECT),
      [WALL_RECT.id],
      point(1, 6),
      point(11, 6),
      { mode: 'window', windowSize: 2 },
    )!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts[0].points).toEqual([
      point(10, 7),
      point(10, 10),
      point(2, 10),
      point(2, 7),
    ]);
    expect(parts[1].points).toEqual([
      point(2, 5),
      point(2, 2),
      point(10, 2),
      point(10, 5),
    ]);
    expect(parts[0].label).toBe('Комната');
    expect(parts[1].label).toBeUndefined();
    expectClose(distance(parts[0].points[3], parts[1].points[0]), 2);
    expectClose(distance(parts[1].points[3], parts[0].points[0]), 2);
    expect(32 - length(parts[0].points) - length(parts[1].points)).toBeCloseTo(
      4,
      5,
    );
    expectValid(result.scene);
  });

  it('отрезок внутри или мимо прямоугольной стены не режет её', () => {
    const source = sceneWith(WALL_RECT);
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(4, 4),
        point(6, 6),
        { mode: 'window' },
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [WALL_RECT.id],
        point(0, 0),
        point(1, 1),
        { mode: 'window' },
      ),
    ).toBeNull();
  });
});
