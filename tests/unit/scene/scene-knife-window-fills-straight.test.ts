import { describe, expect, it } from 'vitest';

import {
  makeRect,
  primitiveBounds,
  splitClosedPrimitivesByLine,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID } from '@tests/support/scene-fixtures';
import {
  expectValidScene,
  createdPaths as paths,
  pathSegments,
  point,
  createdPolygons as polygons,
  sceneWith,
  pathTypes as typesOf,
  windowFill,
} from '@tests/support/scene-knife-curves';

/**
 * ─── LANDMARK: SCENE KNIFE: WINDOW ON STRAIGHT FILLS ─────────────────────
 * «Окно» по прямым заливкам (`rect`/`polygon`): вычитание полосы ширины
 * `windowSize` вдоль отрезка `a`–`b` через `polygon-clipping`. Если все
 * вершины результата легли на шаг 0.5 — части остаются `polygon` (как старые
 * формы); наклонная/дробная полоса даёт off-grid вершины и результат `path`
 * из `L`, чтобы ничего не снапить к сетке. Дырки и части сохраняются.
 */

const FLOOR: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'floor')!,
  id: 'sp_0000000005',
  label: 'Зал',
  opacity: 0.8,
};
const DONUT: SceneShapePrimitive = {
  id: 'sp_0000000006',
  kind: 'polygon',
  role: 'floor',
  opacity: 1,
  label: 'Кольцо',
  points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
  holes: [[point(6, 6), point(8, 6), point(8, 8), point(6, 8)]],
};

