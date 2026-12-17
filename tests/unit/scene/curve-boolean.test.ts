import { describe, expect, it } from 'vitest';

import { booleanCurved, type CurveRegion } from '@/lib/scene';

import {
  arc,
  blob,
  circle,
  contourArea,
  ellipse,
  EMPTY,
  expectClose,
  expectEmpty,
  expectInvariants,
  expectShapes,
  lazy,
  lens,
  ok,
  rect,
  regionOf,
  sCurve,
  segmentsOf,
} from '@tests/support/curve-test-shapes';

/**
 * Булевы операции над L/A/C: площади сверяются с аналитикой там, где она
 * есть, и с инвариантами (union + intersect = сумма, difference = A −
 * intersect, xor = union − intersect) там, где замкнутой формулы нет.
 * Типы сегментов — часть контракта: дуги остаются `A`, кубики — `C`.
 * Топология (дырки, совпадение рёбер, самопересечение) — в
 * `curve-boolean-topology.test.ts`.
 */

// ─── Круг и прямоугольник ───────────────────────────────────────────────────

describe('booleanCurved: круг и прямоугольник', () => {
  const a = circle(0, 0, 4);
  const b = rect(-1, -6, 2, 12); // полоса x∈[-1,1] навылет
  const circleArea = 16 * Math.PI;
  const rectArea = 24;
  // Полоса |x|<1 внутри круга: 2·(d·√(R²−d²) + R²·asin(d/R)), d=1.
  const strip = 2 * (Math.sqrt(15) + 16 * Math.asin(0.25));
  // Капс с каждой стороны: R²·acos(d/R) − d·√(R²−d²).
  const cap = 16 * Math.acos(0.25) - Math.sqrt(15);
  const all = lazy(() => expectInvariants(a, circleArea, b, rectArea, 1e-6));

  it('union, intersect и difference: одна компонента, полоса и два капса', () => {
    const ops = all();
    expectShapes(ops, {
      union: [1, 0, 'AL'],
      intersect: [1, 0, 'AL'],
      difference: [2, 0, 'AL'],
    });
    expectClose(ops.union.area, circleArea + rectArea - strip, 1e-6);
    expectClose(ops.intersect.area, strip, 1e-6);
    expectClose(ops.difference.area, 2 * cap, 1e-6);
  });

  it('xor: два капса и два выступа прямоугольника; детерминизм', () => {
    const { xor, union } = all();
    expectShapes(all(), { xor: [4, 0, 'AL'] });
    expectClose(xor.area, 2 * cap + rectArea - strip, 1e-6);
    // Повторный вызов обязан дать те же сегменты: никаких random/времени.
    expect(ok(booleanCurved('union', a, b))).toEqual(union);
    expect(ok(booleanCurved('xor', a, b))).toEqual(xor);
  });
});

// ─── Круг и круг ────────────────────────────────────────────────────────────

