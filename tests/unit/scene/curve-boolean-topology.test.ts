import { describe, it } from 'vitest';

import { booleanCurved, curveComponentsArea } from '@/lib/scene';

import {
  bowtie,
  donut,
  EMPTY,
  expectClose,
  expectEmpty,
  expectInvariants,
  expectShapes,
  ok,
  rect,
} from '@tests/support/curve-test-shapes';

/**
 * Топология булевых операций: дырки и вложенность (evenodd), совпадение
 * рёбер и разная ориентация контуров, несколько частей, самопересечение.
 * Площади здесь аналитические (прямоугольники и треугольники), поэтому
 * проверяется не только связность, но и точность границ.
 */

// ─── Дырки и вложенность ────────────────────────────────────────────────────

describe('booleanCurved: дырки и вложенность', () => {
  it('дырка сохраняется, вырез в кольце не ломает вложенность', () => {
    const ringRegion = donut();
    const own = ok(booleanCurved('union', ringRegion, EMPTY));
    expectShapes({ union: own }, { union: [1, 1, 'L'] });
    expectClose(own.area, 84, 1e-6);

    const box = rect(8, 2, 4, 6); // x∈[8,12], y∈[2,8]: пересекает правое кольцо
    const all = expectInvariants(ringRegion, 84, box, 24, 1e-6);
    expectShapes(all, {
      union: [1, 1, 'L'],
      intersect: [1, 0, 'L'],
      difference: [1, 1, 'L'],
      reverse: [1, 0, 'L'],
      xor: [2, 1, 'L'],
    });
    expectClose(all.union.area, 96, 1e-6);
    expectClose(all.intersect.area, 12, 1e-6);
    expectClose(all.difference.area, 72, 1e-6);
    expectClose(all.reverse.area, 12, 1e-6);
    expectClose(all.xor.area, 84, 1e-6);
  });

  it('остров в дырке: evenodd даёт отдельную компоненту', () => {
    const island = rect(4, 4, 2, 2); // целиком в дырке [3,7]²
    const all = expectInvariants(donut(), 84, island, 4, 1e-6);
    expectShapes(all, {
      union: [2, 1, 'L'],
      difference: [1, 1, 'L'],
      reverse: [1, 0, 'L'],
      xor: [2, 1, 'L'],
    });
    expectClose(all.union.area, 88, 1e-6);
    const areas = all.union.components
      .map((component) => curveComponentsArea([component]))
      .sort((left, right) => left - right);
    expectClose(areas[0], 4, 1e-6);
    expectClose(areas[1], 84, 1e-6);
    expectEmpty(all.intersect);
    expectClose(all.difference.area, 84, 1e-6);
    expectClose(all.reverse.area, 4, 1e-6);
    expectClose(all.xor.area, 88, 1e-6);
  });
});

// ─── Совпадение рёбер ───────────────────────────────────────────────────────

describe('booleanCurved: совпадение рёбер', () => {
  it('смежные квадраты: общая сторона, union = xor', () => {
    const all = expectInvariants(
      rect(0, 0, 4, 4),
      16,
      rect(4, 0, 4, 4),
      16,
      1e-6,
    );
    expectShapes(all, {
      union: [1, 0, 'L'],
      difference: [1, 0, 'L'],
      reverse: [1, 0, 'L'],
      xor: [1, 0, 'L'],
    });
    expectClose(all.union.area, 32, 1e-6);
    expectClose(all.difference.area, 16, 1e-6);
    expectClose(all.reverse.area, 16, 1e-6);
    expectClose(all.xor.area, 32, 1e-6);
    expectEmpty(all.intersect);
  });

  it('перекрывающиеся квадраты с общими частями рёбер', () => {
    const all = expectInvariants(
      rect(0, 0, 4, 4),
      16,
      rect(2, 0, 4, 4),
      16,
      1e-6,
    );
    expectShapes(all, {
      union: [1, 0, 'L'],
      intersect: [1, 0, 'L'],
      difference: [1, 0, 'L'],
      reverse: [1, 0, 'L'],
      xor: [2, 0, 'L'],
    });
    expectClose(all.union.area, 24, 1e-6);
    expectClose(all.intersect.area, 8, 1e-6);
    expectClose(all.difference.area, 8, 1e-6);
    expectClose(all.reverse.area, 8, 1e-6);
    expectClose(all.xor.area, 16, 1e-6);
  });

  it('два одинаковых квадрата с противоположным обходом', () => {
    for (const clockwise of [true, false]) {
      const all = expectInvariants(
        rect(0, 0, 3, 2),
        6,
        rect(0, 0, 3, 2, clockwise),
        6,
        1e-6,
      );
      expectShapes(all, { union: [1, 0, 'L'], intersect: [1, 0, 'L'] });
      expectClose(all.union.area, 6, 1e-6);
      expectClose(all.intersect.area, 6, 1e-6);
      expectEmpty(all.difference);
      expectEmpty(all.reverse);
      expectEmpty(all.xor);
    }
  });
});

// ─── Несколько частей ───────────────────────────────────────────────────────

describe('booleanCurved: несколько частей', () => {
  it('два непересекающихся квадрата: union и xor дают две компоненты', () => {
    const all = expectInvariants(
      rect(0, 0, 2, 2),
      4,
      rect(5, 0, 2, 2),
      4,
      1e-6,
    );
    expectShapes(all, {
      union: [2, 0, 'L'],
      difference: [1, 0, 'L'],
      reverse: [1, 0, 'L'],
      xor: [2, 0, 'L'],
    });
    expectClose(all.union.area, 8, 1e-6);
    expectClose(all.difference.area, 4, 1e-6);
    expectClose(all.xor.area, 8, 1e-6);
    expectEmpty(all.intersect);
  });
});

// ─── Самопересечение ────────────────────────────────────────────────────────

describe('booleanCurved: самопересечение', () => {
  it('bowtie: evenodd даёт два треугольника, полоса срезает левый', () => {
    const bow = bowtie();
    const own = ok(booleanCurved('union', bow, EMPTY));
    expectShapes({ union: own }, { union: [2, 0, 'L'] });
    expectClose(own.area, 8, 1e-6);

    // Полоса x∈[-1,1] срезает левый треугольник: остаток 1 и правый треугольник 4.
    // Объединение — две компоненты: остаток левого треугольника и правый
    // треугольник касаются только в узле (2,2), как и сам bowtie.
    const all = expectInvariants(bow, 8, rect(-1, -1, 2, 6), 12, 1e-6);
    expectShapes(all, {
      union: [2, 0, 'L'],
      intersect: [1, 0, 'L'],
      difference: [2, 0, 'L'],
      xor: [3, 0, 'L'],
    });
    expectClose(all.union.area, 17, 1e-6);
    expectClose(all.intersect.area, 3, 1e-6);
    expectClose(all.difference.area, 5, 1e-6);
    expectClose(all.xor.area, 14, 1e-6);
  });

  it('прямоугольник − bowtie: дырка из двух касающихся петель', () => {
    const all = expectInvariants(rect(-1, -1, 6, 6), 36, bowtie(), 8, 1e-6);
    expectShapes(all, {
      union: [1, 0, 'L'],
      intersect: [2, 0, 'L'],
      difference: [1, 2, 'L'],
      xor: [1, 2, 'L'],
    });
    expectClose(all.difference.area, 28, 1e-6);
    expectClose(all.intersect.area, 8, 1e-6);
    expectClose(all.union.area, 36, 1e-6);
    expectClose(all.xor.area, 28, 1e-6);
  });
});
