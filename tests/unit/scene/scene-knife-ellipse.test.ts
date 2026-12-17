import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  isKnifeEligible,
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
 * ─── LANDMARK: SCENE KNIFE: FILLED ELLIPSE ────────────────────────────────
 * Заполненный эллипс (не-стена) режется на две ЗАМКНУТЫЕ `path`-половины:
 * плавная дуга (Catmull-Rom по опорным точкам на сетке 0.5) + прямая хорда с
 * промежуточными точками. 32-угольной лестницы и polygon-блоков нет.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const GROUP = 'grp_0000000002';

function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = scene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

function expectValid(record: SceneRecord): void {
  expect(() => parseSceneValue(record, null, true)).not.toThrow();
}

function expectClose(actual: number, expected: number, tolerance = 0.15): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function createdPaths(
  result: SplitClosedPrimitivesResult,
): ScenePathPrimitive[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter(
    (primitive): primitive is ScenePathPrimitive =>
      primitive.kind === 'path' && created.has(primitive.id),
  );
}

const FILLED: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000001',
  label: 'Озеро',
  opacity: 0.7,
  dash: true,
  dashSpacing: 3,
  groupId: GROUP,
};
const KEEPER: SceneShapePrimitive = {
  ...makeRect(GRID, point(16, 2), point(20, 4), 'floor')!,
  id: 'sp_0000000009',
  groupId: GROUP,
};

