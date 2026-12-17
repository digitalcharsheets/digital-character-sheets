import { describe, expect, it } from 'vitest';

import {
  segmentEnd,
  segmentPointAt,
  segmentStart,
  toCurveContours,
  toCurveRegion,
  toCurveSegments,
  type SceneArcPrimitive,
  type ScenePathContour,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  arcSeg,
  contourOf,
  expectContourConnected as expectConnected,
  lContour,
  pathOf,
  point,
  RING_OPEN,
  RING_WITH_HOLE,
  primitiveUnionArea as unionArea,
} from '@tests/support/curve-render-shapes';

/**
 * Адаптеры кривых v7 в мировые сегменты ядра: `arc` — дугой (и хордой у
 * замкнутой), v7-`path` — контурами L/C/A с неявным замыканием. `A`
 * строится через `svgArcCenter`, поэтому дуга остаётся дугой на том же
 * эллипсе, а не ломаной. Catmull-Rom v6 остался только в миграции.
 */

function arc(overrides: Partial<SceneArcPrimitive> = {}): SceneArcPrimitive {
  return {
    id: 'sp_0000000007',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 5,
    cy: 5,
    rx: 2,
    ry: 2,
    start: 0,
    end: 180,
    closed: false,
    ...overrides,
  };
}

function path(
  contours: ScenePathContour[],
  width?: number,
): ScenePathPrimitive {
  return pathOf('sp_0000000002', contours, {
    role: 'floor',
    ...(width === undefined ? {} : { width }),
  });
}

describe('toCurve*: arc', () => {
  it('открытая дуга → один A с углами в радианах, region = null', () => {
    const contours = toCurveContours(arc());
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(false);
    expect(contours[0].segments).toHaveLength(1);
    const segment = contours[0].segments[0];
    if (segment.kind !== 'A') throw new Error('ожидалась дуга');
    expect(segment).toMatchObject({
      cx: 5,
      cy: 5,
      rx: 2,
      ry: 2,
      rotation: 0,
    });
    expect(segment.start).toBeCloseTo(0, 12);
    expect(segment.end).toBeCloseTo(Math.PI, 12);
    // 0° = +X: начало (7;5), 180° — (3;5); дуга идёт по часовой (через y=7).
    expect(segmentStart(segment).x).toBeCloseTo(7, 12);
    expect(segmentStart(segment).y).toBeCloseTo(5, 12);
    expect(segmentEnd(segment).x).toBeCloseTo(3, 12);
    expect(segmentEnd(segment).y).toBeCloseTo(5, 12);
    expect(segmentPointAt(segment, 0.5).y).toBeCloseTo(7, 12);
    expect(toCurveRegion(arc())).toBeNull();
  });

  it('замкнутая дуга → A и хорда L; регион — сегмент круга', () => {
    const closedArc = arc({ closed: true });
    const contours = toCurveContours(closedArc);
    expect(contours[0].closed).toBe(true);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'A',
      'L',
    ]);
    expectConnected(contours[0]);
    // Хорда — из конца дуги в начало: (3;5) → (7;5).
    const chord = contours[0].segments[1];
    if (chord.kind !== 'L') throw new Error('ожидалась хорда');
    expect(chord.a.x).toBeCloseTo(3, 12);
    expect(chord.a.y).toBeCloseTo(5, 12);
    expect(chord.b.x).toBeCloseTo(7, 12);
    expect(chord.b.y).toBeCloseTo(5, 12);
    expect(unionArea(closedArc)).toBeCloseTo(2 * Math.PI, 6);
  });

  it('произвольные углы и полуоси: четверть эллипса', () => {
    const quarter = arc({
      cx: 4,
      cy: 4,
      rx: 3,
      ry: 2,
      start: 270,
      end: 360,
      closed: true,
    });
    const [curve] = toCurveContours(quarter)[0].segments;
    if (curve.kind !== 'A') throw new Error('ожидалась дуга');
    expect(curve.start).toBeCloseTo((270 * Math.PI) / 180, 12);
    expect(curve.end).toBeCloseTo(Math.PI * 2, 12);
    expect(segmentStart(curve).x).toBeCloseTo(4, 12);
    expect(segmentStart(curve).y).toBeCloseTo(2, 12);
    expect(segmentEnd(curve).x).toBeCloseTo(7, 12);
    expect(segmentEnd(curve).y).toBeCloseTo(4, 12);
    expect(unionArea(quarter)).toBeGreaterThan(0);
  });

  it('вырожденная дуга (нулевые радиусы) не даёт сегментов и региона', () => {
    const broken = arc({ rx: 0, closed: true });
    expect(toCurveSegments(broken)).toEqual([]);
    expect(toCurveRegion(broken)).toBeNull();
  });
});

