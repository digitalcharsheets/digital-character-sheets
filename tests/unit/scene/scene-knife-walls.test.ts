import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  makeEllipse,
  makeRect,
  parseSceneValue,
  pathToSvgD,
  primitiveBounds,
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
 * ─── LANDMARK: SCENE KNIFE: WALLS ─────────────────────────────────────────
 * Стена — контур, а не заливка: разрез превращает её в открытые части.
 * Круглая стена даёт две незакрытые `path`-дуги, прямоугольная/полигональная
 * — открытые `polyline` без крышек. Стиль, группа и ширина наследуются,
 * подпись остаётся у самой длинной части; результат проходит строгий разбор.
 * Открытые и кривые стены — в `scene-knife-open-walls.test.ts`, проёмы
 * «Окна» — в `scene-knife-window*.test.ts`.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const WALL = 'wall' as const;

/** Созданная часть стены: у всех частей есть точки и (у линий) толщина. */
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

function expectClose(actual: number, expected: number, tolerance = 0.15): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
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
const DONUT: SceneShapePrimitive = {
  id: 'sp_0000000006',
  kind: 'polygon',
  role: WALL,
  opacity: 1,
  label: 'Кольцо',
  points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
  holes: [[point(6, 6), point(8, 6), point(8, 8), point(6, 8)]],
};

describe('split: круглая стена → открытые дуги', () => {
  it('режет эллипс-стену на два незакрытых полукруга-дуги', () => {
    const source = sceneWith(WALL_ELLIPSE);
    const result = splitClosedPrimitivesByLine(
      source,
      [WALL_ELLIPSE.id],
      point(8, 0),
      point(8, 16),
    )!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([WALL_ELLIPSE.id]);
    expect(result.scene.primitives).toHaveLength(2);
    const parts = pathParts(result);
    expect(parts).toHaveLength(2);
    expect(result.createdIds).toEqual(parts.map((part) => part.id));
    // Никаких polygon-блоков: только открытые path-дуги.
    expect(
      result.scene.primitives.every((primitive) => primitive.kind === 'path'),
    ).toBe(true);
    for (const part of parts) {
      expect(part.closed).toBe(false);
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.24);
      expect(part.opacity).toBe(0.8);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(2);
      expect(part.points.length).toBeGreaterThanOrEqual(12);
      expect(pathToSvgD(part)).toContain(' C ');
    }
    // Подпись — у первой из равных половин.
    expect(parts[0].label).toBe('Башня');
    expect(parts[1].label).toBeUndefined();
    // Прямая x=8: положительная сторона (слева) первая; дуги не смыкаются в
    // замкнутый контур и идут от (8,5) до (8,11) каждая.
    const [left, right] = parts.map(primitiveBounds);
    expect(left.x).toBeCloseTo(5, 1);
    expect(left.x + left.w).toBeLessThanOrEqual(8.15);
    expect(left.y).toBeCloseTo(5, 1);
    expectClose(left.h, 6);
    expect(right.x).toBeGreaterThanOrEqual(7.85);
    expect(right.x + right.w).toBeCloseTo(11, 1);
    expect(right.y).toBeCloseTo(5, 1);
    // Опорные точки дуги — не только оси/ступеньки: есть диагональные.
    const diagonals = parts[0].points.filter(
      (anchor) => Math.abs(anchor.x - 8) > 0.5 && Math.abs(anchor.y - 8) > 0.5,
    );
    expect(diagonals.length).toBeGreaterThanOrEqual(4);
    expectSnapped(result.scene);
    expectValid(result.scene);
    // Вход не мутирован.
    expect(source.primitives).toEqual([WALL_ELLIPSE]);
  });

  it('не режет стену касанием и вне контура', () => {
    const ellipse = sceneWith(WALL_ELLIPSE);
    // y=5 — касание сверху: прямая не делит эллипс.
    expect(
      splitClosedPrimitivesByLine(
        ellipse,
        [WALL_ELLIPSE.id],
        point(0, 5),
        point(16, 5),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        ellipse,
        [WALL_ELLIPSE.id],
        point(0, 0),
        point(0, 16),
      ),
    ).toBeNull();

    const rect = sceneWith(WALL_RECT);
    // Вдоль верхнего ребра и мимо прямоугольника.
    expect(
      splitClosedPrimitivesByLine(
        rect,
        [WALL_RECT.id],
        point(0, 2),
        point(16, 2),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        rect,
        [WALL_RECT.id],
        point(0, 0),
        point(0, 16),
      ),
    ).toBeNull();
    // Вырожденные входы — безопасный null.
    expect(
      splitClosedPrimitivesByLine(
        rect,
        [WALL_RECT.id],
        point(6, 6),
        point(6, 6),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        rect,
        [WALL_RECT.id],
        point(Number.NaN, 0),
        point(6, 12),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(rect, [], point(6, 0), point(6, 12)),
    ).toBeNull();
  });
});

