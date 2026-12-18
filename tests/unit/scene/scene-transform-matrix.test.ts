import { describe, expect, it } from 'vitest';

import {
  applyMatrix,
  invertMatrix,
  isIdentityMatrix,
  linearSvd,
  matrixDet,
  matrixSingularValues,
  matrixSvd,
  multiplyMatrices,
  roundSceneMatrix,
  SCENE_MATRIX_LIMITS,
  type SceneMatrix,
} from '@/lib/scene';

/**
 * Математика аффинной матрицы v8 (`transform.ts`): округление до 1e-6 и
 * `-0`, identity после округления, определитель, сингулярные числа 2×2,
 * образ точки, композиция `left ∘ right`, инверсия и SVD/углы/отражение.
 * Декомпозиция `R·S·K` ↔ сборка — в `scene-affine-geometry.test.ts`; мировые
 * границы и разбор матрицы из JSON — в `scene-v8-validation.test.ts`.
 */

const IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];
const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 0, 0];
// Пример из контракта: поворот rect 6×3 вокруг центра (7, 5.5) на 90°.
const ROTATE_90_ABOUT_CENTER: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];
const REFLECT_X: SceneMatrix = [-1, 0, 0, 1, 0, 0];
const SKEW_1: SceneMatrix = [1, 0, 1, 1, 0, 0];

function rotation(degrees: number): SceneMatrix {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [cos, sin, -sin, cos, 0, 0];
}

describe('SCENE_MATRIX_LIMITS', () => {
  it('фиксирует пределы матрицы и допуск мира', () => {
    expect(SCENE_MATRIX_LIMITS).toEqual({
      minDet: 1e-6,
      minScale: 0.01,
      maxScale: 100,
      maxTranslate: 10000,
      rounding: 1e-6,
      worldTolerance: 1e-4,
    });
  });
});

describe('roundSceneMatrix / isIdentityMatrix', () => {
  it('округляет компоненты до 1e-6 и превращает -0 в 0', () => {
    const rounded = roundSceneMatrix([
      1.2345678, -1.2345678, 0.0000004, -0.0000004, 2.0000006, 2.0000004,
    ]);
    expect(rounded).toEqual([1.234568, -1.234568, 0, 0, 2.000001, 2]);
    expect(Object.is(rounded[2], 0)).toBe(true);
    expect(Object.is(rounded[3], 0)).toBe(true);
  });

  it('поворот на 90° через cos/sin даёт точные 0/1, а не 6e-17', () => {
    expect(roundSceneMatrix(rotation(90))).toEqual(ROTATE_90);
    expect(roundSceneMatrix(rotation(180))).toEqual([-1, 0, 0, -1, 0, 0]);
    expect(roundSceneMatrix(rotation(270))).toEqual([0, -1, 1, 0, 0, 0]);
  });

  it('не маскирует NaN/Infinity: их отсекает валидация, а не округление', () => {
    const rounded = roundSceneMatrix([NaN, Infinity, -Infinity, 1, 0, 0]);
    expect(Number.isNaN(rounded[0])).toBe(true);
    expect(rounded[1]).toBe(Infinity);
    expect(rounded[2]).toBe(-Infinity);
  });

  it('идемпотентно округляет уже округлённую матрицу', () => {
    const once = roundSceneMatrix([
      1.0000004, -0.0000004, 0.1234567, 9.9999996, -3.0000005, 7.5,
    ]);
    expect(roundSceneMatrix(once)).toEqual(once);
  });

  it('identity определяется после округления: 6e-17 и -0 — всё ещё identity', () => {
    expect(isIdentityMatrix(IDENTITY)).toBe(true);
    expect(isIdentityMatrix([1.0000004, 0, 0, 0.9999996, 6e-17, -0])).toBe(
      true,
    );
    expect(isIdentityMatrix([1.000002, 0, 0, 1, 0, 0])).toBe(false);
    expect(isIdentityMatrix(ROTATE_90)).toBe(false);
    expect(isIdentityMatrix([NaN, 0, 0, 1, 0, 0])).toBe(false);
  });
});

