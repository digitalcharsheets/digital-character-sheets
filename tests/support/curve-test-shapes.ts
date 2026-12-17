import { expect } from 'vitest';

import {
  booleanCurved,
  curveComponentsArea,
  curveLoopSignedArea,
  segmentPointAt,
  type CurveArc,
  type CurveBooleanResult,
  type CurveComponent,
  type CurveContour,
  type CurveRegion,
  type CurveSegment,
  type CurveSplitResult,
  type ScenePoint,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CURVE TEST SHAPES ──────────────────────────────────────────
 * Фигуры и проверки для тестов булевых операций и разреза прямой. Фигуры
 * строятся в мировых сегментах L/A/C, как их отдал бы адаптер: контуры —
 * по часовой стрелке на экране, эллипсы — две полудуги. Только для тестов:
 * в рантайм и корпус не входит.
 */

export const EMPTY: CurveRegion = { contours: [] };
export const TWO_PI = Math.PI * 2;
export type P = readonly [number, number];

export function line(a: P, b: P): CurveSegment {
  return { kind: 'L', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } };
}

export function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
): CurveArc {
  return { kind: 'A', cx, cy, rx, ry, rotation: 0, start, end };
}

export function ring(points: readonly P[]): CurveContour {
  const segments = points.map((point, index) =>
    line(point, points[(index + 1) % points.length]),
  );
  return { closed: true, segments };
}

export function regionOf(...contours: CurveContour[]): CurveRegion {
  return { contours };
}

export function polygon(points: readonly P[]): CurveRegion {
  return regionOf(ring(points));
}

/** Прямоугольник; `clockwise=false` — обход против часовой (evenodd тот же). */
export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  clockwise = true,
): CurveRegion {
  const points: P[] = clockwise
    ? [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ]
    : [
        [x, y],
        [x, y + h],
        [x + w, y + h],
        [x + w, y],
      ];
  return regionOf(ring(points));
}

export function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): CurveRegion {
  const half = (start: number, end: number) => arc(cx, cy, rx, ry, start, end);
  return regionOf({
    closed: true,
    segments: [half(0, Math.PI), half(Math.PI, TWO_PI)],
  });
}

export function circle(cx: number, cy: number, r: number): CurveRegion {
  return ellipse(cx, cy, r, r);
}

/** Кубический «блоб» вокруг эллипса: четыре C-сегмента (строгие C в результате). */
export function blob(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): CurveRegion {
  const at = (x: number, y: number) => ({ x: cx + x, y: cy + y });
  const k = 0.5522847498307936;
  const kx = rx * k;
  const ky = ry * k;
  const cubic = (p0: P, c1: P, c2: P, p3: P): CurveSegment => ({
    kind: 'C',
    p0: at(...p0),
    c1: at(...c1),
    c2: at(...c2),
    p3: at(...p3),
  });
  return regionOf({
    closed: true,
    segments: [
      cubic([rx, 0], [rx, ky], [kx, ry], [0, ry]),
      cubic([0, ry], [-kx, ry], [-rx, ky], [-rx, 0]),
      cubic([-rx, 0], [-rx, -ky], [-kx, -ry], [0, -ry]),
      cubic([0, -ry], [kx, -ry], [rx, -ky], [rx, 0]),
    ],
  });
}

/** Линза окружностей R=5 с центрами (0,0) и (6,0): контур только из дуг. */
export function lens(): CurveRegion {
  const left = arc(6, 0, 5, 5, Math.atan2(4, -3), Math.atan2(-4, -3) + TWO_PI);
  const right = arc(0, 0, 5, 5, Math.atan2(-4, 3), Math.atan2(4, 3));
  return regionOf({ closed: true, segments: [left, right] });
}

/** Замкнутый контур: S-кубика сверху и три L; кубика пересекает y=0, но не себя. */
export function sCurve(): CurveRegion {
  const curve: CurveSegment = {
    kind: 'C',
    p0: { x: 0, y: 0 },
    c1: { x: 1, y: -2 },
    c2: { x: 3, y: 2 },
    p3: { x: 4, y: 0 },
  };
  const segments = [
    curve,
    line([4, 0], [4, 4]),
    line([4, 4], [0, 4]),
    line([0, 4], [0, 0]),
  ];
  return regionOf({ closed: true, segments });
}

/** Кольцо: внешний квадрат [0,10]² и квадратная дырка [3,7]². */
export function donut(): CurveRegion {
  return regionOf(
    ring([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]),
    ring([
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
    ]),
  );
}

/** «Бабочка»: самопересекающийся контур; evenodd даёт два треугольника по 4. */
export function bowtie(): CurveRegion {
  return regionOf(
    ring([
      [0, 0],
      [4, 4],
      [4, 0],
      [0, 4],
    ]),
  );
}

// ─── Проверки ───────────────────────────────────────────────────────────────