describe('booleanCurved: круг и круг', () => {
  const circleArea = 25 * Math.PI;

  it('два пересечения: линза и объединение остаются дугами', () => {
    const all = expectInvariants(
      circle(0, 0, 5),
      circleArea,
      circle(6, 0, 5),
      circleArea,
      1e-6,
    );
    // Линза: 2R²·acos(d/2R) − (d/2)·√(4R²−d²), R=5, d=6.
    const lensArea = 50 * Math.acos(0.6) - 24;
    expectShapes(all, {
      union: [1, 0, 'A'],
      intersect: [1, 0, 'A'],
      difference: [1, 0, 'A'],
      reverse: [1, 0, 'A'],
      xor: [2, 0, 'A'],
    });
    expectClose(all.intersect.area, lensArea, 1e-6);
    expectClose(all.union.area, 2 * circleArea - lensArea, 1e-6);
    expectClose(all.difference.area, circleArea - lensArea, 1e-6);
    expectClose(all.xor.area, 2 * (circleArea - lensArea), 1e-6);
  });

  it('внешнее касание: union — две касающиеся компоненты, intersect пуст', () => {
    const area = 9 * Math.PI;
    const all = expectInvariants(
      circle(0, 0, 3),
      area,
      circle(6, 0, 3),
      area,
      1e-6,
    );
    expectShapes(all, {
      union: [2, 0, 'A'],
      difference: [1, 0, 'A'],
      reverse: [1, 0, 'A'],
      xor: [2, 0, 'A'],
    });
    expectClose(all.union.area, 2 * area, 1e-6);
    expectClose(all.difference.area, area, 1e-6);
    expectEmpty(all.intersect);
  });

  it('внутреннее касание: кольцо с дыркой, вложенная окружность и пустая разность', () => {
    const bigArea = 25 * Math.PI;
    const smallArea = 4 * Math.PI;
    const all = expectInvariants(
      circle(0, 0, 5),
      bigArea,
      circle(3, 0, 2),
      smallArea,
      1e-6,
    );
    expectShapes(all, {
      union: [1, 0, 'A'],
      intersect: [1, 0, 'A'],
      difference: [1, 1, 'A'],
      xor: [1, 1, 'A'],
    });
    expectClose(all.union.area, bigArea, 1e-6);
    expectClose(all.intersect.area, smallArea, 1e-6);
    expectClose(all.difference.area, bigArea - smallArea, 1e-6);
    expectClose(all.xor.area, bigArea - smallArea, 1e-6);
    expectEmpty(all.reverse);
  });
});

// ─── Эллипс и эллипс ────────────────────────────────────────────────────────

describe('booleanCurved: эллипс и эллипс', () => {
  it('крест из двух эллипсов: пересечение 72·asin(1/√5), всё из дуг', () => {
    const each = 18 * Math.PI;
    // x²/36+y²/9≤1 и x²/9+y²/36≤1: 4·((18/5+9a) + (9a−18/5)) = 72a, a=asin(1/√5).
    const overlap = 72 * Math.asin(1 / Math.sqrt(5));
    const all = expectInvariants(
      ellipse(0, 0, 6, 3),
      each,
      ellipse(0, 0, 3, 6),
      each,
      1e-5,
    );
    expectShapes(all, {
      union: [1, 0, 'A'],
      intersect: [1, 0, 'A'],
      difference: [2, 0, 'A'],
      reverse: [2, 0, 'A'],
      xor: [4, 0, 'A'],
    });
    expectClose(all.intersect.area, overlap, 1e-5);
    expectClose(all.union.area, 2 * each - overlap, 1e-5);
    expectClose(all.difference.area, each - overlap, 1e-5);
    expectClose(all.xor.area, 2 * (each - overlap), 1e-5);
  });
});

// ─── Дуги ───────────────────────────────────────────────────────────────────

describe('booleanCurved: дуги', () => {
  it('круг − линза из дуг: общий эллипс, строгие A', () => {
    const diskArea = 25 * Math.PI;
    const lensArea = 50 * Math.acos(0.6) - 24;
    const all = expectInvariants(
      circle(0, 0, 5),
      diskArea,
      lens(),
      lensArea,
      1e-6,
    );
    // difference = круг − линза (серп), reverse = линза − круг = пусто.
    expectShapes(all, {
      union: [1, 0, 'A'],
      intersect: [1, 0, 'A'],
      difference: [1, 0, 'A'],
      xor: [1, 0, 'A'],
    });
    expectClose(all.intersect.area, lensArea, 1e-6);
    expectClose(all.union.area, diskArea, 1e-6);
    expectClose(all.difference.area, diskArea - lensArea, 1e-6);
    expectEmpty(all.reverse);
  });
});

// ─── Дуга/кубика и кубика/кубика ────────────────────────────────────────────

