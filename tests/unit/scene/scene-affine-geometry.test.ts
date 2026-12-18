import { describe, expect, it } from 'vitest';

import {
  composeSceneMatrix,
  decomposeSceneMatrix,
  primitiveWorldBounds,
  primitiveWorldContainsPoint,
  roundSceneMatrix,
  toWorldContours,
  type SceneMatrix,
} from '@/lib/scene';

import {
  expectAllKindsUnderMatrix,
  expectClosedArcWorld,
  expectConnected,
  expectIdentityWorldApi,
  expectMatrixEditAndSelection,
  expectPathArcTransforms,
  expectPointClose,
  expectStrictArcTransforms,
  expectWorldBoundsAndHit,
  mapped,
} from '@tests/support/scene-affine-checks';
import {
  IDENTITY,
  MATRIX_CASES,
  pathPrimitive,
  REFLECT_X,
  ROTATE_30,
  ROTATE_90,
  ROTATE_180,
  SCALE_NONUNIFORM,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';

/**
 * Мировая геометрия аффинной сцены (этап 2): декомпозиция `R·S·K` ↔ сборка,
 * образы контуров и строгих дуг под поворотом/масштабом/skew/отражением,
 * мировые bounds/hit и matrix-aware операции редактора (`translate`, `clamp`,
 * `duplicate`, `selection`, `marquee`). Сценарии проверок — в
 * `tests/support/scene-affine-checks.ts`; identity-путь обязан совпадать с v7.
 * Строгие мировые границы холста — в `scene-affine-world-bounds.test.ts`.
 */

describe('decomposeSceneMatrix / composeSceneMatrix', () => {
  it('раскладывает M = T·R·S·K: угол, знаковый scaleY, skewX и канон углов', () => {
    const r90 = decomposeSceneMatrix(ROTATE_90);
    expect([
      r90.x,
      r90.y,
      r90.angle,
      r90.scaleX,
      r90.scaleY,
      r90.skewX,
    ]).toEqual([15, 1, 90, 1, 1, 0]);
    const reflect = decomposeSceneMatrix([-1, 0, 0, 1, 0, 0]);
    expect([
      reflect.angle,
      reflect.scaleX,
      reflect.scaleY,
      reflect.skewX,
    ]).toEqual([180, 1, -1, 0]);
    const skew = decomposeSceneMatrix(SKEW_X);
    expect([skew.angle, skew.scaleX, skew.scaleY]).toEqual([0, 1, 1]);
    expect(skew.skewX).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI, 6);
    const scaled = decomposeSceneMatrix([2, 0, 0, 3, 1, 2]);
    expect([
      scaled.x,
      scaled.y,
      scaled.angle,
      scaled.scaleX,
      scaled.scaleY,
      scaled.skewX,
    ]).toEqual([1, 2, 0, 2, 3, 0]);
    // Канон (−180, 180]: 270° → −90°; R(90°)·diag(3, 2).
    expect(decomposeSceneMatrix([0, -1, 1, 0, 0, 0]).angle).toBe(-90);
    const rotScale = decomposeSceneMatrix([0, 3, -2, 0, 0, 0]);
    expect([
      rotScale.angle,
      rotScale.scaleX,
      rotScale.scaleY,
      rotScale.skewX,
    ]).toEqual([90, 3, 2, 0]);
  });

  it('composeSceneMatrix — обратная сборка T·R·S·K с округлением 1e-6', () => {
    expect(
      composeSceneMatrix({
        x: 0,
        y: 0,
        angle: 0,
        scaleX: 2,
        scaleY: 3,
        skewX: 45,
      }),
    ).toEqual([2, 0, 2, 3, 0, 0]);
    expect(composeSceneMatrix(decomposeSceneMatrix(IDENTITY))).toEqual(
      IDENTITY,
    );
    const matrices: SceneMatrix[] = [
      ROTATE_30,
      ROTATE_90,
      ROTATE_180,
      REFLECT_X,
      SKEW_X,
      SCALE_NONUNIFORM,
      [1.5, 0.25, -0.5, 1.25, 3, 4],
    ];
    for (const matrix of matrices) {
      expect(
        composeSceneMatrix(decomposeSceneMatrix(matrix)),
        `round-trip ${matrix}`,
      ).toEqual(roundSceneMatrix(matrix));
    }
  });
});

describe('мировые контуры и строгие дуги', () => {
  it.each(MATRIX_CASES)(
    'все виды под матрицей (%s): контуры — образ локальной геометрии',
    (_name, matrix) => {
      expectAllKindsUnderMatrix(matrix);
    },
  );

  it('strict arcs: largeArc, sweep, отражение (start — образ конца)', () => {
    expectStrictArcTransforms();
  });

  it('замкнутая дуга: хорда — образ локальной хорды; заливка и hit в мире', () => {
    expectClosedArcWorld();
  });

  it('path A: локальный rotation, sweep=false и смешанные дуги; цепочка цела', () => {
    expectPathArcTransforms();
  });

  it('замкнутый path: замыкание в start и дажеодд-заливка в мире', () => {
    const triangle = pathPrimitive({
      contours: [
        {
          closed: true,
          start: { x: 4, y: 6 },
          segments: [
            { type: 'L', x: 10, y: 6 },
            { type: 'L', x: 10, y: 12 },
            { type: 'L', x: 4, y: 12 },
          ],
        },
      ],
      matrix: REFLECT_X,
    });
    const contours = toWorldContours(triangle);
    expect(contours[0].closed).toBe(true);
    expect(contours[0].segments).toHaveLength(4);
    expectConnected(contours[0]);
    expect(primitiveWorldBounds(triangle)).toEqual({ x: 2, y: 6, w: 6, h: 6 });
    expect(primitiveWorldContainsPoint(triangle, mapped(REFLECT_X, 8, 9))).toBe(
      true,
    );
    expect(
      primitiveWorldContainsPoint(triangle, mapped(REFLECT_X, 11, 7)),
    ).toBe(false);
    expect(
      primitiveWorldContainsPoint(triangle, mapped(REFLECT_X, 10.2, 9)),
    ).toBe(true);
  });
});

describe('bounds, hit и matrix-aware операции', () => {
  it('bounds/hit: rect, ellipse, polygon+holes, polyline, path, arc, label', () => {
    expectWorldBoundsAndHit();
  });

  it('translate/clamp/duplicate/selection/marquee/группы/primitiveAtPoint', () => {
    expectMatrixEditAndSelection();
  });

  it('identity: world API совпадает с прежними локальными значениями', () => {
    expectIdentityWorldApi();
    expectPointClose({ x: 1, y: 2 }, { x: 1, y: 2 });
  });
});