export type Success = Extract<CurveBooleanResult, { ok: true }>;
export type SplitSuccess = Extract<CurveSplitResult, { ok: true }>;
export type OpKey = 'union' | 'intersect' | 'difference' | 'reverse' | 'xor';
export interface AllOps {
  union: Success;
  intersect: Success;
  difference: Success;
  reverse: Success;
  xor: Success;
}
export type ShapeSpec = readonly [
  components: number,
  holes: number,
  kinds: string,
];

export function ok(result: CurveBooleanResult): Success {
  if (!result.ok)
    throw new Error(`booleanCurved: ${result.reason} ${result.message ?? ''}`);
  return result;
}

export function okSplit(result: CurveSplitResult): SplitSuccess {
  if (!result.ok)
    throw new Error(
      `splitRegionByLine: ${result.reason} ${result.message ?? ''}`,
    );
  return result;
}

export function expectClose(
  actual: number,
  expected: number,
  tolerance = 1e-5,
): void {
  expect(
    Math.abs(actual - expected),
    `actual ${actual}, expected ${expected}`,
  ).toBeLessThanOrEqual(tolerance + 1e-9 * Math.abs(expected));
}

export function segmentsOf(components: CurveComponent[]): CurveSegment[] {
  return components.flatMap((component) => [
    ...component.outer.segments,
    ...component.holes.flatMap((hole) => hole.segments),
  ]);
}

export function kindsOf(components: CurveComponent[]): string {
  return [...new Set(segmentsOf(components).map((segment) => segment.kind))]
    .sort()
    .join('');
}

export function holesOf(components: CurveComponent[]): number {
  return components.reduce(
    (total, component) => total + component.holes.length,
    0,
  );
}

export function contourArea(contour: CurveContour): number {
  return Math.abs(curveLoopSignedArea(contour.segments));
}

/** Мемоизация набора операций: каждый it берёт уже посчитанное. */
export function lazy<T>(factory: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= factory());
}

/** Инварианты площадей + совпадение `area` с площадью компонент. */
export function expectInvariants(
  a: CurveRegion,
  areaA: number,
  b: CurveRegion,
  areaB: number,
  tolerance = 1e-5,
): AllOps {
  const all: AllOps = {
    union: ok(booleanCurved('union', a, b)),
    intersect: ok(booleanCurved('intersect', a, b)),
    difference: ok(booleanCurved('difference', a, b)),
    reverse: ok(booleanCurved('difference', b, a)),
    xor: ok(booleanCurved('xor', a, b)),
  };
  const { union, intersect, difference, reverse, xor } = all;
  expectClose(union.area, areaA + areaB - intersect.area, tolerance);
  expectClose(difference.area, areaA - intersect.area, tolerance);
  expectClose(reverse.area, areaB - intersect.area, tolerance);
  expectClose(xor.area, areaA + areaB - 2 * intersect.area, tolerance);
  for (const result of Object.values(all)) {
    expectClose(result.area, curveComponentsArea(result.components), 1e-9);
    expect(result.area).toBeGreaterThanOrEqual(0);
  }
  return all;
}

/** Число компонент, дырок и набор типов сегментов для одного набора компонент. */
export function expectComponentShape(
  name: string,
  components: CurveComponent[],
  spec: ShapeSpec,
): void {
  const [count, holes, kinds] = spec;
  expect(holesOf(components), `${name}: holes`).toBe(holes);
  expect(kindsOf(components), `${name}: kinds`).toBe(kinds);
  expect(components, `${name}: components`).toHaveLength(count);
}

/** Число компонент, дырок и набор типов сегментов по выбранным операциям. */
export function expectShapes(
  all: Partial<Record<OpKey, Success>>,
  specs: Partial<Record<OpKey, ShapeSpec>>,
): void {
  for (const key of Object.keys(specs) as OpKey[]) {
    const result = all[key];
    if (!result) throw new Error(`операция ${key} не посчитана`);
    expectComponentShape(key, result.components, specs[key] as ShapeSpec);
  }
}

export function expectEmpty(result: Success): void {
  expect(result.components).toEqual([]);
  expect(result.area).toBe(0);
}

/** side(p) = cross(b−a, p−a): знак стороны прямой разреза. */
export function sideOf(
  lineA: ScenePoint,
  lineB: ScenePoint,
  point: ScenePoint,
): number {
  const dirX = lineB.x - lineA.x;
  const dirY = lineB.y - lineA.y;
  return dirX * (point.y - lineA.y) - dirY * (point.x - lineA.x);
}

/**
 * Каждый сегмент результата (по сэмплам вдоль него) лежит в своей
 * полуплоскости с точностью до допуска: точки на самой прямой (разрез,
 * общее ребро) дают side=0 и допустимы.
 */
export function expectInHalf(
  components: CurveComponent[],
  lineA: ScenePoint,
  lineB: ScenePoint,
  side: 'negative' | 'positive',
  tolerance = 1e-5,
): void {
  const sign = side === 'negative' ? -1 : 1;
  for (const segment of segmentsOf(components)) {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const value = sideOf(lineA, lineB, segmentPointAt(segment, t)) * sign;
      expect(value, `side=${value}, t=${t}`).toBeGreaterThanOrEqual(-tolerance);
    }
  }
}
