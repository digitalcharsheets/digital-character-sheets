import { describe, expect, it } from 'vitest';

import {
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import {
  arcLengthOf,
  createdArcs,
  createdPolylines as createdShapes,
  KNIFE_WALL_DONUT as DONUT,
  expectBoundsClose,
  expectValidScene,
  point,
  sceneWith,
  splitWallAt as splitWall,
  KNIFE_WALL_ELLIPSE as WALL_ELLIPSE,
  KNIFE_WALL_RECT as WALL_RECT,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WALLS ─────────────────────────────────────────
 * Стена — контур, а не заливка: разрез превращает её в открытые части.
 * Круглая стена (`ellipse`) даёт две незакрытые `arc` с точными углами и
 * концами (off-grid, без крышек/заливки), прямоугольная/полигональная — по
 * старому открытые `polyline` с привязкой к 0.5. Стиль, группа, толщина и
 * подпись (у самой длинной части) наследуются; результат проходит strict v7.
 * Открытые и кривые стены — в `scene-knife-open-walls.test.ts`, проёмы
 * «Окна» — в `scene-knife-window*.test.ts`.
 */

const WALL = 'wall' as const;

function expectSnapped(record: SplitClosedPrimitivesResult['scene']): void {
  for (const primitive of record.primitives) {
    if (primitive.kind === 'label' || !('points' in primitive)) continue;
    for (const vertex of primitive.points) {
      expect(Number.isInteger(vertex.x * 2)).toBe(true);
      expect(Number.isInteger(vertex.y * 2)).toBe(true);
    }
  }
}

describe('split: круглая стена (ellipse) → открытые arc', () => {
  it('режет эллипс-стену на две открытые дуги без крышек и заливки', () => {
    const source = sceneWith(WALL_ELLIPSE);
    const result = splitWall(WALL_ELLIPSE, point(8, 0), point(8, 16))!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([WALL_ELLIPSE.id]);
    expect(result.scene.primitives).toHaveLength(2);
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    expect(result.createdIds).toEqual(arcs.map((part) => part.id));
    // Никаких polygon-блоков и path-ломаных: только открытые дуги.
    expect(
      result.scene.primitives.every((primitive) => primitive.kind === 'arc'),
    ).toBe(true);
    // Прямая x=8: положительная сторона (слева) первая.
    const [left, right] = arcs;
    expect(left).toMatchObject({
      kind: 'arc',
      role: WALL,
      opacity: 0.8,
      dash: true,
      dashSpacing: 2,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 90,
      end: 270,
      closed: false,
      width: 0.24,
      label: 'Башня',
    });
    expect(right).toMatchObject({
      kind: 'arc',
      role: WALL,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 3,
      start: 270,
      end: 450,
      closed: false,
      width: 0.24,
    });
    // Равные половины — подпись у первой.
    expect(right.label).toBeUndefined();
    // Открытые полукруги: по половине окружности, без замыкания в круг.
    expect(arcLengthOf(left)).toBeCloseTo(Math.PI * 3, 9);
    expect(arcLengthOf(right)).toBeCloseTo(Math.PI * 3, 9);
    expectBoundsClose(primitiveBounds(left), { x: 5, y: 5, w: 3, h: 6 });
    expectBoundsClose(primitiveBounds(right), { x: 8, y: 5, w: 3, h: 6 });
    expectValidScene(result.scene);
    // Вход не мутирован.
    expect(source.primitives).toEqual([WALL_ELLIPSE]);
  });

  it('внецентровый разрез: концы точные (off-grid), подпись у длинной дуги', () => {
    const result = splitWall(WALL_ELLIPSE, point(0, 7), point(16, 7))!;
    const arcs = createdArcs(result);
    expect(arcs).toHaveLength(2);
    const [big, small] = arcs;
    const delta = (Math.asin(1 / 3) * 180) / Math.PI;
    // Положительная сторона y>7 — большая (нижняя) дуга, она первая.
    expect(big.start).toBeCloseTo(360 - delta, 9);
    expect(big.end).toBeCloseTo(540 + delta, 9);
    expect(small.start).toBeCloseTo(180 + delta, 9);
    expect(small.end).toBeCloseTo(360 - delta, 9);
    expect(big.label).toBe('Башня');
    expect(small.label).toBeUndefined();
    // Концы — точные точки пересечения с прямой y=7, не на сетке 0.5.
    const contact = {
      x: 8 - 3 * Math.sqrt(8 / 9),
      y: 7,
    };
    const smallBounds = primitiveBounds(small);
    expect(smallBounds.x).toBeCloseTo(contact.x, 9);
    expect(smallBounds.y).toBeCloseTo(5, 9);
    expect(smallBounds.x + smallBounds.w).toBeCloseTo(16 - contact.x, 9);
    expect(smallBounds.y + smallBounds.h).toBeCloseTo(7, 9);
    expect(Number.isInteger(contact.x * 2)).toBe(false);
    expect(arcLengthOf(big)).toBeGreaterThan(arcLengthOf(small));
    expect(arcLengthOf(big) + arcLengthOf(small)).toBeCloseTo(
      2 * Math.PI * 3,
      6,
    );
    expectValidScene(result.scene);
  });

  it('не режет стену касанием, мимо и вырожденными входами', () => {
    const ellipse = sceneWith(WALL_ELLIPSE);
    // y=5 — касание сверху: прямая не делит эллипс.
    expect(splitWall(WALL_ELLIPSE, point(0, 5), point(16, 5))).toBeNull();
    expect(splitWall(WALL_ELLIPSE, point(0, 0), point(0, 16))).toBeNull();
    expect(splitWall(WALL_ELLIPSE, point(6, 6), point(6, 6))).toBeNull();
    expect(
      splitWall(WALL_ELLIPSE, point(Number.NaN, 0), point(8, 16)),
    ).toBeNull();
    expect(
      splitClosedPrimitivesByLine(ellipse, [], point(8, 0), point(8, 16)),
    ).toBeNull();

    // Вдоль верхнего ребра и мимо прямоугольника.
    expect(splitWall(WALL_RECT, point(0, 2), point(16, 2))).toBeNull();
    expect(splitWall(WALL_RECT, point(0, 0), point(0, 16))).toBeNull();
    expect(splitWall(WALL_RECT, point(6, 6), point(6, 6))).toBeNull();
    expect(splitWall(WALL_RECT, point(Number.NaN, 0), point(6, 12))).toBeNull();
  });
});

describe('split: прямоугольная и полигональная стены (старое поведение)', () => {
  it('режет прямоугольную стену на две открытые polyline без крышек', () => {
    const result = splitWall(WALL_RECT, point(6, 0), point(6, 12))!;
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
    expectValidScene(result.scene);
  });

  it('подпись уходит длинной части, а не первой', () => {
    const result = splitWall(WALL_RECT, point(3, 0), point(3, 12))!;
    const [left, right] = createdShapes(result);
    expect(primitiveBounds(left)).toMatchObject({ x: 2, w: 1 });
    expect(primitiveBounds(right)).toMatchObject({ x: 3, w: 7 });
    expect(left.label).toBeUndefined();
    expect(right.label).toBe('Комната');
    expectValidScene(result.scene);
  });

  it('одна сторона схлопнулась после привязки — одна открытая часть', () => {
    // Прямая x+y=4.2 срезает угол (2,2); обе точки пересечения привязались к
    // (2,2), поэтому угол исчез, а остался один открытый контур-петля.
    const result = splitWall(WALL_RECT, point(0, 4.2), point(4.2, 0))!;
    const parts = createdShapes(result);
    expect(parts).toHaveLength(1);
    expect(parts[0].kind).toBe('polyline');
    expect(parts[0].points[0]).toEqual(point(2, 2));
    expect(parts[0].points[parts[0].points.length - 1]).toEqual(point(2, 2));
    expect(primitiveBounds(parts[0])).toEqual({ x: 2, y: 2, w: 8, h: 8 });
    expect(parts[0].label).toBe('Комната');
    expectValidScene(result.scene);
  });

  it('режет полигон-стену с дыркой: дырка остаётся замкнутой обводкой', () => {
    const result = splitWall(DONUT, point(4, 0), point(4, 14))!;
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
    expectValidScene(result.scene);
  });
});