describe('matrixDet', () => {
  it('считает det = a·d − b·c, включая отражение и вырождение', () => {
    expect(matrixDet(IDENTITY)).toBe(1);
    expect(matrixDet(ROTATE_90)).toBe(1);
    expect(matrixDet(ROTATE_90_ABOUT_CENTER)).toBe(1);
    expect(matrixDet(REFLECT_X)).toBe(-1);
    expect(matrixDet([2, 0, 0, 3, 0, 0])).toBe(6);
    expect(matrixDet(SKEW_1)).toBe(1);
    expect(matrixDet([1, 2, 2, 4, 0, 0])).toBe(0);
  });
});

describe('matrixSingularValues', () => {
  it('identity и жёсткие повороты дают [1, 1]', () => {
    expect(matrixSingularValues(IDENTITY)).toEqual([1, 1]);
    for (const degrees of [30, -45, 90, 180]) {
      const [sigma1, sigma2] = matrixSingularValues(rotation(degrees));
      expect(sigma1).toBeCloseTo(1, 12);
      expect(sigma2).toBeCloseTo(1, 12);
    }
  });

  it('масштаб: σ1 ≥ σ2 — полуоси образа, порядок не зависит от осей', () => {
    expect(matrixSingularValues([2, 0, 0, 3, 0, 0])).toEqual([3, 2]);
    expect(matrixSingularValues([3, 0, 0, 2, 0, 0])).toEqual([3, 2]);
    // Повёрнутый неравномерный масштаб: R(30°)·diag(4, 2).
    const [sigma1, sigma2] = matrixSingularValues(
      multiplyMatrices(rotation(30), [4, 0, 0, 2, 0, 0]),
    );
    expect(sigma1).toBeCloseTo(4, 12);
    expect(sigma2).toBeCloseTo(2, 12);
  });

  it('отражение: σ положительны, det < 0 не меняет сингулярные числа', () => {
    expect(matrixSingularValues(REFLECT_X)).toEqual([1, 1]);
    expect(matrixSingularValues([-2, 0, 0, 1, 0, 0])).toEqual([2, 1]);
    expect(matrixSingularValues([0, 1, 1, 0, 0, 0])).toEqual([1, 1]);
  });

  it('skew: σ1·σ2 = |det| = 1, для K(45°) — золотое сечение', () => {
    const [sigma1, sigma2] = matrixSingularValues(SKEW_1);
    expect(sigma1).toBeCloseTo((1 + Math.sqrt(5)) / 2, 12);
    expect(sigma2).toBeCloseTo((Math.sqrt(5) - 1) / 2, 12);
    expect(sigma1 * sigma2).toBeCloseTo(1, 12);
    for (const degrees of [15, 30, 60]) {
      const skew: SceneMatrix = [
        1,
        0,
        Math.tan((degrees * Math.PI) / 180),
        1,
        0,
        0,
      ];
      const [s1, s2] = matrixSingularValues(skew);
      expect(s1).toBeGreaterThanOrEqual(s2);
      expect(s1 * s2).toBeCloseTo(1, 12);
    }
  });

  it('вырожденная/нулевая/нечисловая матрица — без NaN', () => {
    // A = [[1, 2], [2, 4]]: ранг 1, σ = [5, 0].
    expect(matrixSingularValues([1, 2, 2, 4, 0, 0])).toEqual([5, 0]);
    expect(matrixSingularValues([0, 0, 0, 0, 0, 0])).toEqual([0, 0]);
    expect(matrixSingularValues([1, 0, 0, 0, 0, 0])).toEqual([1, 0]);
    expect(matrixSingularValues([NaN, 0, 0, 1, 0, 0])).toEqual([0, 0]);
    expect(matrixSingularValues([1e200, 0, 0, 1e200, 0, 0])).toEqual([0, 0]);
  });
});

describe('applyMatrix', () => {
  it('применяет x′ = a·x + c·y + e, y′ = b·x + d·y + f', () => {
    expect(applyMatrix(IDENTITY, { x: 3.5, y: -2 })).toEqual({
      x: 3.5,
      y: -2,
    });
    expect(applyMatrix([1, 0, 0, 1, 5, -2], { x: 3, y: 4 })).toEqual({
      x: 8,
      y: 2,
    });
    expect(applyMatrix(ROTATE_90, { x: 1, y: 0 })).toEqual({ x: 0, y: 1 });
  });

  it('пример контракта: поворот rect 6×3 вокруг (7, 5.5) на 90°', () => {
    const corners = [
      { x: 4, y: 4 },
      { x: 10, y: 4 },
      { x: 10, y: 7 },
      { x: 4, y: 7 },
    ].map((point) => applyMatrix(ROTATE_90_ABOUT_CENTER, point));
    expect(corners).toEqual([
      { x: 8.5, y: 2.5 },
      { x: 8.5, y: 8.5 },
      { x: 5.5, y: 8.5 },
      { x: 5.5, y: 2.5 },
    ]);
    // Центр остаётся на месте.
    expect(applyMatrix(ROTATE_90_ABOUT_CENTER, { x: 7, y: 5.5 })).toEqual({
      x: 7,
      y: 5.5,
    });
  });
});