describe('split: прямоугольная и полигональная стены', () => {
  it('режет прямоугольную стену на две открытые polyline без крышек', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_RECT),
      [WALL_RECT.id],
      point(6, 0),
      point(6, 12),
    )!;
    expect(result.cutIds).toEqual([WALL_RECT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(2);
    expect(parts.every((part) => part.kind === 'polyline')).toBe(true);
    for (const part of parts) {
      expect(part.role).toBe(WALL);
      expect(part.width).toBe(0.24);
      expect(part.opacity).toBe(0.6);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(part).not.toHaveProperty('closed');
      expect(part).not.toHaveProperty('holes');
    }
    const [left, right] = parts;
    expect(left.points).toEqual([
      point(6, 10),
      point(2, 10),
      point(2, 2),
      point(6, 2),
    ]);
    expect(right.points).toEqual([
      point(6, 2),
      point(10, 2),
      point(10, 10),
      point(6, 10),
    ]);
    // Части равны — подпись у первой.
    expect(left.label).toBe('Комната');
    expect(right.label).toBeUndefined();
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectSnapped(result.scene);
    expectValid(result.scene);
  });

  it('подпись уходит длинной части, а не первой', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_RECT),
      [WALL_RECT.id],
      point(3, 0),
      point(3, 12),
    )!;
    const [left, right] = createdShapes(result);
    expect(primitiveBounds(left)).toMatchObject({ x: 2, w: 1 });
    expect(primitiveBounds(right)).toMatchObject({ x: 3, w: 7 });
    expect(left.label).toBeUndefined();
    expect(right.label).toBe('Комната');
    expectValid(result.scene);
  });

  it('одна сторона схлопнулась после привязки — одна открытая часть', () => {
    // Прямая x+y=4.2 срезает угол (2,2); обе точки пересечения привязались к
    // (2,2), поэтому угол исчез, а остался один открытый контур-петля.
    const result = splitClosedPrimitivesByLine(
      sceneWith(WALL_RECT),
      [WALL_RECT.id],
      point(0, 4.2),
      point(4.2, 0),
    )!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(1);
    expect(parts[0].kind).toBe('polyline');
    expect(parts[0].points[0]).toEqual(point(2, 2));
    expect(parts[0].points[parts[0].points.length - 1]).toEqual(point(2, 2));
    expect(primitiveBounds(parts[0])).toEqual({ x: 2, y: 2, w: 8, h: 8 });
    expect(parts[0].label).toBe('Комната');
    expectValid(result.scene);
  });

  it('режет полигон-стену с дыркой: дырка остаётся замкнутой обводкой', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(DONUT),
      [DONUT.id],
      point(4, 0),
      point(4, 14),
    )!;
    expect(result.cutIds).toEqual([DONUT.id]);
    const parts = createdShapes(result);
    expect(parts).toHaveLength(3);
    expect(parts.every((part) => part.kind === 'polyline')).toBe(true);
    // Левый и правый куски внешнего контура открыты, дырка — замкнутая
    // обводка (первая точка повторена в конце), без polygon-блока.
    expect(parts[0].points).toEqual([
      point(4, 12),
      point(2, 12),
      point(2, 2),
      point(4, 2),
    ]);
    expect(parts[1].points).toEqual([
      point(4, 2),
      point(12, 2),
      point(12, 12),
      point(4, 12),
    ]);
    expect(parts[2].points).toEqual([
      point(6, 6),
      point(8, 6),
      point(8, 8),
      point(6, 8),
      point(6, 6),
    ]);
    // Подпись — у самой длинной части (правый кусок).
    expect(parts[0].label).toBeUndefined();
    expect(parts[1].label).toBe('Кольцо');
    expect(parts[2].label).toBeUndefined();
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    expectSnapped(result.scene);
    expectValid(result.scene);
  });
});
