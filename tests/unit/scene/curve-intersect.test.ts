import { describe, expect, it } from 'vitest';

import {
  crossSegmentWithLine,
  CURVE_EPS,
  CurveGeometryError,
  intersectSegments,
  intersectSegmentWithLine,
  segmentPointAt,
  selfIntersections,
} from '@/lib/scene';

import {
  arc,
  check,
  checkLine,
  checkParams,
  circle,
  cubic,
  dist,
  expectCircleCrossings,
  expectNone,
  expectSwap,
  line,
  P,
} from '@tests/support/curve-intersect-shapes';

/**
 * Пересечения L×L, L×A, L×C, самопересечения кубики и пересечения с
 * бесконечной прямой. Численные пары A×A/A×C/C×C — в
 * `curve-intersect-curves.test.ts`, общие конструкторы и проверки остатка —
 * в `tests/support/curve-intersect-shapes.ts`. Главный инвариант — остаток:
 * точка на первом сегменте и точка на втором сходятся в пределах
 * CURVE_EPS.onCurve; его проверяет каждый тест через check/checkLine.
 */

const arch = cubic(P(0, 0), P(1, 2), P(2, 2), P(3, 0));
describe('intersectSegments: L×L', () => {
  it('пересекает отрезки крест-накрест и в отрицательных координатах', () => {
    const hits = check(line(0, 0, 4, 4), line(0, 4, 4, 0), [
      { x: 2, y: 2, kind: 'cross' },
    ]);
    checkParams(hits, [{ t1: 0.5, t2: 0.5 }]);
    check(line(-6, -2, -2, 2), line(-6, 2, -2, -2), [
      { x: -4, y: 0, kind: 'cross' },
    ]);
  });

  it('параллельные и непересекающиеся — пусто', () => {
    expectNone(line(0, 0, 4, 0), line(0, 1, 4, 1));
    expectNone(line(0, 0, 2, 0), line(5, 0, 7, 0));
  });

  it('коллинеарное перекрытие: частичное, вложенное и обращённое', () => {
    check(line(0, 0, 4, 0), line(2, 0, 6, 0), [
      { x: 2, y: 0, kind: 'overlap' },
      { x: 4, y: 0, kind: 'overlap' },
    ]);
    const contained = check(line(0, 0, 10, 0), line(4, 0, 2, 0), [
      { x: 2, y: 0, kind: 'overlap' },
      { x: 4, y: 0, kind: 'overlap' },
    ]);
    checkParams(contained, [
      { t1: 0.2, t2: 1 },
      { t1: 0.4, t2: 0 },
    ]);
    expectNone(line(0, 0, 4, 0), line(5, 0, 6, 0));
  });

  it('совпадающие и обращённые отрезки; концы и Т-стык — touch', () => {
    const identical = check(line(0, 0, 2, 0), line(0, 0, 2, 0), [
      { x: 0, y: 0, kind: 'overlap' },
      { x: 2, y: 0, kind: 'overlap' },
    ]);
    checkParams(identical, [
      { t1: 0, t2: 0 },
      { t1: 1, t2: 1 },
    ]);
    const reversed = check(line(0, 0, 2, 0), line(2, 0, 0, 0), [
      { x: 0, y: 0, kind: 'overlap' },
      { x: 2, y: 0, kind: 'overlap' },
    ]);
    checkParams(reversed, [
      { t1: 0, t2: 1 },
      { t1: 1, t2: 0 },
    ]);
    const corner = check(line(0, 0, 2, 0), line(2, 0, 3, 1), [
      { x: 2, y: 0, kind: 'touch' },
    ]);
    checkParams(corner, [{ t1: 1, t2: 0 }]);
    check(line(0, 0, 4, 0), line(2, 0, 2, 3), [{ x: 2, y: 0, kind: 'touch' }]);
    check(line(0, 0, 2, 0), line(2, 0, 5, 0), [{ x: 2, y: 0, kind: 'touch' }]);
  });
});

