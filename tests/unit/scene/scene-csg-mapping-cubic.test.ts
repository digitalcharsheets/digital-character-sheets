import { describe, expect, it } from 'vitest';

import {
  arcPointAtAngle,
  arcSweep,
  countPrimitivePoints,
  curveComponentsArea,
  curveLoopArea,
  toCurveContours,
  type CurveLoop,
  type CurveSegment,
} from '@/lib/scene';
import { mapCsgComponents } from '@/lib/scene/ops/csg/mapping';
import {
  mergeCubicLoop,
  rotateLoopToMinVertex,
} from '@/lib/scene/ops/csg/mapping-cubic';

import {
  archCubicPairLoop,
  arcWithCubicChordLoop,
  blobLoop,
  bulgeLoop,
  closeWithLine,
  component,
  cubicCircleLoop,
  cubicPathSegment,
  cubicSegment,
  DECOR_STYLE,
  ellipseLoop,
  ellipseWithCubicHalfLoop,
  expectFailure,
  expectStrictScene,
  line,
  mapOptions,
  mapOrThrow,
  mappedArea,
  P,
  shapeOf,
  single,
  splitCubicPair,
  totalMappedArea,
} from '@tests/support/csg-mapping-shapes';

/**
 * Маппинг C (этап C2): строгий `C` в результате, round-trip через S0 и
 * strict-валидатор, дырки/части с C, границы сетки и точное слияние
 * соседних C-половин (обратный de Casteljau). L/A-маппинг — в
 * `scene-csg-mapping.test.ts`, лимиты/ошибки L/A — в
 * `scene-csg-mapping-limits.test.ts`.
 */