describe('split: заполненный эллипс → плавные замкнутые половины', () => {
  it('режет круг по горизонтали на две closed path с дугой и хордой', () => {
    const source = sceneWith(FILLED, KEEPER);
    const result = splitClosedPrimitivesByLine(
      source,
      [FILLED.id],
      point(0, 8),
      point(16, 8),
    )!;
    expect(result.cutIds).toEqual([FILLED.id]);
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    expect(result.createdIds).toEqual(parts.map((part) => part.id));
    expect(
      result.scene.primitives.some((primitive) => primitive.kind === 'polygon'),
    ).toBe(false);
    for (const part of parts) {
      expect(part.closed).toBe(true);
      expect(part.role).toBe('water');
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(part.groupId).toBe(GROUP);
      expect(part).not.toHaveProperty('width');
      expect(part.points.length).toBeGreaterThanOrEqual(14);
      expect(part.points.length).toBeLessThanOrEqual(64);
      // Плавная кривая: Catmull-Rom даёт кубические Безье, а не ломаную.
      expect(pathToSvgD(part)).toContain(' C ');
      // Все опорные точки на сетке 0.5 и без подряд идущих дублей.
      for (let index = 0; index < part.points.length; index += 1) {
        const vertex = part.points[index];
        expect(Number.isInteger(vertex.x * 2)).toBe(true);
        expect(Number.isInteger(vertex.y * 2)).toBe(true);
        if (index > 0) {
          expect(vertex).not.toEqual(part.points[index - 1]);
        }
      }
      // Хорда на y=8: несколько точек на прямой от x=5 до x=11.
      const chord = part.points.filter(
        (anchor) => Math.abs(anchor.y - 8) < 1e-9,
      );
      expect(chord.length).toBeGreaterThanOrEqual(4);
      expect(Math.min(...chord.map((anchor) => anchor.x))).toBeCloseTo(5, 1);
      expect(Math.max(...chord.map((anchor) => anchor.x))).toBeCloseTo(11, 1);
      // Точки дуги лежат около окружности радиуса 3, а не ступенькой.
      const arc = part.points.filter((anchor) => Math.abs(anchor.y - 8) >= 0.5);
      expect(arc.length).toBeGreaterThanOrEqual(12);
      for (const anchor of arc) {
        expect(Math.hypot(anchor.x - 8, anchor.y - 8)).toBeGreaterThan(2.5);
        expect(Math.hypot(anchor.x - 8, anchor.y - 8)).toBeLessThan(3.3);
      }
    }
    // Прямая y=8: положительная сторона (низ) первая; области равны —
    // подпись у первой.
    const [bottom, top] = parts.map(primitiveBounds);
    expect(bottom.y).toBeGreaterThan(7.9);
    expect(bottom.y + bottom.h).toBeLessThan(11.2);
    expectClose(bottom.y + bottom.h / 2, 9.5);
    expect(top.y).toBeGreaterThan(4.8);
    expect(top.y + top.h).toBeLessThan(8.15);
    expectClose(top.y + top.h / 2, 6.5);
    expect(parts[0].label).toBe('Озеро');
    expect(parts[1].label).toBeUndefined();
    expectValid(result.scene);
    // Вход не мутирован.
    expect(source.primitives).toEqual([FILLED, KEEPER]);
  });

  it('режет круг по вертикали: положительная (левая) половина первая', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(FILLED, KEEPER),
      [FILLED.id],
      point(8, 0),
      point(8, 16),
    )!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    const [left, right] = parts.map(primitiveBounds);
    expectClose(left.x + left.w / 2, 6.5, 0.2);
    expectClose(right.x + right.w / 2, 9.5, 0.2);
    expectClose(left.y + left.h / 2, 8, 0.2);
    expectClose(right.y + right.h / 2, 8, 0.2);
    expect(left.x).toBeCloseTo(5, 1);
    expect(right.x + right.w).toBeCloseTo(11, 1);
    // Хорда вертикальная: точки x=8 от y=5 до y=11.
    for (const part of parts) {
      const chord = part.points.filter(
        (anchor) => Math.abs(anchor.x - 8) < 1e-9,
      );
      expect(chord.length).toBeGreaterThanOrEqual(4);
      expect(Math.min(...chord.map((anchor) => anchor.y))).toBeCloseTo(5, 1);
      expect(Math.max(...chord.map((anchor) => anchor.y))).toBeCloseTo(11, 1);
    }
    expect(parts[0].label).toBe('Озеро');
    expect(parts[1].label).toBeUndefined();
    expectValid(result.scene);
  });

  it('режет по диагонали: половины по сторонам прямой, хорда вдоль неё', () => {
    const result = splitClosedPrimitivesByLine(
      sceneWith(FILLED, KEEPER),
      [FILLED.id],
      point(4, 4),
      point(12, 12),
    )!;
    const parts = createdPaths(result);
    expect(parts).toHaveLength(2);
    // Прямая y=x: положительная сторона — где y > x.
    const side = (part: ScenePathPrimitive): number =>
      part.points.reduce((sum, anchor) => sum + (anchor.y - anchor.x), 0);
    expect(side(parts[0])).toBeGreaterThan(0);
    expect(side(parts[1])).toBeLessThan(0);
    // Пересечения y=x с окружностью привязаны к (10,10) и (6,6).
    for (const part of parts) {
      expect(
        part.points.some((anchor) => anchor.x === 10 && anchor.y === 10),
      ).toBe(true);
      expect(
        part.points.some((anchor) => anchor.x === 6 && anchor.y === 6),
      ).toBe(true);
    }
    expect(parts[0].label).toBe('Озеро');
    expect(parts[1].label).toBeUndefined();
    expectValid(result.scene);
  });

  it('касание/промах не режут заполненный эллипс; окно его не трогает', () => {
    const source = sceneWith(FILLED, KEEPER);
    // y=5 — касание сверху.
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FILLED.id],
        point(0, 5),
        point(16, 5),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FILLED.id],
        point(0, 0),
        point(0, 16),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FILLED.id],
        point(8, 8),
        point(8, 8),
      ),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FILLED.id],
        point(Number.NaN, 0),
        point(8, 16),
      ),
    ).toBeNull();
    // Режим «Окно» режет только стены: заполненный эллипс не трогается.
    expect(
      splitClosedPrimitivesByLine(
        source,
        [FILLED.id],
        point(0, 8),
        point(16, 8),
        { mode: 'window', windowSize: 2 },
      ),
    ).toBeNull();
    expect(isKnifeEligible(FILLED, 'split')).toBe(true);
    expect(isKnifeEligible(FILLED, 'window')).toBe(false);
  });

  it('почти касательная прямая: одна половина схлопнулась — одна closed path', () => {
    // x=5.01: точки пересечения привязались к (5,8), малая половина
    // выродилась; остаётся почти целый эллипс одной замкнутой кривой.
    const result = splitClosedPrimitivesByLine(
      sceneWith(FILLED, KEEPER),
      [FILLED.id],
      point(5.01, 0),
      point(5.01, 16),
    )!;
    expect(result).not.toBeNull();
    const parts = createdPaths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.closed).toBe(true);
    expect(part.label).toBe('Озеро');
    expect(part.groupId).toBe(GROUP);
    // Дублей концов нет: иначе нулевой сегмент Catmull-Rom дал бы петлю.
    expect(part.points[0]).toEqual(point(5, 8));
    expect(part.points[part.points.length - 1]).not.toEqual(point(5, 8));
    for (let index = 1; index < part.points.length; index += 1) {
      expect(part.points[index]).not.toEqual(part.points[index - 1]);
    }
    const bounds = primitiveBounds(part);
    expectClose(bounds.x, 4.96, 0.15);
    expectClose(bounds.y, 4.96, 0.15);
    expectClose(bounds.w, 6.07, 0.2);
    expectClose(bounds.h, 6.07, 0.2);
    expect(pathToSvgD(part)).toContain(' C ');
    expectValid(result.scene);
  });
});