describe('multiplyMatrices', () => {
  it('identity нейтральна с обеих сторон', () => {
    for (const matrix of [ROTATE_90, ROTATE_90_ABOUT_CENTER, SKEW_1]) {
      expect(multiplyMatrices(IDENTITY, matrix)).toEqual(matrix);
      expect(multiplyMatrices(matrix, IDENTITY)).toEqual(matrix);
    }
  });

  it('композиция left ∘ right: сначала right, затем left', () => {
    const translate: SceneMatrix = [1, 0, 0, 1, 5, 0];
    // Сначала сдвиг вправо на 5, затем поворот на 90°: (0,0) → (5,0) → (0,5).
    expect(
      applyMatrix(multiplyMatrices(ROTATE_90, translate), { x: 0, y: 0 }),
    ).toEqual({ x: 0, y: 5 });
    // Обратный порядок: (0,0) → (0,0) → (5,0).
    expect(
      applyMatrix(multiplyMatrices(translate, ROTATE_90), { x: 0, y: 0 }),
    ).toEqual({ x: 5, y: 0 });
  });

  it('два поворота на 45° после округления дают точный поворот на 90°', () => {
    const composed = roundSceneMatrix(
      multiplyMatrices(rotation(45), rotation(45)),
    );
    expect(composed).toEqual(ROTATE_90);
  });

  it('ассоциативна с точностью до округления', () => {
    const a: SceneMatrix = [0.5, 0.25, -0.25, 1.5, 3, -2];
    const b: SceneMatrix = [1, 0, 1, 1, 0, 0];
    const c: SceneMatrix = [2, 0, 0, 0.5, 1, 1];
    const left = roundSceneMatrix(multiplyMatrices(multiplyMatrices(a, b), c));
    const right = roundSceneMatrix(multiplyMatrices(a, multiplyMatrices(b, c)));
    expect(left).toEqual(right);
  });
});

describe('invertMatrix', () => {
  it('обратная к повороту+переносу возвращает исходные точки', () => {
    const inverse = invertMatrix(ROTATE_90_ABOUT_CENTER);
    expect(inverse).not.toBeNull();
    const world = applyMatrix(ROTATE_90_ABOUT_CENTER, { x: 4, y: 7 });
    expect(applyMatrix(inverse!, world)).toEqual({ x: 4, y: 7 });
    expect(roundSceneMatrix(inverse!)).toEqual([0, -1, 1, 0, 1.5, 12.5]);
  });

  it('диагональный масштаб, перенос и отражение', () => {
    expect(roundSceneMatrix(invertMatrix([2, 0, 0, 4, 0, 0])!)).toEqual([
      0.5, 0, 0, 0.25, 0, 0,
    ]);
    expect(roundSceneMatrix(invertMatrix([1, 0, 0, 1, 5, -3])!)).toEqual([
      1, 0, 0, 1, -5, 3,
    ]);
    const reflected = invertMatrix(REFLECT_X);
    expect(reflected).not.toBeNull();
    expect(roundSceneMatrix(reflected!)).toEqual(REFLECT_X);
  });

  it('M · M⁻¹ и M⁻¹ · M дают identity после округления', () => {
    const matrices: SceneMatrix[] = [
      ROTATE_90_ABOUT_CENTER,
      [2, 0, 0, 4, 1, -2],
      [1, 0.25, -0.5, 1.25, 3, 4],
      [0.5, 0, 0.5, 1.5, -2, 1],
      REFLECT_X,
      multiplyMatrices(rotation(30), [3, 0, 0, 1.5, 2, 2]),
    ];
    for (const matrix of matrices) {
      const inverse = invertMatrix(matrix);
      expect(inverse, JSON.stringify(matrix)).not.toBeNull();
      expect(
        roundSceneMatrix(multiplyMatrices(matrix, inverse!)),
        `M·M⁻¹ для ${JSON.stringify(matrix)}`,
      ).toEqual(IDENTITY);
      expect(
        roundSceneMatrix(multiplyMatrices(inverse!, matrix)),
        `M⁻¹·M для ${JSON.stringify(matrix)}`,
      ).toEqual(IDENTITY);
    }
  });

  it('вырожденная и почти вырожденная матрица дают null', () => {
    expect(invertMatrix([1, 2, 2, 4, 0, 0])).toBeNull();
    expect(invertMatrix([0, 0, 0, 0, 0, 0])).toBeNull();
    // |det| = 1e-13 ≤ 1e-12 — порог обратимости.
    expect(invertMatrix([1, 0, 0, 1e-13, 0, 0])).toBeNull();
    expect(invertMatrix([NaN, 0, 0, 1, 0, 0])).toBeNull();
    // |det| = 1e-6 > 1e-12 — обратима (хотя и не проходит предел масштаба).
    const tiny = invertMatrix([1, 0, 0, 1e-6, 0, 0]);
    expect(tiny).not.toBeNull();
    expect(tiny![3]).toBe(1e6);
  });
});