describe('CSG mapping C: строгий C, round-trip и границы', () => {
  it('C → path: контрольные как есть, контур замкнут, strict и round-trip', () => {
    const source = blobLoop();
    const ordered = rotateLoopToMinVertex(source.segments).map((segment) => {
      if (segment.kind !== 'C') throw new Error('ожидался C');
      return segment;
    });
    const primitives = mapOrThrow([single(source)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.fillRule).toBe('evenodd');
    expect(shape.contours).toHaveLength(1);
    const contour = shape.contours[0];
    expect(contour.closed).toBe(true);
    expect(contour.start).toEqual(ordered[0].p0);
    expect(contour.segments.map((segment) => segment.type)).toEqual([
      'C',
      'C',
      'C',
      'C',
    ]);
    contour.segments.forEach((raw, index) => {
      const segment = cubicPathSegment(raw);
      const expected = ordered[index];
      expect(segment).toMatchObject({
        c1x: expected.c1.x,
        c1y: expected.c1.y,
        c2x: expected.c2.x,
        c2y: expected.c2.y,
      });
    });
    const last = cubicPathSegment(
      contour.segments[contour.segments.length - 1],
    );
    expect(last.x).toBe(contour.start.x);
    expect(last.y).toBe(contour.start.y);
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(source)]),
      9,
    );

    const parsed = expectStrictScene(primitives);
    const roundTrip = toCurveContours(parsed.primitives[0]);
    expect(roundTrip).toHaveLength(1);
    expect(roundTrip[0].closed).toBe(true);
    const roundTripCubics = roundTrip[0].segments.map((segment) => {
      if (segment.kind !== 'C') throw new Error('ожидался C');
      return segment;
    });
    expect(roundTripCubics).toEqual(ordered);
    expect(curveLoopArea(roundTrip[0].segments)).toBeCloseTo(
      curveComponentsArea([single(source)]),
      9,
    );
  });

  it('round-trip A+C: A восстанавливается svgArcCenter, C-контрольные как есть', () => {
    const loop = arcWithCubicChordLoop();
    const [arc, chordC] = loop.segments;
    if (arc.kind !== 'A' || chordC.kind !== 'C') {
      throw new Error('ожидались A и C');
    }
    const primitives = mapOrThrow([single(loop)]);
    const shape = shapeOf(primitives[0], 'path');
    const contour = shape.contours[0];
    expect(contour.start).toEqual({ x: 8, y: 11 });
    expect(contour.segments.map((segment) => segment.type)).toEqual(['C', 'A']);
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(loop)]),
      6,
    );

    const parsed = expectStrictScene(primitives);
    const roundTrip = toCurveContours(parsed.primitives[0])[0].segments;
    expect(roundTrip.map((segment) => segment.kind)).toEqual(['C', 'A']);
    const [cubic, rebuilt] = roundTrip;
    if (cubic.kind !== 'C' || rebuilt.kind !== 'A') {
      throw new Error('ожидались C и A');
    }
    expect(cubic.p0).toEqual({ x: 8, y: 11 });
    expect(cubic.c1).toEqual(chordC.c1);
    expect(cubic.c2).toEqual(chordC.c2);
    expect(cubic.p3).toEqual({ x: 11, y: 8 });
    // svgArcCenter возвращает ту же дугу: сверяем точки вдоль sweep, а не
    // только параметры центра/углов, которые могут отличаться на 2π.
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const expected = arcPointAtAngle(arc, arc.start + arcSweep(arc) * t);
      const actual = arcPointAtAngle(
        rebuilt,
        rebuilt.start + arcSweep(rebuilt) * t,
      );
      expect(actual.x).toBeCloseTo(expected.x, 9);
      expect(actual.y).toBeCloseTo(expected.y, 9);
    }
  });

  it('дырки с C: outer C + hole A и outer C + hole C; несколько компонент', () => {
    const outer = blobLoop();
    const withArcHole = component(outer, [ellipseLoop(8, 8, 1, 1)]);
    const holePrimitives = mapOrThrow([withArcHole]);
    const holeShape = shapeOf(holePrimitives[0], 'path');
    expect(holeShape.contours).toHaveLength(2);
    expect(holeShape.contours[0].segments.every((s) => s.type === 'C')).toBe(
      true,
    );
    expect(holeShape.contours[1].segments.every((s) => s.type === 'A')).toBe(
      true,
    );
    expect(mappedArea(holeShape)).toBeCloseTo(
      curveComponentsArea([withArcHole]),
      9,
    );
    // Внешний C: 4 якоря; A-дырка: 2 якоря + 2×2 за дуги; контрольные C не в счёте.
    expect(countPrimitivePoints(holeShape)).toBe(4 + 2 + 2 * 2);
    expectStrictScene(holePrimitives);

    const withCubicHole = component(outer, [cubicCircleLoop(4, 8, 8, 1)]);
    const cubicHolePrimitives = mapOrThrow([withCubicHole]);
    const cubicHoleShape = shapeOf(cubicHolePrimitives[0], 'path');
    expect(cubicHoleShape.contours).toHaveLength(2);
    expect(
      cubicHoleShape.contours.every((contour) =>
        contour.segments.every((segment) => segment.type === 'C'),
      ),
    ).toBe(true);
    expect(mappedArea(cubicHoleShape)).toBeCloseTo(
      curveComponentsArea([withCubicHole]),
      9,
    );
    expectStrictScene(cubicHolePrimitives);

    const small = cubicCircleLoop(4, 18, 8, 1.5);
    const components = [single(small), single(outer)];
    const mapped = mapOrThrow(components, { style: DECOR_STYLE });
    expect(mapped.map((primitive) => primitive.kind)).toEqual(['path', 'path']);
    expect(mapped[0].label).toBe(DECOR_STYLE.label);
    expect(mapped[1].label).toBeUndefined();
    expect(mappedArea(mapped[0])).toBeGreaterThan(mappedArea(mapped[1]));
    expect(totalMappedArea(mapped)).toBeCloseTo(
      curveComponentsArea(components),
      9,
    );
    expectStrictScene(mapped);
  });

  it('C в петле не даёт ellipse/arc: дуга + C-хорда и «эллипс» с C-половиной → path', () => {
    const arcLoop = arcWithCubicChordLoop();
    const arcMapped = mapOrThrow([single(arcLoop)]);
    const arcShape = shapeOf(arcMapped[0], 'path');
    expect(arcShape.contours[0].segments.map((s) => s.type)).toEqual([
      'C',
      'A',
    ]);
    expect(mappedArea(arcShape)).toBeCloseTo(
      curveComponentsArea([single(arcLoop)]),
      6,
    );
    expectStrictScene(arcMapped);

    const ellipseWithC = ellipseWithCubicHalfLoop();
    const ellipseMapped = mapOrThrow([single(ellipseWithC)]);
    const ellipseShape = shapeOf(ellipseMapped[0], 'path');
    const types = ellipseShape.contours[0].segments.map((s) => s.type);
    expect(types).toContain('A');
    expect(types).toContain('C');
    expect(types).not.toContain('L');
    expect(mappedArea(ellipseShape)).toBeCloseTo(
      curveComponentsArea([single(ellipseWithC)]),
      6,
    );
    expectStrictScene(ellipseMapped);
  });

  it('C-контрольные: запас ±2·max(cols,rows) и концы в сетке', () => {
    const bulge = bulgeLoop(-10);
    const primitives = mapOrThrow([single(bulge)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours[0].segments.map((s) => s.type)).toEqual([
      'L',
      'L',
      'L',
      'C',
    ]);
    const cubic = cubicPathSegment(shape.contours[0].segments[3]);
    expect(cubic).toMatchObject({ c1x: -10, c1y: 8, c2x: -10, c2y: 4 });
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(bulge)]),
      8,
    );
    expectStrictScene(primitives);

    // Запас сетки 24×16 — 48: контрольная на -49 уже недопустима.
    expectFailure(
      mapCsgComponents([single(bulgeLoop(-49))], mapOptions()),
      'degenerate',
    );

    // Конец C вне сетки (x = 25 > 24) — отказ, а не обрезание.
    const outside: CurveLoop = {
      segments: [
        cubicSegment(P(2, 8), P(8, 2), P(19, 2), P(25, 8)),
        line(P(25, 8), P(2, 8)),
      ],
    };
    expectFailure(
      mapCsgComponents([single(outside)], mapOptions()),
      'degenerate',
    );
  });
});

