import { describe, expect, it } from 'vitest';

import {
  booleanCurved,
  curveLoopSignedArea,
  toCurveContours,
  toCurveRegion,
  toCurveSegments,
  type CurveContour,
  type CurveSegment,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  expectContourConnected as expectConnected,
  point,
  primitiveUnionArea as unionArea,
} from '@tests/support/curve-render-shapes';

/**
 * Адаптеры старых фигур (rect/ellipse/polygon/polyline) в мировые сегменты
 * ядра: точные L/A, дырки отдельными контурами, открытая полилиния — не
 * регион. `arc` и v7-`path` проверяются в `curve-adapters-curves.test.ts`.
 */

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

function allSegments(contours: CurveContour[]): CurveSegment[] {
  return contours.flatMap((item) => item.segments);
}

describe('toCurve*: старые фигуры', () => {
  it('rect → 4 L, ellipse → 2 A полного эллипса, площади', () => {
    const rectContours = toCurveContours(rect(2, 3, 4, 5));
    expect(rectContours).toHaveLength(1);
    expect(rectContours[0].closed).toBe(true);
    expect(rectContours[0].segments.map((segment) => segment.kind)).toEqual([
      'L',
      'L',
      'L',
      'L',
    ]);
    expectConnected(rectContours[0]);
    expect(Math.abs(curveLoopSignedArea(rectContours[0].segments))).toBeCloseTo(
      20,
      12,
    );
    expect(unionArea(rect(2, 3, 4, 5))).toBeCloseTo(20, 9);
    expect(toCurveSegments(rect(2, 3, 4, 5))).toHaveLength(4);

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
    const ellipseContours = toCurveContours(ellipse);
    expect(ellipseContours[0].segments.map((segment) => segment.kind)).toEqual([
      'A',
      'A',
    ]);
    expectConnected(ellipseContours[0]);
    expect(
      Math.abs(curveLoopSignedArea(ellipseContours[0].segments)),
    ).toBeCloseTo(6 * Math.PI, 9);
    expect(unionArea(ellipse)).toBeCloseTo(6 * Math.PI, 6);
  });

  it('polygon с дыркой → кольцо и контур-дырка (evenodd), polyline → open', () => {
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
    expect(allSegments(contours)).toHaveLength(8);
    expect(unionArea(polygon)).toBeCloseTo(64 - 16, 9);
    const own = booleanCurved('union', toCurveRegion(polygon)!, {
      contours: [],
    });
    expect(own.ok).toBe(true);
    if (own.ok) {
      expect(own.components).toHaveLength(1);
      expect(own.components[0].holes).toHaveLength(1);
    }

    const polyline: ScenePrimitive = {
      id: 'sp_0000000005',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [point(1, 1), point(4, 1), point(4, 3)],
      width: 0.3,
    };
    const line = toCurveContours(polyline);
    expect(line[0]).toMatchObject({ closed: false });
    expect(line[0].segments.map((segment) => segment.kind)).toEqual(['L', 'L']);
    expectConnected(line[0]);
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