describe('window: прямые заливки (rect/polygon)', () => {
  it('горизонтальная полоса по сетке: результат остаётся polygon с шагом 0.5', () => {
    const result = windowFill(FLOOR, point(0, 6), point(16, 6), 1)!;
    const parts = polygons(result);
    expect(parts).toHaveLength(2);
    expect(paths(result)).toHaveLength(0);
    const bounds = parts
      .map((part) => primitiveBounds(part))
      .sort((left, right) => left.y - right.y);
    expect(bounds[0]).toEqual({ x: 2, y: 2, w: 8, h: 3.5 });
    expect(bounds[1]).toEqual({ x: 2, y: 6.5, w: 8, h: 3.5 });
    expect(parts.filter((part) => part.label === 'Зал')).toHaveLength(1);
    // Все вершины на сетке 0.5.
    for (const part of parts) {
      for (const vertex of part.points) {
        expect(Number.isInteger(vertex.x * 2)).toBe(true);
        expect(Number.isInteger(vertex.y * 2)).toBe(true);
      }
    }
    expectValidScene(result.scene);
  });

  it('polygon-заливка с дыркой: части и дырка сохраняются, подпись у большей', () => {
    const result = windowFill(DONUT, point(0, 5), point(16, 5), 1)!;
    const parts = polygons(result);
    expect(parts).toHaveLength(2);
    const sorted = [...parts].sort(
      (left, right) => primitiveBounds(left).y - primitiveBounds(right).y,
    );
    // Верхняя часть без дырки, нижняя — с дыркой и подписью.
    expect(primitiveBounds(sorted[0])).toEqual({ x: 2, y: 2, w: 10, h: 2.5 });
    expect(sorted[0].holes).toBeUndefined();
    expect(primitiveBounds(sorted[1])).toEqual({ x: 2, y: 5.5, w: 10, h: 6.5 });
    expect(sorted[1].holes).toHaveLength(1);
    expect(sorted[1].holes?.[0]).toHaveLength(4);
    expect(sorted[1].label).toBe('Кольцо');
    expect(sorted[0].label).toBeUndefined();
    expectValidScene(result.scene);
  });

  it('диагональная полоса внутри прямоугольника: path L с off-grid дыркой', () => {
    // Полоса (3,3)–(9,9) ширины 1 целиком внутри [2,10]².
    const result = windowFill(FLOOR, point(3, 3), point(9, 9), 1)!;
    expect(result).not.toBeNull();
    const parts = paths(result);
    expect(parts).toHaveLength(1);
    expect(polygons(result)).toHaveLength(0);
    const [part] = parts;
    expect(part.contours).toHaveLength(2);
    expect(part.contours.every((contour) => contour.closed)).toBe(true);
    // Внешний контур — исходный квадрат (L по сетке), дырка — наклонная
    // полоса с дробными вершинами: к 0.5 ничего не привязано.
    const hole = part.contours[1];
    const holeXs = [hole.start.x, ...hole.segments.map((s) => s.x)];
    const holeYs = [hole.start.y, ...hole.segments.map((s) => s.y)];
    expect(hole.segments.every((segment) => segment.type === 'L')).toBe(true);
    expect(holeXs.some((x) => !Number.isInteger(x * 2))).toBe(true);
    expect(holeYs.some((y) => !Number.isInteger(y * 2))).toBe(true);
    expect(Math.min(...holeXs)).toBeGreaterThanOrEqual(2.6);
    expect(Math.max(...holeXs)).toBeLessThanOrEqual(9.4);
    // Внешний контур остался квадратом 2..10.
    const outer = part.contours[0];
    const outerXs = [outer.start.x, ...outer.segments.map((s) => s.x)];
    expect(Math.min(...outerXs)).toBe(2);
    expect(Math.max(...outerXs)).toBe(10);
    expect(part.label).toBe('Зал');
    expectValidScene(result.scene);
  });

  it('диагональная полоса через углы: две off-grid части path L', () => {
    // Полоса (0,0)–(12,12) ширины 1 срезает углы (2,2) и (10,10).
    const result = windowFill(FLOOR, point(0, 0), point(12, 12), 1)!;
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    expect(polygons(result)).toHaveLength(0);
    for (const part of parts) {
      expect(part.contours).toHaveLength(1);
      expect(part.contours[0].closed).toBe(true);
      // Треугольник: start + два L (замыкание неявное).
      expect(typesOf(part)).toEqual(['L', 'L']);
      const xs = [
        part.contours[0].start.x,
        ...pathSegments(part).map((s) => s.x),
      ];
      const ys = [
        part.contours[0].start.y,
        ...pathSegments(part).map((s) => s.y),
      ];
      // Ни одна вершина не привязана к 0.5 там, где полоса режет угол.
      expect(xs.some((x) => !Number.isInteger(x * 2))).toBe(true);
      expect(ys.some((y) => !Number.isInteger(y * 2))).toBe(true);
    }
    // Углы среза: (2, 2 + 1/√2) и (2 + 1/√2, 2) — точные, не 2.5.
    const starts = parts.map((part) => part.contours[0].start);
    const offset = 1 / Math.SQRT2;
    expect(
      starts.some(
        (start) =>
          Math.abs(start.x - 2) < 1e-9 &&
          Math.abs(start.y - (2 + offset)) < 1e-9,
      ),
    ).toBe(true);
    expect(
      starts.some(
        (start) =>
          Math.abs(start.x - (2 + offset)) < 1e-9 &&
          Math.abs(start.y - 2) < 1e-9,
      ),
    ).toBe(true);
    expect(parts.filter((part) => part.label === 'Зал')).toHaveLength(1);
    expectValidScene(result.scene);
  });

  it('части наследуют groupId и стиль; сосед по группе не тронут', () => {
    const first = { ...FLOOR, groupId: 'grp_0000000003' };
    const second = { ...DONUT, groupId: 'grp_0000000003' };
    const source = sceneWith(first, second);
    const result = splitClosedPrimitivesByLine(
      source,
      [first.id],
      point(0, 6),
      point(16, 6),
      { mode: 'window', windowSize: 1 },
    )!;
    const parts = polygons(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.groupId).toBe('grp_0000000003');
      expect(part.opacity).toBe(0.8);
      expect(part.role).toBe('floor');
    }
    expect(
      result.scene.primitives.find((primitive) => primitive.id === second.id),
    ).toEqual(second);
    // Сосед не тронут, группа не распалась.
    expectValidScene(result.scene);
  });

  it('заливка в углу карты: диагональная полоса не выводит вершины за сетку', () => {
    // Квадрат 0..4 × 0..4 в углу карты; полоса идёт ровно из угла (0,0).
    const corner: SceneShapePrimitive = {
      ...makeRect(GRID, point(0, 0), point(4, 4), 'floor')!,
      id: 'sp_0000000007',
      label: 'Угол',
    };
    const result = windowFill(corner, point(0, 0), point(4, 4), 1)!;
    expect(result).not.toBeNull();
    const parts = paths(result);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      for (const vertex of [
        part.contours[0].start,
        ...pathSegments(part).map((segment) => ({
          x: segment.x,
          y: segment.y,
        })),
      ]) {
        expect(vertex.x).toBeGreaterThanOrEqual(0);
        expect(vertex.x).toBeLessThanOrEqual(GRID.cols);
        expect(vertex.y).toBeGreaterThanOrEqual(0);
        expect(vertex.y).toBeLessThanOrEqual(GRID.rows);
      }
    }
    // Результат проходит strict v7: прижатие к сетке не оставило −1e-16.
    expectValidScene(result.scene);
  });
});
