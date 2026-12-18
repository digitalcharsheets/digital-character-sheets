import { describe, expect, it } from 'vitest';

import { primitiveWorldContainsPoint } from '@/lib/scene';

import {
  expectedArea,
  expectStrictArcSegments,
  expectWorldMembership,
  expectWorldResult,
  operandCircle,
  operandClosedArc,
  operandEllipse,
  operandRect,
  operandRotatedArcPath,
  resultArea,
  runBooleanOrThrow,
} from '@tests/support/affine-csg';
import { mapped } from '@tests/support/scene-affine-checks';
import { MATRIX_CASES } from '@tests/support/scene-affine-fixtures';

/**
 * Мировые кривые CSG: кольца круг−круг и эллипс−эллипс, замкнутые дуги
 * (arc и path A с rotation) под всеми матрицами. Ожидаемые площади —
 * аналитические (×|det M|) и через эквивариантность с локальным оракулом;
 * членство точек — по мировому образу. Кубики, касания и части — в
 * `scene-affine-csg-cubics.test.ts`.
 */

function detOf(matrix: readonly number[]): number {
  return Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
}

describe('круг−круг и эллипс−эллипс под матрицей', () => {
  it.each(MATRIX_CASES)(
    'концентрическое кольцо круг−круг (%s): path A, area = 6.75π·|det|',
    (_name, matrix) => {
      const base = operandCircle('sp_A000000001', matrix, { r: 3 });
      const cut = operandCircle('sp_A000000002', matrix, { r: 1.5 });
      const result = runBooleanOrThrow('subtract', [base, cut]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(6.75 * Math.PI * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [base, cut], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 4,
        maxLines: 0,
        maxPolygons: 0,
      });
      // Дырка действительно внутри: кольцо, а не два диска.
      const shape = result[0];
      expect(primitiveWorldContainsPoint(shape, mapped(matrix, 8, 8))).toBe(
        false,
      );
      expectWorldMembership('subtract', [base, cut], matrix, [
        { x: 8, y: 8 },
        { x: 6, y: 8 },
        { x: 10, y: 8 },
        { x: 8, y: 9.2 },
        { x: 8, y: 11.2 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'круг−круг со смещением (%s): серп, area = (4π − линза)·|det|',
    (_name, matrix) => {
      const base = operandCircle('sp_A000000001', matrix, { cx: 7, r: 2 });
      const cut = operandCircle('sp_A000000002', matrix, { cx: 10, r: 2 });
      const result = runBooleanOrThrow('subtract', [base, cut]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      // Независимая формула линзы двух кругов r=2 на расстоянии d=3.
      const r = 2;
      const d = 3;
      const lens =
        2 * r * r * Math.acos(d / (2 * r)) -
        (d / 2) * Math.sqrt(4 * r * r - d * d);
      const expected = (4 * Math.PI - lens) * detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(expected, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [base, cut], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 2,
        maxLines: 0,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [base, cut], matrix, [
        { x: 5.8, y: 7 },
        { x: 7, y: 7 },
        { x: 8.9, y: 7 },
        { x: 10, y: 7 },
        { x: 9.5, y: 9 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'концентрический эллипс−эллипс (%s): path A, area = 5.25π·|det|',
    (_name, matrix) => {
      const base = operandEllipse('sp_A000000001', matrix, {
        rx: 3.5,
        ry: 2,
      });
      const cut = operandEllipse('sp_A000000002', matrix, {
        rx: 1.75,
        ry: 1,
      });
      const result = runBooleanOrThrow('subtract', [base, cut]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(5.25 * Math.PI * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [base, cut], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 4,
        maxLines: 0,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [base, cut], matrix, [
        { x: 8, y: 8 },
        { x: 10.5, y: 8 },
        { x: 5, y: 8 },
        { x: 8, y: 10.3 },
      ]);
    },
  );
});

describe('замкнутые дуги и path A под матрицей', () => {
  it.each(MATRIX_CASES)(
    'полукольцо из замкнутых дуг (%s): path A+L, area = 2.625π·|det|',
    (_name, matrix) => {
      const base = operandClosedArc('sp_A000000001', matrix, {
        rx: 3.5,
        ry: 2,
      });
      const cut = operandClosedArc('sp_A000000002', matrix, {
        rx: 1.75,
        ry: 1,
      });
      const result = runBooleanOrThrow('subtract', [base, cut]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(2.625 * Math.PI * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [base, cut], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 2,
        minLines: 2,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [base, cut], matrix, [
        { x: 5.5, y: 8.5 },
        { x: 8, y: 8.5 },
        { x: 8, y: 9.5 },
        { x: 8, y: 11 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'path A с rotation − прямоугольник пополам (%s): path A+L, area = 2.25π·|det|',
    (_name, matrix) => {
      const ellipse = operandRotatedArcPath('sp_A000000001', matrix);
      const half = operandRect('sp_A000000002', matrix, {
        x: 8,
        y: 5,
        w: 3.5,
        h: 6,
      });
      const result = runBooleanOrThrow('subtract', [ellipse, half]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo(2.25 * Math.PI * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [ellipse, half], matrix),
        5,
      );
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 1,
        minLines: 1,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [ellipse, half], matrix, [
        { x: 6, y: 8 },
        { x: 6.5, y: 8 },
        { x: 6, y: 7 },
        { x: 7.8, y: 8 },
        { x: 8.2, y: 8 },
        { x: 10, y: 8 },
      ]);
    },
  );

  it.each(MATRIX_CASES)(
    'path A с rotation − внутренний прямоугольник (%s): path A + L-дырка',
    (_name, matrix) => {
      const ellipse = operandRotatedArcPath('sp_A000000001', matrix);
      const hole = operandRect('sp_A000000002', matrix, {
        x: 7.5,
        y: 7.5,
        w: 1,
        h: 1,
      });
      const result = runBooleanOrThrow('subtract', [ellipse, hole]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = detOf(matrix);
      expect(resultArea(result)).toBeCloseTo((4.5 * Math.PI - 1) * det, 5);
      expectStrictArcSegments(result, {
        kind: 'path',
        minArcs: 2,
        minLines: 4,
        maxPolygons: 0,
      });
      expectWorldMembership('subtract', [ellipse, hole], matrix, [
        { x: 8, y: 8 },
        { x: 10, y: 8 },
        { x: 11, y: 8 },
      ]);
    },
  );
});