describe('toCurve*: v7 path (L/C/A)', () => {
  it('открытый контур: C и L, region = null', () => {
    const primitive = path(
      [
        contourOf(
          point(1, 1),
          [
            {
              type: 'C',
              c1x: 3,
              c1y: 0.5,
              c2x: 5,
              c2y: 0.5,
              x: 7,
              y: 1,
            },
            { type: 'L', x: 9, y: 3 },
          ],
          false,
        ),
      ],
      0.5,
    );
    const contours = toCurveContours(primitive);
    expect(contours).toHaveLength(1);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'C',
      'L',
    ]);
    expectConnected(contours[0]);
    expect(toCurveRegion(primitive)).toBeNull();
    // Сэмпл кубики t=0.5 лежит на кривой, а не на хорде y=1.
    expect(segmentPointAt(contours[0].segments[0], 0.5).y).toBeLessThan(1);
  });

  it('замкнутый контур без прихода в start получает замыкающую L', () => {
    const primitive = path([
      lContour([point(1, 1), point(5, 1), point(5, 5), point(1, 5)]),
    ]);
    const contours = toCurveContours(primitive);
    expect(contours[0].closed).toBe(true);
    expect(contours[0].segments).toHaveLength(4);
    expect(contours[0].segments[3]).toMatchObject({
      kind: 'L',
      b: point(1, 1),
    });
    expectConnected(contours[0]);
    expect(unionArea(primitive)).toBeCloseTo(16, 9);
  });

  it('замкнутый контур, пришедший в start, не получает лишней L', () => {
    const explicit = path([
      lContour([point(0, 0), point(4, 0), point(4, 3), point(0, 0)], true),
    ]);
    expect(toCurveContours(explicit)[0].segments).toHaveLength(3);
    expect(unionArea(explicit)).toBeCloseTo(6, 9);
  });

  it('A-сегмент строится через svgArcCenter: дуга, а не ломаная', () => {
    // start (0;0) → A радиусом 4 по часовой к (4;4) → L в (0;4) → замыкание.
    // Для sweep=true и малой дуги центр — (0;4): четверть круга.
    const primitive = path([
      contourOf(
        point(0, 0),
        [arcSeg(4, 4, { rx: 4, ry: 4 }), { type: 'L', x: 0, y: 4 }],
        true,
      ),
    ]);
    const contours = toCurveContours(primitive);
    const [curve, line] = contours[0].segments;
    if (curve.kind !== 'A') throw new Error('ожидалась дуга');
    expect(curve.cx).toBeCloseTo(0, 9);
    expect(curve.cy).toBeCloseTo(4, 9);
    expect(curve.rx).toBeCloseTo(4, 9);
    expect(curve.ry).toBeCloseTo(4, 9);
    expect(curve.rotation).toBeCloseTo(0, 12);
    expect(segmentStart(curve).x).toBeCloseTo(0, 9);
    expect(segmentStart(curve).y).toBeCloseTo(0, 9);
    expect(segmentEnd(curve).x).toBeCloseTo(4, 9);
    expect(segmentEnd(curve).y).toBeCloseTo(4, 9);
    expect(line.kind).toBe('L');
    expectConnected(contours[0]);
    expect(unionArea(primitive)).toBeCloseTo(4 * Math.PI, 5);
  });

  it('A с поворотом осей и largeArc/sweep сохраняет эллипс и флаги', () => {
    // rx=4, ry=2, rotation=90°, largeArc=true, sweep=false: большая дуга
    // из (2;2) в (2;6) уходит влево от хорды.
    const primitive = path([
      contourOf(
        point(2, 2),
        [
          arcSeg(2, 6, {
            rx: 4,
            ry: 2,
            rotation: 90,
            largeArc: true,
            sweep: false,
          }),
        ],
        false,
      ),
    ]);
    const [segment] = toCurveSegments(primitive);
    if (segment.kind !== 'A') throw new Error('ожидалась дуга');
    expect(segment.rotation).toBeCloseTo(Math.PI / 2, 12);
    expect(segment.end - segment.start).toBeLessThan(0);
    expect(Math.abs(segment.end - segment.start)).toBeGreaterThan(Math.PI);
    expect(segmentEnd(segment).x).toBeCloseTo(2, 9);
    expect(segmentEnd(segment).y).toBeCloseTo(6, 9);
    expect(segmentPointAt(segment, 0.5).x).toBeLessThan(1);
  });

  it('несколько контуров: дырка и смешанный open+closed', () => {
    const primitive = path([...RING_WITH_HOLE, RING_OPEN]);
    expect(toCurveContours(primitive).map((item) => item.closed)).toEqual([
      true,
      true,
      false,
    ]);
    const region = toCurveRegion(primitive);
    expect(region!.contours).toHaveLength(2);
    expect(unionArea(primitive)).toBeCloseTo(100 - 16, 8);
  });

  it('вырожденный контур, A с совпавшими концами и нулевые радиусы', () => {
    const empty = path([contourOf(point(1, 1), [], false)]);
    expect(toCurveSegments(empty)).toEqual([]);
    expect(toCurveRegion(empty)).toBeNull();
    // A с совпавшими концами пропускается (полный оборот в A не хранится).
    const zeroArc = path([
      contourOf(point(2, 2), [arcSeg(2, 2), { type: 'L', x: 2, y: 2 }], true),
    ]);
    expect(toCurveSegments(zeroArc)).toEqual([]);
    expect(toCurveRegion(zeroArc)).toBeNull();
    // Нулевые радиусы A в SVG — прямая.
    const lineArc = path([
      contourOf(
        point(0, 0),
        [
          arcSeg(4, 0, { rx: 0, ry: 0 }),
          { type: 'L', x: 4, y: 3 },
          { type: 'L', x: 0, y: 3 },
        ],
        true,
      ),
    ]);
    expect(toCurveSegments(lineArc).map((segment) => segment.kind)).toEqual([
      'L',
      'L',
      'L',
      'L',
    ]);
    expect(unionArea(lineArc)).toBeCloseTo(12, 9);
  });
});