describe('booleanCurved: дуга и кубика', () => {
  it('окружность и кубический блоб: A и C сохраняются', () => {
    const shape = blob(2, 0, 3, 2);
    const shapeArea = contourArea(shape.contours[0]);
    const all = expectInvariants(
      circle(0, 0, 3),
      9 * Math.PI,
      shape,
      shapeArea,
      1e-4,
    );
    expectShapes(all, {
      union: [1, 0, 'AC'],
      intersect: [1, 0, 'AC'],
      difference: [1, 0, 'AC'],
      reverse: [1, 0, 'AC'],
      xor: [2, 0, 'AC'],
    });
  });
});

describe('booleanCurved: кубика и кубика', () => {
  it('крест из двух кубических блобов: только C, без L и A', () => {
    const horizontal = blob(0, 0, 3, 1.5);
    const vertical = blob(0, 0, 1, 3);
    const all = expectInvariants(
      horizontal,
      contourArea(horizontal.contours[0]),
      vertical,
      contourArea(vertical.contours[0]),
      2e-4,
    );
    expectShapes(all, {
      union: [1, 0, 'C'],
      intersect: [1, 0, 'C'],
      difference: [2, 0, 'C'],
      reverse: [2, 0, 'C'],
      xor: [4, 0, 'C'],
    });
  });
});

describe('booleanCurved: S-кривая и прямоугольник', () => {
  it('C и L сохраняются, S-кривая не превращается в ломаную', () => {
    const curve = sCurve();
    const box = rect(1, -2, 2, 4);
    const all = expectInvariants(
      curve,
      contourArea(curve.contours[0]),
      box,
      8,
      2e-4,
    );
    expectShapes(all, {
      union: [1, 0, 'CL'],
      intersect: [1, 0, 'CL'],
      difference: [1, 0, 'CL'],
      reverse: [1, 0, 'CL'],
      xor: [2, 0, 'CL'],
    });
    // Кубика остаётся кубикой: в объединении есть хотя бы один C-сегмент.
    expect(
      segmentsOf(all.union.components).some((segment) => segment.kind === 'C'),
    ).toBe(true);
  });
});

// ─── Пустые операнды и отказы ───────────────────────────────────────────────

describe('booleanCurved: пустые операнды и отказы', () => {
  const shape = rect(0, 0, 3, 2);

  it('пустой операнд: union возвращает второй, intersect и difference — пусто', () => {
    const union = ok(booleanCurved('union', EMPTY, shape));
    expectShapes({ union }, { union: [1, 0, 'L'] });
    expectClose(union.area, 6, 1e-6);
    expectEmpty(ok(booleanCurved('intersect', EMPTY, shape)));
    expectEmpty(ok(booleanCurved('difference', EMPTY, shape)));
    expectClose(ok(booleanCurved('difference', shape, EMPTY)).area, 6, 1e-6);
    expectEmpty(ok(booleanCurved('union', EMPTY, EMPTY)));
    expectEmpty(ok(booleanCurved('xor', EMPTY, EMPTY)));
  });

  it('неизвестная операция и нечисловая геометрия — отказ без исключений', () => {
    expect(booleanCurved('subtract' as never, shape, EMPTY)).toMatchObject({
      ok: false,
      reason: 'unsupported',
    });
    const broken: CurveRegion = {
      contours: [
        {
          closed: true,
          segments: [
            { kind: 'L', a: { x: Number.NaN, y: 0 }, b: { x: 1, y: 0 } },
          ],
        },
      ],
    };
    expect(booleanCurved('union', broken, shape)).toMatchObject({
      ok: false,
      reason: 'numeric',
    });
    expect(booleanCurved('union', shape, broken)).toMatchObject({
      ok: false,
      reason: 'numeric',
    });
    const zeroRadius = regionOf({
      closed: true,
      segments: [arc(0, 0, 0, 1, 0, Math.PI)],
    });
    expect(booleanCurved('intersect', zeroRadius, shape)).toMatchObject({
      ok: false,
      reason: 'numeric',
    });
  });
});
