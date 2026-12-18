import { describe, expect, it } from 'vitest';

import {
  primitiveWorldContainsPoint,
  toWorldContours,
  type ScenePrimitive,
} from '@/lib/scene';

import {
  expectedArea,
  expectStrictArcSegments,
  expectWorldResult,
  matrixDet,
  operandCircle,
  operandClosedArc,
  operandEllipse,
  operandRect,
  resultArea,
  runBooleanOrThrow,
} from '@tests/support/affine-csg';
import { mapped } from '@tests/support/scene-affine-checks';
import {
  MATRIX_CASES,
  REFLECT_X,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';

/**
 * CSG в мировых координатах: операнды с матрицей, результат — identity в
 * мире, strict arcs (`path A` с rotation/largeArc/sweep), дырки/части/касания,
 * ошибки без мутации сцены и замер 2–10 операндов.
 */
describe('базовый мировой CSG', () => {
  it('замкнутая дуга под отражением — связный контур [L, A]', () => {
    const arc = operandClosedArc('sp_A000000001', REFLECT_X);
    const contours = toWorldContours(arc);
    expect(contours).toHaveLength(1);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual([
      'L',
      'A',
    ]);
    expect(contours[0].segments[1].kind).toBe('A');
  });

  it.each(MATRIX_CASES)(
    'круг − внутренний прямоугольник (%s): path с A и дыркой, area = 9π − 16',
    (_name, matrix) => {
      const circle = operandCircle('sp_A000000001', matrix);
      const hole = operandRect('sp_A000000002', matrix, {
        x: 7,
        y: 7,
        w: 2,
        h: 2,
      });
      const result = runBooleanOrThrow('subtract', [circle, hole]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const paths = result.filter(
        (primitive): primitive is Extract<ScenePrimitive, { kind: 'path' }> =>
          primitive.kind === 'path',
      );
      expect(paths).toHaveLength(1);
      expect(paths[0].contours).toHaveLength(2);
      expectStrictArcSegments(result, { minArcs: 2, maxPolygons: 0 });
      const det = Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
      expect(resultArea(result)).toBeCloseTo((9 * Math.PI - 4) * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('subtract', [circle, hole], matrix),
        5,
      );
    },
  );

  it.each(MATRIX_CASES)(
    'круг + внутренний прямоугольник (%s): остаётся круг, area = 9π',
    (_name, matrix) => {
      const circle = operandCircle('sp_A000000001', matrix);
      const inner = operandRect('sp_A000000002', matrix, {
        x: 7,
        y: 7,
        w: 2,
        h: 2,
      });
      const result = runBooleanOrThrow('merge', [circle, inner]);
      expect(result).toHaveLength(1);
      expectWorldResult(result);
      const det = Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]);
      expect(resultArea(result)).toBeCloseTo(9 * Math.PI * det, 5);
      expect(resultArea(result)).toBeCloseTo(
        expectedArea('merge', [circle, inner], matrix),
        5,
      );
      // Не 32-угольник: результат — дуга/эллипс/path из A, а не длинная ломаная.
      const counters = expectStrictArcSegments(result);
      // Не 32-угольник: строгая кривая (ellipse/arc/path A), а не ломаная.
      expect(counters.polygons).toBe(0);
      expect(counters.lines).toBe(0);
      expect(counters.curves).toBe(0);
      expect(
        counters.arcs + counters.ellipses + counters.arcPrimitives,
      ).toBeGreaterThanOrEqual(1);
      if (counters.arcs > 0) {
        expect(result[0].kind).toBe('path');
      } else if (counters.ellipses > 0) {
        expect(result[0].kind).toBe('ellipse');
      }
    },
  );

  it('повёрнутый круг − прямоугольник пополам (ROTATE_30): arc, area = 9π/2', () => {
    const circle = operandCircle('sp_A000000001', ROTATE_30);
    const half = operandRect('sp_A000000002', ROTATE_30, {
      x: 8,
      y: 5,
      w: 3.5,
      h: 6,
    });
    const result = runBooleanOrThrow('subtract', [circle, half]);
    expect(result).toHaveLength(1);
    expectWorldResult(result);
    // Круг в мире остаётся осевым, полный эллипс в сетке → строгая `arc`:
    // центр off-grid допустим, углы — по фактическому обходу. Прямоугольник
    // режет по локальному x=8, остаётся левая половина (локальные углы
    // 90°…270°), поворот +30° даёт мировые 120°…300°.
    const shape = result[0];
    expect(shape.kind).toBe('arc');
    if (shape.kind !== 'arc') return;
    expect(shape.closed).toBe(true);
    // Матрица поворота округлена до 1e-6 (det = 0.9999993), поэтому радиус
    // мирового образа отличается от 3 в пределах этого округления.
    expect(shape.rx).toBeCloseTo(3, 4);
    expect(shape.ry).toBeCloseTo(3, 4);
    expect(shape.start).toBeCloseTo(120, 4);
    expect(shape.end).toBeCloseTo(300, 4);
    expect(resultArea(result)).toBeCloseTo(
      4.5 * Math.PI * Math.abs(matrixDet(ROTATE_30)),
      5,
    );
    expect(resultArea(result)).toBeCloseTo(
      expectedArea('subtract', [circle, half], ROTATE_30),
      5,
    );
    // Мировые точки: внутренняя точка оставшейся (левой) половины и точка
    // вырезанной половины.
    expect(primitiveWorldContainsPoint(shape, mapped(ROTATE_30, 6.5, 8))).toBe(
      true,
    );
    expect(primitiveWorldContainsPoint(shape, mapped(ROTATE_30, 9.5, 8))).toBe(
      false,
    );
  });

  it('эллипс − внутренний прямоугольник (ROTATE_30): path A + L', () => {
    const ellipse = operandEllipse('sp_A000000001', ROTATE_30);
    const inner = operandRect('sp_A000000002', ROTATE_30, {
      x: 7,
      y: 7,
      w: 2,
      h: 2,
    });
    const result = runBooleanOrThrow('subtract', [ellipse, inner]);
    expect(result).toHaveLength(1);
    expectWorldResult(result);
    const det = Math.abs(matrixDet(ROTATE_30));
    expect(resultArea(result)).toBeCloseTo((8 * Math.PI - 4) * det, 5);
    expect(resultArea(result)).toBeCloseTo(
      expectedArea('subtract', [ellipse, inner], ROTATE_30),
      5,
    );
    expectStrictArcSegments(result, {
      kind: 'path',
      minArcs: 2,
      maxPolygons: 0,
    });
  });

  it('identity: явная identity-матрица даёт тот же результат, что v7 без матрицы', () => {
    const plainCircle = operandCircle('sp_A000000001', [1, 0, 0, 1, 0, 0]);
    const plainRect = operandRect('sp_A000000002', [1, 0, 0, 1, 0, 0]);
    const { matrix: _m1, ...circle } = plainCircle;
    const { matrix: _m2, ...rect } = plainRect;
    const byMatrix = runBooleanOrThrow('subtract', [plainCircle, plainRect]);
    const byLocal = runBooleanOrThrow('subtract', [circle, rect]);
    const strip = (primitives: ScenePrimitive[]) =>
      primitives.map(({ id: _id, ...rest }) => rest);
    expect(strip(byMatrix)).toEqual(strip(byLocal));
  });
});