const TWO_DEGREES = Math.PI / 180;

/** Собрать `U·Σ·Vᵀ` из SVD линейной части (V — с учётом знака отражения). */
function reconstructed(matrix: SceneMatrix): SceneMatrix {
  const svd = matrixSvd(matrix);
  const phi = svd.rotation * TWO_DEGREES;
  const beta = svd.beta * TWO_DEGREES;
  const sign = svd.reflected ? -1 : 1;
  const u = [Math.cos(phi), -Math.sin(phi), Math.sin(phi), Math.cos(phi)];
  const v = [
    Math.cos(beta),
    -sign * Math.sin(beta),
    Math.sin(beta),
    sign * Math.cos(beta),
  ];
  const us = [
    u[0] * svd.sigma1,
    u[1] * svd.sigma2,
    u[2] * svd.sigma1,
    u[3] * svd.sigma2,
  ];
  return [
    us[0] * v[0] + us[1] * v[1],
    us[2] * v[0] + us[3] * v[1],
    us[0] * v[2] + us[1] * v[3],
    us[2] * v[2] + us[3] * v[3],
    matrix[4],
    matrix[5],
  ];
}

describe('matrixSvd / linearSvd', () => {
  it('реконструирует M = U·Σ·Vᵀ для поворотов, масштабов, skew и отражений', () => {
    const matrices: SceneMatrix[] = [
      rotation(30),
      rotation(90),
      rotation(180),
      [2, 0, 0, 3, 0, 0],
      [1, 0, 1, 1, 0, 0],
      REFLECT_X,
      [0, 1, 1, 0, 0, 0],
      [1.5, 0.25, -0.5, 1.25, 3, 4],
      [-2, 0.5, 0.75, 1.5, 1, 2],
    ];
    for (const matrix of matrices) {
      const rebuilt = reconstructed(matrix);
      for (const index of [0, 1, 2, 3]) {
        expect(rebuilt[index], `${index} ${matrix}`).toBeCloseTo(
          matrix[index],
          9,
        );
      }
      const svd = matrixSvd(matrix);
      expect(svd.sigma1).toBeGreaterThanOrEqual(svd.sigma2);
      expect(svd.sigma2).toBeGreaterThan(0);
      expect(svd.reflected).toBe(matrixDet(matrix) < 0);
    }
  });

  it('устойчив к 90°/180°, отражению и вырождению', () => {
    expect(
      linearSvd(ROTATE_90[0], ROTATE_90[2], ROTATE_90[1], ROTATE_90[3]),
    ).toMatchObject({ rotation: 90, beta: 0 });
    expect(matrixSvd([-1, 0, 0, -1, 0, 0])).toMatchObject({
      rotation: 180,
      beta: 0,
    });
    expect(matrixSvd(REFLECT_X)).toMatchObject({
      reflected: true,
      rotation: 180,
      beta: 0,
      sigma1: 1,
    });
    expect(matrixSvd([0, 1, 1, 0, 0, 0]).rotation).toBe(90);
    expect(matrixSvd([1, 2, 2, 4, 0, 0]).sigma2).toBe(0);
    expect(matrixSvd([0, 0, 0, 0, 0, 0]).sigma1).toBe(0);
    expect(matrixSvd([NaN, 0, 0, 1, 0, 0]).sigma1).toBe(0);
  });
});
