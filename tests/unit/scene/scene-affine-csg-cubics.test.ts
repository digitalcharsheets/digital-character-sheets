import { describe, expect, it } from 'vitest';

import { segmentEnd, segmentStart, toWorldContours } from '@/lib/scene';

import {
  expectedArea,
  expectStrictArcSegments,
  expectWorldMembership,
  expectWorldResult,
  operandCircle,
  operandClosedArc,
  operandCubicBlob,
  operandRect,
  operandRotatedArcPath,
  resultArea,
  runBooleanOrThrow,
} from '@tests/support/affine-csg';
import {
  MATRIX_CASES,
  REFLECT_X,
  SCALE_NONUNIFORM,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';

/**
 * Мировой CSG для кубиков, касаний, частей и отражённых замкнутых дуг:
 * кубика−прямоугольник/эллипс, касание круг+прямоугольник, круг−полоса
 * через центр (две части), path A под skew/неравномерным масштабом.
 * Ожидания площадей — аналитические (×|det M|) и локальный оракул.
 */

function detOf(matrix: readonly number[]): number {
  return Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
}

describe('кубики, касания и части под матрицей', () => {
  it.each(MATRIX_CASES)(
    'кубика−прямоугольник (%s): path C + L-дырка, area = 48.2·|det|',
    (_name, matrix) => {
      const blob = operandCubicBlob('sp_A000000001', matrix);
      const hole = operandRect('sp_A000000002', matrix, {
        x: 4.5,
        y: 4.5,
        w: 1,
        h: 1,
      });
      const result = runBooleanOrThrow('subtract', [blob, hole]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(48.2 * det, 4);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [blob, hole], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minCurves: 1,
        minLines: 4,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [blob, hole], matrix, [
        { x: 5, y: 5 },
        { x: 5, y: 3 },
        { x: 7, y: 5 },
        { x: 1, y: 5 },
        { x: 5, y: 9 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'кубика−эллипс (%s): path C + A-дырка, area = (49.2 − 2.25π)·|det|',
    (_name, matrix) => {
      const blob = operandCubicBlob('sp_A000000001', matrix);
      const hole = operandCircle('sp_A000000002', matrix, {
        cx: 5,
        cy: 5,
        r: 1.5,
      });
      const result = runBooleanOrThrow('subtract', [blob, hole]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo((49.2 - 2.25 * Math.PI) * det, 4);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [blob, hole], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minCurves: 1,
        minArcs: 2,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [blob, hole], matrix, [
        { x: 5, y: 5 },
        { x: 6.8, y: 5 },
        { x: 5, y: 2 },
        { x: 5, y: 3.8 },
        { x: 5, y: 9 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'касание круг+прямоугольник (%s): один path, area = (4π+6)·|det|',
    (_name, matrix) => {
      const circle = operandCircle('sp_A000000001', matrix, { r: 2 });
      const tangent = operandRect('sp_A000000002', matrix, {
        x: 10,
        y: 6,
        w: 1.5,
        h: 4,
      });
      const result = runBooleanOrThrow('merge', [circle, tangent]);
      // Касание в одной точке — evenodd-область с pinch: сборка петель даёт
      // две касающиеся части (круг и прямоугольник), обе strict; ни одна не
      // разваливается в ломаную. Суммарная площадь = 4π + 6.
      expect(result).toHaveLength(2);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo((4 * Math.PI + 6) * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('merge', [circle, tangent], matrix),
        5,
      );
      const partAreas = result
        .map((part) => resultArea([part]))
        .sort((left, right) => left - right);
      expect(partAreas[0]).toBeCloseTo(6 * det, 5);
      expect(partAreas[1]).toBeCloseTo(4 * Math.PI * det, 5);
      const counters = expectStrictArcSegments(result, {
        maxPolygons: 1,
        maxPolygonPoints: 8,
      });
      expect(
        counters.arcs + counters.ellipses + counters.arcPrimitives,
      ).toBeGreaterThanOrEqual(1);
      expectWorldMembership('merge', [circle, tangent], matrix, [
        { x: 8, y: 8 },
        { x: 9, y: 7.5 },
        { x: 10.75, y: 8 },
        { x: 10.2, y: 10.5 },
        { x: 8, y: 11 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'части: круг − полоса через центр (%s): 2 части, area = (9π−5.95)·|det|',
    (_name, matrix) => {
      const circle = operandCircle('sp_A000000001', matrix, { r: 3 });
      const strip = operandRect('sp_A000000002', matrix, {
        x: 7.5,
        y: 5,
        w: 1,
        h: 6,
      });
      const result = runBooleanOrThrow('subtract', [circle, strip]);
      expect(result).toHaveLength(2);
      expectWorldResult(result);
      const det = detOf(matrix);
      // Площадь полосы |x| ≤ 0.5 внутри круга r=3: 4·∫₀^0.5 √(9−x²) dx.
      const stripArea =
        4 * (0.25 * Math.sqrt(9 - 0.25) + 4.5 * Math.asin(0.5 / 3));
      const expected = (9 * Math.PI - stripArea) * det;
      expect(resultArea(result)).toBeCloseTo(expected, 4);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [circle, strip], matrix),
        5,
      );
      for (const part of result) {
        expect(['arc', 'path']).toContain(part.kind);
        if (part.kind === 'path') {
          expect(expectStrictArcSegments([part]).polygons).toBe(0);
        }
      }
      expectWorldMembership('subtract', [circle, strip], matrix, [
        { x: 6, y: 8 },
        { x: 9.5, y: 9.5 },
        { x: 8, y: 8 },
        { x: 8, y: 10.5 },
        { x: 8, y: 11.5 },
      ]);
    },
  );
});

describe('мировой CSG: прочие формы', () => {
  it('отражённая замкнутая дуга как операнд: контур связный, CSG верен', () => {
    const base = operandClosedArc('sp_A000000001', REFLECT_X, {
      rx: 3.5,
      ry: 2,
    });
    const cut = operandClosedArc('sp_A000000002', REFLECT_X, {
      rx: 1.75,
      ry: 1,
    });
    // Мировой контур замкнутой дуги под отражением — связный кольцевой
    // обход: конец каждого сегмента совпадает с началом следующего.
    const contour = toWorldContours(base)[0];
    for (let index = 0; index < contour.segments.length; index += 1) {
      const next = contour.segments[(index + 1) % contour.segments.length];
      const end = segmentEnd(contour.segments[index]);
      const start = segmentStart(next);
      expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(1e-6);
    }
    const result = runBooleanOrThrow('subtract', [base, cut]);
    expectWorldResult(result);
    expect(resultArea(result)).toBeCloseTo(2.625 * Math.PI, 4);
    expect(resultArea(result)).toBeCloseTo(
      expectedArea('subtract', [base, cut], REFLECT_X),
      5,
    );
    expectStrictArcSegments(result, {
      kind: 'path',
      minArcs: 2,
      minLines: 2,
      maxPolygons: 0,
    });
    expectWorldMembership('subtract', [base, cut], REFLECT_X, [
      { x: 5.5, y: 8.5 },
      { x: 8, y: 8.5 },
      { x: 8, y: 9.5 },
      { x: 8, y: 11 },
    ]);
  });

  it('skew и неравномерный масштаб: повёрнутый path A + круговая дырка — strict A', () => {
    for (const matrix of [SKEW_X, SCALE_NONUNIFORM]) {
      const ellipse = operandRotatedArcPath('sp_A000000001', matrix);
      const inner = operandCircle('sp_A000000002', matrix, {
        cx: 8,
        cy: 8,
        r: 0.5,
      });
      const result = runBooleanOrThrow('subtract', [ellipse, inner]);
      expectWorldResult(result);
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 4,
        maxLines: 0,
        maxCurves: 0,
        maxPolygons: 0,
      });
      expect(resultArea(result)).toBeCloseTo(4.25 * Math.PI * detOf(matrix), 5);
    }
  });
});
