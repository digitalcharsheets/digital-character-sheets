import type { SceneMatrix } from '../model';
import {
  isIdentityMatrix,
  matrixDet,
  matrixSingularValues,
  roundSceneMatrix,
  SCENE_MATRIX_LIMITS,
} from '../transform';
import { invalid } from './fields';

/**
 * ─── LANDMARK: SCENE MATRIX VALIDATION ────────────────────────────────────
 * Строгий разбор `matrix?` у фигур и меток: ровно 6 конечных чисел, после
 * округления до 1e-6 — либо identity (тогда поле опускается), либо аффинное
 * отображение в пределах `|det| ≥ 1e-6`, `0.01 ≤ σ2 ≤ σ1 ≤ 100`,
 * `|e|,|f| ≤ 10000`; отражение (`det < 0`) допустимо. `lenientGeometry`
 * матрицу не ослабляет: любое новое значение проверяется строго.
 *
 * Проверяется уже округлённая матрица: только так записанное значение
 * перечитывается этим же разбором без изменений, а identity-канон не зависит
 * от шума вычислений (`6e-17` → `0`).
 */
export function normalizeSceneMatrix(value: unknown): SceneMatrix | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length !== 6 ||
    value.some(
      (component) =>
        typeof component !== 'number' || !Number.isFinite(component),
    )
  ) {
    invalid('primitive.matrix must be an array of 6 finite numbers');
  }
  const matrix = roundSceneMatrix(value as SceneMatrix);
  if (isIdentityMatrix(matrix)) return undefined;
  if (Math.abs(matrixDet(matrix)) < SCENE_MATRIX_LIMITS.minDet) {
    invalid('primitive.matrix is singular: |det| must be at least 1e-6');
  }
  const [sigma1, sigma2] = matrixSingularValues(matrix);
  if (
    !Number.isFinite(sigma1) ||
    !Number.isFinite(sigma2) ||
    sigma2 < SCENE_MATRIX_LIMITS.minScale ||
    sigma1 > SCENE_MATRIX_LIMITS.maxScale
  ) {
    invalid('primitive.matrix scale must be 0.01…100');
  }
  if (
    Math.abs(matrix[4]) > SCENE_MATRIX_LIMITS.maxTranslate ||
    Math.abs(matrix[5]) > SCENE_MATRIX_LIMITS.maxTranslate
  ) {
    invalid('primitive.matrix translation must be within ±10000');
  }
  return matrix;
}