describe('intersectSegments: L×A', () => {
  it('две точки пересечения с окружностью; порядок по t1 и параметры', () => {
    expectCircleCrossings(circle(0, 0, 2), line(-3, 0, 3, 0));
  });

  it('касание сверху и отсутствие пересечения', () => {
    const tangent = check(circle(0, 0, 2), line(-3, 2, 3, 2), [
      { x: 0, y: 2, kind: 'touch' },
    ]);
    checkParams(tangent, [{ t1: 0.5, t2: 0.5 }]);
    expectNone(circle(0, 0, 2), line(-3, 5, 3, 5));
  });

  it('частичная дуга: фильтр по диапазону и касание вне дуги', () => {
    const half = arc(0, 0, 2, 2, 0, 0, Math.PI);
    check(half, line(0, -3, 0, 3), [{ x: 0, y: 2, kind: 'cross' }]);
    expectNone(half, line(-3, -2, 3, -2));
    expectNone(half, line(-3, 5, 3, 5));
  });

  it('обращённая дуга, повёрнутый эллипс, симметрия и конец отрезка', () => {
    const reversed = arc(0, 0, 2, 2, 0, (3 * Math.PI) / 2, -Math.PI / 2);
    const hits = check(reversed, line(-3, 0, 3, 0), [
      { x: -2, y: 0, kind: 'cross' },
      { x: 2, y: 0, kind: 'cross' },
    ]);
    checkParams(hits, [
      { t1: 0.25, t2: 1 / 6 },
      { t1: 0.75, t2: 5 / 6 },
    ]);
    // rx=3 повёрнут на π/2: длинная ось вертикальна, короткая горизонтальна.
    const rotated = arc(0, 0, 3, 1, Math.PI / 2, 0, 2 * Math.PI);
    check(rotated, line(-3, 0, 3, 0), [
      { x: -1, y: 0, kind: 'cross' },
      { x: 1, y: 0, kind: 'cross' },
    ]);
    expectSwap(circle(0, 0, 2), line(-3, 0, 3, 0));
    check(circle(0, 0, 2), line(-2, 0, -4, 0), [
      { x: -2, y: 0, kind: 'touch' },
    ]);
  });
});

describe('intersectSegments: L×C', () => {
  it('две точки пересечения кубики с прямой; t1 — параметр кубики', () => {
    const hits = check(arch, line(-1, 1, 4, 1), [
      { x: 1.5 * (1 - 1 / Math.sqrt(3)), y: 1, kind: 'cross' },
      { x: 1.5 * (1 + 1 / Math.sqrt(3)), y: 1, kind: 'cross' },
    ]);
    checkParams(hits, [
      { t1: 0.5 - 0.5 / Math.sqrt(3), t2: (2.5 - 1.5 / Math.sqrt(3)) / 5 },
      { t1: 0.5 + 0.5 / Math.sqrt(3), t2: (2.5 + 1.5 / Math.sqrt(3)) / 5 },
    ]);
  });

  it('касание кубики (двойной корень) и вырожденная квадратичная кубика', () => {
    const curved = cubic(P(0, 1), P(1, -1 / 3), P(2, -1 / 3), P(3, 1));
    const tangent = check(curved, line(-1, 0, 4, 0), [
      { x: 1.5, y: 0, kind: 'touch' },
    ]);
    checkParams(tangent, [{ t1: 0.5, t2: 0.5 }]);
    check(arch, line(-1, 1.5, 4, 1.5), [{ x: 1.5, y: 1.5, kind: 'touch' }]);
    expectNone(arch, line(-1, 3, 4, 3));
  });

  it('концы кубики на прямой и симметрия C×L', () => {
    const bump = cubic(P(0, 0), P(1, 1), P(2, 1), P(3, 0));
    const hits = check(bump, line(-1, 0, 4, 0), [
      { x: 0, y: 0, kind: 'touch' },
      { x: 3, y: 0, kind: 'touch' },
    ]);
    checkParams(hits, [
      { t1: 0, t2: 0.2 },
      { t1: 1, t2: 0.8 },
    ]);
    expectSwap(arch, line(-1, 1, 4, 1));
  });
});

describe('selfIntersections', () => {
  it('петля кубики: две точки с общим положением, t1 < t2; без петли — пусто', () => {
    const loop = cubic(P(0, 0), P(3, 4), P(-2, 4), P(1, 0));
    const params = selfIntersections(loop);
    expect(params).toHaveLength(2);
    expect(params[0]).toBeGreaterThan(0);
    expect(params[1]).toBeLessThan(1);
    expect(params[0]).toBeLessThan(params[1]);
    expect(params[0]).toBeCloseTo(0.0669873, 6);
    expect(params[1]).toBeCloseTo(0.9330127, 6);
    const p1 = segmentPointAt(loop, params[0]);
    const p2 = segmentPointAt(loop, params[1]);
    expect(dist(p1, p2)).toBeLessThanOrEqual(CURVE_EPS.onCurve);
    expect(p1.x).toBeCloseTo(0.5, 5);
    expect(p1.y).toBeCloseTo(0.75, 5);
    expect(selfIntersections(arch)).toEqual([]);
    expect(selfIntersections(line(0, 0, 4, 4))).toEqual([]);
    expect(selfIntersections(circle(0, 0, 2))).toEqual([]);
  });
});

