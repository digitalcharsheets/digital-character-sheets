import { describe, expect, it } from 'vitest';

import {
  booleanCurved,
  curveComponentsArea,
  curveLoopSignedArea,
  pathToPolyline,
  segmentEnd,
  segmentPointAt,
  segmentStart,
  toCurveContours,
  toCurveRegion,
  toCurveSegments,
  type CurveContour,
  type CurveSegment,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
} from '@/lib/scene';

/**
 * Адаптеры примитивов v6 в мировые сегменты ядра. Здесь проверяется не
 * геометрия пересечений (она в curve-*), а то, что старые фигуры попадают в
 * ядро без потерь: rect/ellipse/polygon/polyline — точными L/A, а v6-`path`
 * (Catmull-Rom) — теми же кубиками, что рисует `path-geometry`.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });

function rect(x: number, y: number, w: number, h: number): ScenePrimitive {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x,
    y,
    w,
    h,
  };
}

function path(
  points: ScenePoint[],
  closed: boolean,
  width?: number,
): ScenePathPrimitive {
  return {
    id: 'sp_0000000002',
    kind: 'path',
    role: 'floor',
    opacity: 1,
    points,
    closed,
    ...(width === undefined ? {} : { width }),
  };
}

function allSegments(contours: CurveContour[]): CurveSegment[] {
  return contours.flatMap((contour) => contour.segments);
}

function expectConnected(contour: CurveContour): void {
  const { segments } = contour;
  expect(segments.length).toBeGreaterThan(0);
  for (let index = 0; index < segments.length; index += 1) {
    const next = segments[(index + 1) % segments.length];
    if (!contour.closed && index === segments.length - 1) break;
    const end = segmentEnd(segments[index]);
    const start = segmentStart(next);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(1e-12);
  }
}

function unionArea(primitive: ScenePrimitive): number {
  const region = toCurveRegion(primitive);
  expect(region).not.toBeNull();
  const result = booleanCurved('union', region!, { contours: [] });
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(
    Math.abs(result.area - curveComponentsArea(result.components)),
  ).toBeLessThan(1e-9);
  return result.area;
}

describe('toCurve*: фигуры v6', () => {
  it('rect → замкнутый контур из четырёх L, площадь w·h', () => {
    const contours = toCurveContours(rect(2, 3, 4, 5));
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(true);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'L',
      'L',
      'L',
      'L',
    ]);
    expectConnected(contours[0]);
    expect(Math.abs(curveLoopSignedArea(contours[0].segments))).toBeCloseTo(
      20,
      12,
    );
    expect(unionArea(rect(2, 3, 4, 5))).toBeCloseTo(20, 9);
    expect(toCurveSegments(rect(2, 3, 4, 5))).toHaveLength(4);
  });

  it('ellipse → две дуги полного эллипса, площадь π·rx·ry', () => {
    const ellipse: ScenePrimitive = {
      id: 'sp_0000000003',
      kind: 'ellipse',
      role: 'water',
      opacity: 1,
      cx: 5,
      cy: 4,
      rx: 3,
      ry: 2,
    };
    const contours = toCurveContours(ellipse);
    expect(contours).toHaveLength(1);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'A',
      'A',
    ]);
    expectConnected(contours[0]);
    expect(Math.abs(curveLoopSignedArea(contours[0].segments))).toBeCloseTo(
      6 * Math.PI,
      9,
    );
    expect(unionArea(ellipse)).toBeCloseTo(6 * Math.PI, 6);
  });

  it('polygon с дыркой → внешнее кольцо и отдельный контур-дырка (evenodd)', () => {
    const polygon: ScenePrimitive = {
      id: 'sp_0000000004',
      kind: 'polygon',
      role: 'floor',
      opacity: 1,
      points: [point(0, 0), point(8, 0), point(8, 8), point(0, 8)],
      holes: [[point(2, 2), point(6, 2), point(6, 6), point(2, 6)]],
    };
    const contours = toCurveContours(polygon);
    expect(contours).toHaveLength(2);
    expect(contours.every((contour) => contour.closed)).toBe(true);
    expect(allSegments(contours)).toHaveLength(8);
    expect(unionArea(polygon)).toBeCloseTo(64 - 16, 9);
    const region = toCurveRegion(polygon)!;
    const result = booleanCurved('union', region, { contours: [] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.components).toHaveLength(1);
      expect(result.components[0].holes).toHaveLength(1);
    }
  });

  it('polyline → открытый контур, region = null', () => {
    const polyline: ScenePrimitive = {
      id: 'sp_0000000005',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [point(1, 1), point(4, 1), point(4, 3)],
      width: 0.3,
    };
    const contours = toCurveContours(polyline);
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(false);
    expect(contours[0].segments).toHaveLength(2);
    expectConnected(contours[0]);
    expect(toCurveSegments(polyline).map((segment) => segment.kind)).toEqual([
      'L',
      'L',
    ]);
    expect(toCurveRegion(polyline)).toBeNull();
  });

  it('label не даёт ни контуров, ни сегментов, ни региона', () => {
    const label: ScenePrimitive = {
      id: 'sp_0000000006',
      kind: 'label',
      x: 2,
      y: 2,
      text: 'Зал',
      opacity: 1,
    };
    expect(toCurveContours(label)).toEqual([]);
    expect(toCurveSegments(label)).toEqual([]);
    expect(toCurveRegion(label)).toBeNull();
  });
});

describe('toCurve*: v6 path (Catmull-Rom → C)', () => {
  const openPoints = [point(0, 0), point(2, 1), point(4, 0), point(6, 2)];
  const closedPoints = [point(1, 1), point(5, 1), point(5, 4), point(2, 5)];

  it('открытый path → n−1 кубик; форма совпадает с path-geometry', () => {
    const primitive = path(openPoints, false, 0.4);
    const contours = toCurveContours(primitive);
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(false);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'C',
      'C',
      'C',
    ]);
    expectConnected(contours[0]);
    // Сэмплы старой кривой лежат ровно на тех же кубиках: t-доли те же 8 шагов.
    const samples = pathToPolyline(primitive);
    const segments = contours[0].segments;
    const perSegment = (samples.length - 1) / segments.length;
    for (let index = 0; index < segments.length; index += 1) {
      for (let step = 0; step <= perSegment; step += 1) {
        const expected = samples[index * perSegment + step];
        const actual = segmentPointAt(segments[index], step / perSegment);
        expect(
          Math.hypot(actual.x - expected.x, actual.y - expected.y),
        ).toBeLessThan(1e-12);
      }
    }
    expect(toCurveRegion(primitive)).toBeNull();
  });

  it('замкнутый path → n кубик, последняя возвращается в start; регион заливается', () => {
    const primitive = path(closedPoints, true);
    const contours = toCurveContours(primitive);
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(true);
    expect(contours[0].segments).toHaveLength(closedPoints.length);
    expect(contours[0].segments.every((segment) => segment.kind === 'C')).toBe(
      true,
    );
    expectConnected(contours[0]);
    const start = segmentStart(contours[0].segments[0]);
    const end = segmentEnd(
      contours[0].segments[contours[0].segments.length - 1],
    );
    expect(Math.hypot(start.x - end.x, start.y - end.y)).toBeLessThan(1e-12);
    const region = toCurveRegion(primitive);
    expect(region).not.toBeNull();
    expect(region!.contours).toHaveLength(1);
    // Площадь замкнутой кривой положительна и конечна; ядро строит ту же область.
    const own = booleanCurved('union', region!, { contours: [] });
    expect(own.ok).toBe(true);
    if (own.ok) {
      expect(own.components).toHaveLength(1);
      expect(own.area).toBeGreaterThan(1);
    }
  });

  it('замкнутый path с тремя точками — валидный регион из трёх C-сегментов', () => {
    const triangle = path([point(0, 0), point(4, 0), point(2, 3)], true);
    const contours = toCurveContours(triangle);
    expect(contours[0].segments).toHaveLength(3);
    expect(allSegments(contours).every((segment) => segment.kind === 'C')).toBe(
      true,
    );
    expect(unionArea(triangle)).toBeGreaterThan(0);
  });

  it('вырожденный path (1 точка) не даёт сегментов и не является регионом', () => {
    const single = path([point(1, 1)], false);
    expect(toCurveSegments(single)).toEqual([]);
    expect(toCurveRegion(single)).toBeNull();
  });
});
