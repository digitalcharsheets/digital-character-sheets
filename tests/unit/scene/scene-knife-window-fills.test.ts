import { describe, expect, it } from 'vitest';

import {
  makeEllipse,
  primitiveBounds,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  arcPrimitive,
  circlePath,
  expectValidScene,
  firstArcSegment,
  createdPaths as paths,
  pathSegments,
  point,
  createdPolygons as polygons,
  pathTypes as typesOf,
  windowFill,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON FILLS (L/A) ─────────────────────────
 * «Окно» по заливке вычитает щель-полосу ширины `windowSize` вдоль отрезка
 * `a`–`b` (квадратные торцы; лишнее отсекается фигурой):
 *  - `ellipse`, closed `arc`, `path` из L/A — ядро L/A/C: строгие дуги в
 *    результате `path`, дырки/части сохраняются;
 *  - `rect`/`polygon` — `polygon-clipping`: вершины на 0.5 → `polygon`,
 *    диагональная/дробная полоса → off-grid `path` из L.
 * Касание/промах и полоса, съевшая заливку целиком, — `null` (no-op).
 */

const WATER: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000001',
  label: 'Озеро',
  opacity: 0.7,
  dash: true,
  dashSpacing: 3,
  groupId: 'grp_0000000002',
};

describe('window: заполненный эллипс → path со строгими дугами', () => {
  it('полоса через центр делит круг на две части: A сохраняются, край — L', () => {
    const result = windowFill(WATER, point(0, 8), point(16, 8), 2)!;
    expect(result).not.toBeNull();
    expect(result.cutIds).toEqual([WATER.id]);
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    expect(polygons(result)).toHaveLength(0);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      // Дуга остаётся строгой (rx=ry=3), край щели — прямой L.
      expect(typesOf(part)).toEqual(['A', 'L']);
      const arc = firstArcSegment(part);
      expect(arc.rx).toBe(3);
      expect(arc.ry).toBe(3);
      expect(arc.largeArc).toBe(false);
      expect(part.role).toBe('water');
      expect(part.opacity).toBe(0.7);
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(3);
      expect(part.groupId).toBe('grp_0000000002');
      expect(part).not.toHaveProperty('width');
    }
    // Верхняя часть (y 5..7) и нижняя (y 9..11): край щели на y=7 и y=9.
    const bounds = parts
      .map((part) => primitiveBounds(part))
      .sort((left, right) => left.y - right.y);
    expect(bounds[0].y).toBeCloseTo(5, 9);
    expect(bounds[0].y + bounds[0].h).toBeCloseTo(7, 9);
    expect(bounds[1].y).toBeCloseTo(9, 9);
    expect(bounds[1].y + bounds[1].h).toBeCloseTo(11, 9);
    // Концы на прямой y=7/9 — точные (x = 8 ± √8, не на сетке 0.5).
    const topLine = pathSegments(parts[0]).find((s) => s.type === 'L');
    expect(topLine?.type).toBe('L');
    if (topLine?.type === 'L') {
      expect(topLine.y === 7 || topLine.y === 9).toBe(true);
    }
    const offGrid = parts.some((part) =>
      pathSegments(part).some((segment) => !Number.isInteger(segment.x * 2)),
    );
    expect(offGrid).toBe(true);
    // Подпись — ровно у одной части (половины равны).
    expect(parts.filter((part) => part.label === 'Озеро')).toHaveLength(1);
    expectValidScene(result.scene);
  });

  it('внецентровая полоса: подпись у большей части', () => {
    // Полоса y∈[5.5, 6.5]: верхушка мала, нижняя часть — большая.
    const result = windowFill(WATER, point(0, 6), point(16, 6), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    const labeled = parts.filter((part) => part.label === 'Озеро');
    expect(labeled).toHaveLength(1);
    const labeledBounds = primitiveBounds(labeled[0]);
    expect(labeledBounds.h).toBeGreaterThan(4);
    expect(labeledBounds.y).toBeCloseTo(6.5, 9);
    const other = parts.find((part) => part.label === undefined)!;
    expect(primitiveBounds(other).h).toBeLessThan(1);
    expectValidScene(result.scene);
  });

  it('полоса целиком внутри круга даёт дырку-щель; внешняя граница — дуги', () => {
    // Отрезок (8,7)–(9,7) и ширина 1: полоса x 8..9, y 6.5..7.5 внутри круга.
    const result = windowFill(WATER, point(8, 7), point(9, 7), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    // Внешний контур — полный круг из двух дуг; дырка — прямоугольник из L.
    expect(part.contours).toHaveLength(2);
    expect(typesOf(part)).toEqual(['A', 'A', 'L', 'L', 'L', 'L']);
    const hole = part.contours[1];
    expect(hole.closed).toBe(true);
    expect(hole.segments.every((segment) => segment.type === 'L')).toBe(true);
    const holeXs = [hole.start.x, ...hole.segments.map((segment) => segment.x)];
    const holeYs = [hole.start.y, ...hole.segments.map((segment) => segment.y)];
    expect(Math.min(...holeXs)).toBeCloseTo(8, 9);
    expect(Math.max(...holeXs)).toBeCloseTo(9, 9);
    expect(Math.min(...holeYs)).toBeCloseTo(6.5, 9);
    expect(Math.max(...holeYs)).toBeCloseTo(7.5, 9);
    expect(part.label).toBe('Озеро');
    expectValidScene(result.scene);
  });

  it('диагональная полоса через центр: две части со строгими дугами, концы off-grid', () => {
    const result = windowFill(WATER, point(5, 5), point(11, 11), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(typesOf(part)).toEqual(['A', 'L']);
      expect(part.contours[0].closed).toBe(true);
    }
    expect(parts.filter((part) => part.label === 'Озеро')).toHaveLength(1);
    // Наклонная полоса не снапится: у частей есть дробные вершины.
    const fractional = parts.some((part) =>
      pathSegments(part).some(
        (segment) =>
          !Number.isInteger(segment.x * 2) || !Number.isInteger(segment.y * 2),
      ),
    );
    expect(fractional).toBe(true);
    expectValidScene(result.scene);
  });

  it('касание, промах и вырожденный отрезок не меняют эллипс', () => {
    // Полоса y∈[4,5] лишь касается круга сверху в (8,5).
    expect(windowFill(WATER, point(0, 4.5), point(16, 4.5), 1)).toBeNull();
    // Мимо круга.
    expect(windowFill(WATER, point(12, 0), point(12, 10), 1)).toBeNull();
    expect(windowFill(WATER, point(8, 8), point(8, 8), 1)).toBeNull();
  });
});

describe('window: закрытая arc-заливка (дуга + хорда)', () => {
  // Верхний полукруг вокруг (8,8) + хорда y=8.
  const DOME = arcPrimitive(
    'sp_0000000003',
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { closed: true, role: 'water', label: 'Купол' },
  );

  it('щель внутри даёт дырку; внешняя граница остаётся дугой и хордой', () => {
    // Полоса x 7..9, y 6..7 целиком внутри полукруга.
    const result = windowFill(DOME, point(7, 6.5), point(9, 6.5), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(2);
    // Внешний контур: дуга + хорда; дырка — прямоугольник из L.
    expect(typesOf(part)).toEqual(['A', 'L', 'L', 'L', 'L', 'L']);
    const outer = part.contours[0];
    expect(outer.closed).toBe(true);
    const arc = outer.segments[0];
    expect(arc.type).toBe('A');
    if (arc.type === 'A') {
      expect(arc.rx).toBe(3);
      expect(arc.ry).toBe(3);
    }
    const hole = part.contours[1];
    expect(hole.segments.every((segment) => segment.type === 'L')).toBe(true);
    const holeXs = [hole.start.x, ...hole.segments.map((segment) => segment.x)];
    const holeYs = [hole.start.y, ...hole.segments.map((segment) => segment.y)];
    expect(Math.min(...holeXs)).toBeCloseTo(7, 9);
    expect(Math.max(...holeXs)).toBeCloseTo(9, 9);
    expect(Math.min(...holeYs)).toBeCloseTo(6, 9);
    expect(Math.max(...holeYs)).toBeCloseTo(7, 9);
    expect(part.label).toBe('Купол');
    expect(part).not.toHaveProperty('width');
    expectValidScene(result.scene);
  });

  it('полоса от верхушки внутрь: вырез (не дырка), дуга остаётся строгой', () => {
    // Полоса x 7.5..8.5 от y=4 до y=7: входит в полукруг сверху и упирается
    // в дно выреза на y=7 (там квадратный торец).
    const result = windowFill(DOME, point(8, 4), point(8, 7), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(1);
    expect(part.contours[0].closed).toBe(true);
    const types = typesOf(part);
    expect(types).toContain('A');
    expect(types).toContain('L');
    // Торец выреза на y=7 между x=7.5 и x=8.5 — прямой участок L.
    const points = [
      part.contours[0].start,
      ...pathSegments(part).map((segment) => ({ x: segment.x, y: segment.y })),
    ];
    expect(points.some((p) => Math.abs(p.y - 7) < 1e-9)).toBe(true);
    expect(points.some((p) => Math.abs(p.x - 7.5) < 1e-9)).toBe(true);
    expect(points.some((p) => Math.abs(p.x - 8.5) < 1e-9)).toBe(true);
    expect(part.label).toBe('Купол');
    expectValidScene(result.scene);
  });

  it('касание и полоса вне полукруга — no-op', () => {
    // Полоса y∈[4,5] касается верхушки в (8,5).
    expect(windowFill(DOME, point(0, 4.5), point(16, 4.5), 1)).toBeNull();
    expect(windowFill(DOME, point(0, 12), point(16, 12), 1)).toBeNull();
  });
});

describe('window: path-заливка из дуг A (строгие дуги, не polygon)', () => {
  const CIRCLE_PATH = circlePath('sp_0000000004', 8, 8, 3, {
    role: 'water',
    label: 'Круг',
    width: 0.4,
    groupId: 'grp_0000000002',
  });

  it('полоса через центр: две части с A и L, width/группа/подпись сохранены', () => {
    const result = windowFill(CIRCLE_PATH, point(0, 8), point(16, 8), 2)!;
    expect(result).not.toBeNull();
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    expect(polygons(result)).toHaveLength(0);
    for (const part of parts) {
      // Дуги исходного круга слились в одну A на часть; край щели — L.
      expect(typesOf(part)).toEqual(['A', 'L']);
      expect(part.contours[0].closed).toBe(true);
      expect(part.width).toBe(0.4);
      expect(part.role).toBe('water');
      const arc = firstArcSegment(part);
      expect(arc.rx).toBe(3);
      expect(arc.ry).toBe(3);
      expect(arc.largeArc).toBe(false);
    }
    expect(parts.filter((part) => part.label === 'Круг')).toHaveLength(1);
    // Группа не распалась: обе части в той же группе (сосед — сам исходник
    // не в сцене, поэтому группа остаётся у частей только если их >= 2).
    const groupIds = parts.map((part) => part.groupId);
    expect(new Set(groupIds).size).toBe(1);
    expectValidScene(result.scene);
  });

  it('полоса внутри круга даёт дырку-щель; внешний контур — дуги', () => {
    const result = windowFill(CIRCLE_PATH, point(8, 7), point(8, 9), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.contours).toHaveLength(2);
    expect(part.contours[0].segments.every((s) => s.type === 'A')).toBe(true);
    expect(part.contours[1].segments.every((s) => s.type === 'L')).toBe(true);
    const holeXs = [
      part.contours[1].start.x,
      ...part.contours[1].segments.map((segment) => segment.x),
    ];
    expect(Math.min(...holeXs)).toBeCloseTo(7.5, 9);
    expect(Math.max(...holeXs)).toBeCloseTo(8.5, 9);
    expect(part.label).toBe('Круг');
    expectValidScene(result.scene);
  });
});