describe('crossSegmentWithLine и intersectSegmentWithLine', () => {
  it('отрезок: пересечение, коллинеарные концы и промах', () => {
    const seg = line(0, 0, 4, 0);
    const hit = crossSegmentWithLine(seg, P(2, -2), P(2, 2));
    checkLine(seg, P(2, -2), P(2, 2), hit);
    expect(hit).toHaveLength(1);
    expect(hit[0].crossing).toBe(true);
    expect(hit[0].t).toBeCloseTo(0.5, 9);
    const collinear = crossSegmentWithLine(seg, P(0, 0), P(4, 0));
    checkLine(seg, P(0, 0), P(4, 0), collinear);
    expect(collinear.map((item) => item.t)).toEqual([0, 1]);
    expect(collinear.every((item) => !item.crossing)).toBe(true);
    expect(crossSegmentWithLine(seg, P(0, 2), P(4, 2))).toEqual([]);
  });

  it('окружность: две точки с crossing=true, касание с crossing=false', () => {
    const seg = circle(0, 0, 2);
    const crossings = crossSegmentWithLine(seg, P(-5, 0), P(5, 0));
    checkLine(seg, P(-5, 0), P(5, 0), crossings);
    expect(crossings.map((item) => item.t)).toEqual([0.25, 0.75]);
    expect(crossings.map((item) => item.crossing)).toEqual([true, true]);
    const tangent = crossSegmentWithLine(seg, P(-5, 2), P(5, 2));
    checkLine(seg, P(-5, 2), P(5, 2), tangent);
    expect(tangent).toHaveLength(1);
    expect(tangent[0].crossing).toBe(false);
    expect(tangent[0].t).toBeCloseTo(0.5, 9);
    expect(crossSegmentWithLine(seg, P(-5, 5), P(5, 5))).toEqual([]);
    // Касание к полному эллипсу вне дуги не является пересечением дуги.
    const half = arc(0, 0, 2, 2, 0, 0, Math.PI);
    expect(crossSegmentWithLine(half, P(-3, -2), P(3, -2))).toEqual([]);
  });

  it('кубика: два пересечения, касание, концевые корни и intersectSegmentWithLine', () => {
    const crossings = crossSegmentWithLine(arch, P(-1, 1), P(4, 1));
    checkLine(arch, P(-1, 1), P(4, 1), crossings);
    expect(crossings).toHaveLength(2);
    expect(crossings.map((item) => item.crossing)).toEqual([true, true]);
    expect(crossings[0].t).toBeCloseTo(0.5 - 0.5 / Math.sqrt(3), 9);
    const tangent = crossSegmentWithLine(arch, P(-1, 1.5), P(4, 1.5));
    checkLine(arch, P(-1, 1.5), P(4, 1.5), tangent);
    expect(tangent).toHaveLength(1);
    expect(tangent[0].crossing).toBe(false);
    expect(tangent[0].t).toBeCloseTo(0.5, 9);
    expect(crossSegmentWithLine(arch, P(-1, 3), P(4, 3))).toEqual([]);
    const bump = cubic(P(0, 0), P(1, 1), P(2, 1), P(3, 0));
    const ends = crossSegmentWithLine(bump, P(-1, 0), P(4, 0));
    checkLine(bump, P(-1, 0), P(4, 0), ends);
    expect(ends.map((item) => item.t)).toEqual([0, 1]);
    expect(ends.map((item) => item.crossing)).toEqual([true, true]);
    // Тот же API без флага: касание включено, t — те же.
    const seg = circle(0, 0, 2);
    expect(
      intersectSegmentWithLine(seg, P(-5, 0), P(5, 0)).map((item) => item.t),
    ).toEqual([0.25, 0.75]);
    const segTangent = intersectSegmentWithLine(seg, P(-5, 2), P(5, 2));
    expect(segTangent).toHaveLength(1);
    expect(segTangent[0].t).toBeCloseTo(0.5, 9);
    expect(dist(segTangent[0].point, P(0, 2))).toBeLessThanOrEqual(
      CURVE_EPS.onCurve,
    );
    const lineHit = intersectSegmentWithLine(
      line(0, 0, 4, 0),
      P(2, -2),
      P(2, 2),
    );
    expect(lineHit).toHaveLength(1);
    expect(lineHit[0].t).toBeCloseTo(0.5, 9);
    expect(lineHit[0].point.x).toBeCloseTo(2, 9);
    expect(lineHit[0].point.y).toBeCloseTo(0, 9);
  });
});

describe('детерминизм и численные сбои', () => {
  it('повторный вызов даёт тот же результат; нечисловые координаты — numeric', () => {
    const c1 = cubic(P(0, 0), P(1, 2), P(2, 2), P(3, 0));
    const c2 = cubic(P(0, 1), P(1, 0), P(2, 0), P(3, 1));
    expect(intersectSegments(c1, c2)).toEqual(intersectSegments(c1, c2));
    expect(intersectSegments(circle(0, 0, 2), circle(2, 0, 2))).toEqual(
      intersectSegments(circle(0, 0, 2), circle(2, 0, 2)),
    );
    let caught: unknown;
    try {
      intersectSegments(line(Number.NaN, 0, 1, 1), line(0, 0, 1, 1));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CurveGeometryError);
    expect((caught as CurveGeometryError).reason).toBe('numeric');
    expect(() =>
      crossSegmentWithLine(line(0, 0, 1, 1), P(Number.NaN, 0), P(1, 0)),
    ).toThrow(CurveGeometryError);
  });
});