describe('CSG mapping C: точное слияние соседних C', () => {
  it('две половины одного кубика + L → один C; площадь и strict сохраняются', () => {
    const base = cubicSegment(P(2, 8), P(3, 4), P(9, 4), P(12, 8));
    const [left, right] = splitCubicPair(base, 0.35);
    const loop = closeWithLine([left, right]);
    expect(loop.segments).toHaveLength(3);
    expect(loop.segments.filter((s) => s.kind === 'C')).toHaveLength(2);

    const merged = mergeCubicLoop(loop.segments, mapOptions().grid);
    expect(merged.map((s) => s.kind)).toEqual(['C', 'L']);
    const mergedCubic = merged[0];
    if (mergedCubic.kind !== 'C') throw new Error('ожидался C');
    expect(mergedCubic.p0).toEqual(base.p0);
    expect(mergedCubic.p3).toEqual(base.p3);
    expect(mergedCubic.c1.x).toBeCloseTo(base.c1.x, 9);
    expect(mergedCubic.c1.y).toBeCloseTo(base.c1.y, 9);
    expect(mergedCubic.c2.x).toBeCloseTo(base.c2.x, 9);
    expect(mergedCubic.c2.y).toBeCloseTo(base.c2.y, 9);
    expect(curveLoopArea(merged)).toBeCloseTo(curveLoopArea(loop.segments), 9);

    const before = curveComponentsArea([single(loop)]);
    const primitives = mapOrThrow([single(loop)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours[0].segments.map((s) => s.type)).toEqual(['C', 'L']);
    const cubic = cubicPathSegment(shape.contours[0].segments[0]);
    expect(cubic.c1x).toBeCloseTo(base.c1.x, 9);
    expect(cubic.c2y).toBeCloseTo(base.c2.y, 9);
    expect(mappedArea(shape)).toBeCloseTo(before, 8);
    expectStrictScene(primitives);
  });

  it('циклическая пара last→first сливается, когда разрез — минимальная вершина', () => {
    // S=(3.75, 8) левее p0=(8,8) и p3=(10,8): после канонического поворота
    // половины оказываются на циклическом стыке, а не рядом в линейном порядке.
    const base = cubicSegment(P(8, 8), P(2, 4), P(2, 12), P(10, 8));
    const [left, right] = splitCubicPair(base, 0.5);
    const loop: CurveLoop = {
      segments: [right, line(right.p3, left.p0), left],
    };
    expect(loop.segments.filter((s) => s.kind === 'C')).toHaveLength(2);
    expect(mergeCubicLoop(loop.segments, mapOptions().grid)).toHaveLength(2);

    const primitives = mapOrThrow([single(loop)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours[0].start).toEqual(base.p0);
    expect(shape.contours[0].segments.map((s) => s.type)).toEqual(['C', 'L']);
    const cubic = cubicPathSegment(shape.contours[0].segments[0]);
    expect(cubic.c1x).toBeCloseTo(base.c1.x, 9);
    expect(cubic.c2y).toBeCloseTo(base.c2.y, 9);
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(loop)]),
      8,
    );
    expectStrictScene(primitives);
  });

  it('разные кубики с общей касательной не сливаются (2 C)', () => {
    // Горизонтальная касательная в (8,6) общая, но t=0.5 даёт другие R0/R1:
    // обратная проверка split отвергает «похожий» кубик.
    const loop = archCubicPairLoop();
    const primitives = mapOrThrow([single(loop)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours[0].segments.map((s) => s.type)).toEqual([
      'C',
      'C',
      'L',
    ]);
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(loop)]),
      8,
    );
    expectStrictScene(primitives);
  });

  it('non-mergeable: t вне (0,1) и несстыкованные C остаются двумя C', () => {
    const grid = mapOptions().grid;
    // x-уравнение корней не имеет, y-уравнение даёт t=4/3 и t=2 — оба вне (0,1).
    const first = cubicSegment(P(2, 7), P(3, 12), P(7, 4), P(8, 7));
    const second = cubicSegment(P(8, 7), P(9, 10), P(12, 9), P(13, 6));
    expect(mergeCubicLoop([first, second], grid).map((s) => s.kind)).toEqual([
      'C',
      'C',
    ]);

    // Стык дальше CURVE_EPS.point (0.5 клетки): пара даже не рассматривается.
    const shifted = cubicSegment(P(8.5, 7), P(10, 4), P(13, 4), P(15, 7));
    expect(mergeCubicLoop([first, shifted], grid).map((s) => s.kind)).toEqual([
      'C',
      'C',
    ]);
  });

  it('лимит C: 256 → ok, 257 → limit; 258 половин 129 кубиков сливаются в 129', () => {
    const grid = mapOptions().grid;
    const atLimit = mapOrThrow([single(cubicCircleLoop(256, 12, 8, 4))]);
    expect(shapeOf(atLimit[0], 'path').contours[0].segments).toHaveLength(256);
    expectStrictScene(atLimit);
    expectFailure(
      mapCsgComponents([single(cubicCircleLoop(257, 12, 8, 4))], mapOptions()),
      'limit',
    );

    const halves: CurveSegment[] = [];
    for (const segment of cubicCircleLoop(129, 12, 8, 4).segments) {
      if (segment.kind !== 'C') throw new Error('ожидался C');
      const [left, right] = splitCubicPair(segment, 0.37);
      halves.push(left, right);
    }
    expect(halves).toHaveLength(258);
    expect(mergeCubicLoop(halves, grid)).toHaveLength(129);
    const loop: CurveLoop = { segments: halves };
    const primitives = mapOrThrow([single(loop)]);
    const shape = shapeOf(primitives[0], 'path');
    expect(shape.contours[0].segments).toHaveLength(129);
    expect(shape.contours[0].segments.every((s) => s.type === 'C')).toBe(true);
    expect(mappedArea(shape)).toBeCloseTo(
      curveComponentsArea([single(loop)]),
      7,
    );
    expectStrictScene(primitives);
  });

  it('бюджет maxPoints: контрольные C не считаются', () => {
    const loop = cubicCircleLoop(6, 12, 8, 3);
    const atBudget = mapOrThrow([single(loop)], { maxPoints: 6 });
    const shape = shapeOf(atBudget[0], 'path');
    expect(shape.contours[0].segments).toHaveLength(6);
    expect(countPrimitivePoints(shape)).toBe(6);
    expectStrictScene(atBudget);
    expectFailure(
      mapCsgComponents([single(loop)], mapOptions({ maxPoints: 5 })),
      'limit',
    );
  });
});
