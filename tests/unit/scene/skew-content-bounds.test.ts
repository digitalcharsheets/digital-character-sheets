import { describe, expect, it } from 'vitest';

import { flatContentBounds, skewContentBounds } from '@/lib/scene';

import {
  FIT_CELL,
  fitModel as model,
  fitToken as token,
} from '@tests/support/fit-view-fixtures';

/**
 * ─── LANDMARK: SKEW CONTENT BOUNDS ────────────────────────────────────────
 * Кадр скоса считается по фактической проекции геометрии, а не по проекции
 * плоского AABB: для круга/октогона/диагонали это в 1.4–1.7 раза меньше.
 * Токены — квадрат/кольцо/подпись, подписи — проекция плоских рамок.
 */

const CELL = FIT_CELL;

const sparse = model({
  primitives: [
    {
      id: 'sp_floor',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 9,
      y: 9,
      w: 6,
      h: 6,
    },
  ],
  tokens: [token({ x: 11, y: 11 })],
});

describe('skewContentBounds: проекция плоских bounds матрицей 30°', () => {
  it('квадрат 6×6 клеток проецируется в 415,69×240 px', () => {
    const flat = flatContentBounds(sparse).static!;
    const skew = skewContentBounds(sparse).static!;
    // Проекция углов flat-AABB: (x−y)·cos30, (x+y)·sin30.
    const cos = Math.cos(Math.PI / 6);
    const corners = [
      [flat.minX, flat.minY],
      [flat.maxX, flat.minY],
      [flat.maxX, flat.maxY],
      [flat.minX, flat.maxY],
    ].map(([x, y]) => ({ x: (x - y) * cos, y: (x + y) * 0.5 }));
    expect(skew.minX).toBeCloseTo(Math.min(...corners.map((p) => p.x)), 6);
    expect(skew.maxX).toBeCloseTo(Math.max(...corners.map((p) => p.x)), 6);
    expect(skew.minY).toBeCloseTo(Math.min(...corners.map((p) => p.y)), 6);
    expect(skew.maxY).toBeCloseTo(Math.max(...corners.map((p) => p.y)), 6);
    expect(skew.maxX - skew.minX).toBeCloseTo(415.69, 1);
    expect(skew.maxY - skew.minY).toBeCloseTo(240, 1);
  });

  it('круг/октогон: кадр по фактической проекции, а не по плоскому AABB', () => {
    // Круг r=4 клетки в центре: проекция круга — эллипс,
    // шириной 2·R·cos30·√2 ≈ 391.9 px. Проекция плоского квадрата 8×8
    // дала бы 2·320·cos30 ≈ 554.3 px — на 41% больше (старый консервативный кадр).
    const circle = model({
      primitives: [
        {
          id: 'sp_round',
          kind: 'ellipse',
          role: 'floor',
          opacity: 1,
          cx: 12,
          cy: 12,
          rx: 4,
          ry: 4,
        },
      ],
      tokens: [],
    });
    const flat = flatContentBounds(circle).static!;
    const oldProjectedWidth =
      (flat.maxX - flat.minX) * Math.cos(Math.PI / 6) * 2;
    const skew = skewContentBounds(circle).static!;
    const radius = 4 * CELL;
    const expectedWidth = 2 * radius * Math.cos(Math.PI / 6) * Math.SQRT2;
    expect(skew.maxX - skew.minX).toBeCloseTo(expectedWidth, 0);
    expect(skew.maxX - skew.minX).toBeLessThan(oldProjectedWidth - 100);
    // Кадр покрывает проекцию всех четырёх крайних точек круга.
    for (const [dx, dy] of [
      [radius, 0],
      [-radius, 0],
      [0, radius],
      [0, -radius],
    ]) {
      const point = {
        x: (12 * CELL + dx - (12 * CELL + dy)) * Math.cos(Math.PI / 6),
        y: (12 * CELL + dx + (12 * CELL + dy)) * 0.5,
      };
      expect(point.x).toBeGreaterThanOrEqual(skew.minX - 1);
      expect(point.x).toBeLessThanOrEqual(skew.maxX + 1);
      expect(point.y).toBeGreaterThanOrEqual(skew.minY - 1);
      expect(point.y).toBeLessThanOrEqual(skew.maxY + 1);
    }
  });
});
