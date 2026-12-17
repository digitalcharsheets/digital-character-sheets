import { expect } from 'vitest';

import {
  CURVE_EPS,
  intersectSegments,
  segmentPointAt,
  type CurveArc,
  type CurveCubic,
  type CurveLine,
  type CurveSegment,
  type LineCrossing,
  type ScenePoint,
  type SegmentIntersection,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CURVE INTERSECT TEST SHAPES ────────────────────────────────
 * Конструкторы мировых сегментов и проверки для `curve-intersect.test.ts` и
 * `curve-intersect-curves.test.ts`: остаток пересечения, параметры, симметрия
 * пары, пересечения с бесконечной прямой. Только для тестов: в рантайм и
 * корпус не входит.
 */

export const P = (x: number, y: number): ScenePoint => ({ x, y });

export const line = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): CurveLine => ({
  kind: 'L',
  a: P(ax, ay),
  b: P(bx, by),
});

export const arc = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  start: number,
  end: number,
): CurveArc => ({ kind: 'A', cx, cy, rx, ry, rotation, start, end });

/** Полный оборот с началом в нижней точке: узлы не попадают на шов дуги. */
export const fullArc = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation = 0,
): CurveArc => arc(cx, cy, rx, ry, rotation, -Math.PI / 2, (3 * Math.PI) / 2);

export const circle = (cx: number, cy: number, r: number): CurveArc =>
  fullArc(cx, cy, r, r);

export const cubic = (
  p0: ScenePoint,
  c1: ScenePoint,
  c2: ScenePoint,
  p3: ScenePoint,
): CurveCubic => ({ kind: 'C', p0, c1, c2, p3 });

/** Прямая, записанная кубикой: контрольные точки на 1/3 и 2/3 хорды. */
export const straight = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
): CurveCubic =>
  cubic(
    P(ax, ay),
    P(ax + (bx - ax) / 3, ay + (by - ay) / 3),
    P(ax + (2 * (bx - ax)) / 3, ay + (2 * (by - ay)) / 3),
    P(bx, by),
  );

export const dist = (p: ScenePoint, q: ScenePoint): number =>
  Math.hypot(p.x - q.x, p.y - q.y);

export interface PointExpectation {
  x: number;
  y: number;
  kind?: SegmentIntersection['kind'];
}

/** Проверяет остаток, порядок по t1 и ожидаемые точки/типы. */
export function check(
  a: CurveSegment,
  b: CurveSegment,
  expected: PointExpectation[],
): SegmentIntersection[] {
  const hits = intersectSegments(a, b);
  expect(hits).toHaveLength(expected.length);
  for (const hit of hits) {
    const pa = segmentPointAt(a, hit.t1);
    const pb = segmentPointAt(b, hit.t2);
    expect(dist(pa, pb)).toBeLessThanOrEqual(CURVE_EPS.onCurve);
    expect(dist(pa, hit.point)).toBeLessThanOrEqual(CURVE_EPS.onCurve);
    expect(dist(pb, hit.point)).toBeLessThanOrEqual(CURVE_EPS.onCurve);
    expect(Math.min(hit.t1, hit.t2)).toBeGreaterThanOrEqual(0);
    expect(Math.max(hit.t1, hit.t2)).toBeLessThanOrEqual(1);
  }
  for (let i = 1; i < hits.length; i += 1) {
    expect(hits[i - 1].t1).toBeLessThanOrEqual(hits[i].t1);
  }
  expected.forEach((item, index) => {
    expect(hits[index].point.x).toBeCloseTo(item.x, 5);
    expect(hits[index].point.y).toBeCloseTo(item.y, 5);
    if (item.kind) expect(hits[index].kind).toBe(item.kind);
  });
  return hits;
}

export function checkParams(
  hits: SegmentIntersection[],
  expected: { t1: number; t2: number }[],
): void {
  expect(hits).toHaveLength(expected.length);
  expected.forEach((item, index) => {
    expect(hits[index].t1).toBeCloseTo(item.t1, 6);
    expect(hits[index].t2).toBeCloseTo(item.t2, 6);
  });
}

export function expectNone(a: CurveSegment, b: CurveSegment): void {
  expect(intersectSegments(a, b)).toEqual([]);
}

/** Симметрия пары: (a,b) и (b,a) дают одни точки с переставленными t1/t2. */
export function expectSwap(a: CurveSegment, b: CurveSegment): void {
  const forward = intersectSegments(a, b);
  const backward = intersectSegments(b, a);
  expect(backward).toHaveLength(forward.length);
  for (const hit of forward) {
    const match = backward.find(
      (item) => dist(item.point, hit.point) <= CURVE_EPS.point,
    );
    expect(match).toBeDefined();
    if (!match) continue;
    expect(match.t1).toBeCloseTo(hit.t2, 6);
    expect(match.t2).toBeCloseTo(hit.t1, 6);
  }
}

/**
 * Канонический кейс «окружность r=2 × горизонтальный сегмент от (−3,0) до
 * (3,0)»: две точки (2,0) и (−2,0), t1=0.25/0.75 на окружности и t2=5/6, 1/6
 * на прямой или прямой-кубике. Общий для L×A и A×C, чтобы не дублировать
 * одинаковые ожидания в двух тестах.
 */
export function expectCircleCrossings(a: CurveSegment, b: CurveSegment): void {
  const hits = check(a, b, [
    { x: 2, y: 0, kind: 'cross' },
    { x: -2, y: 0, kind: 'cross' },
  ]);
  checkParams(hits, [
    { t1: 0.25, t2: 5 / 6 },
    { t1: 0.75, t2: 1 / 6 },
  ]);
}

function lineDistance(p: ScenePoint, a: ScenePoint, b: ScenePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / Math.hypot(dx, dy);
}

/** Остаток пересечения с бесконечной прямой: точка на сегменте и на прямой. */
export function checkLine(
  seg: CurveSegment,
  lineA: ScenePoint,
  lineB: ScenePoint,
  hits: LineCrossing[],
): void {
  for (let i = 1; i < hits.length; i += 1) {
    expect(hits[i - 1].t).toBeLessThanOrEqual(hits[i].t);
  }
  for (const hit of hits) {
    expect(hit.t).toBeGreaterThanOrEqual(0);
    expect(hit.t).toBeLessThanOrEqual(1);
    expect(dist(hit.point, segmentPointAt(seg, hit.t))).toBeLessThanOrEqual(
      CURVE_EPS.onCurve,
    );
    expect(lineDistance(hit.point, lineA, lineB)).toBeLessThanOrEqual(
      CURVE_EPS.onCurve,
    );
  }
}
