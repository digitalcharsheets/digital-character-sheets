/**
 * ─── LANDMARK: SCENE AFFINE MATRIX ────────────────────────────────────────
 * Аффинная матрица 2×3 примитива (`[a, b, c, d, e, f]`, как SVG
 * `matrix(a b c d e f)`): `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
 * Локальная геометрия примитива остаётся авторской, матрица переводит её в
 * мировые координаты сцены; отсутствие поля — identity. Здесь только
 * арифметика матрицы (пределы, округление, определитель, сингулярные числа,
 * композиция, инверсия); образы дуг/путей и мировые границы строятся поверх
 * этого слоя на следующем этапе.
 */
import type { SceneMatrix, ScenePoint } from './model';

/**
 * Пределы матрицы. Те же числа проверяет строгий разбор
 * (`validation/matrix.ts`), поэтому валидатор и редактор не расходятся.
 * `minDet`/`minScale`/`maxScale`/`maxTranslate` — допустимые значения уже
 * после округления; `rounding` — шаг записи; `worldTolerance` — допуск
 * мировых границ холста (применяется на следующем этапе).
 */
export const SCENE_MATRIX_LIMITS = {
  minDet: 1e-6,
  minScale: 0.01,
  maxScale: 100,
  maxTranslate: 10000,
  rounding: 1e-6,
  worldTolerance: 1e-4,
} as const;

/** Единичное отображение: локальные координаты совпадают с мировыми. */
const SCENE_MATRIX_IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];

/**
 * Множитель округления: `round(v·1e6)/1e6`. Деление точнее умножения на
 * `1e-6`, поэтому поворот на 90° даёт ровно `0`/`1`, а не `6e-17`.
 * Совпадает с `SCENE_MATRIX_LIMITS.rounding`.
 */
const MATRIX_ROUND_FACTOR = 1_000_000;

/**
 * Порог обратимости для `invertMatrix`: строгий разбор не пропускает
 * `|det| < 1e-6`, а здесь запас на вычисления с матрицами, собранными в
 * памяти до нормализации.
 */
const INVERTIBLE_MIN_DET = 1e-12;

/**
 * Округлить одно число матрицы до 1e-6; `-0` превращается в `0`, чтобы JSON
 * и сравнения не различали знак нуля. Нечисловые значения не маскируются:
 * NaN/Infinity возвращаются как есть, их отсекает валидация.
 */
function roundMatrixComponent(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * MATRIX_ROUND_FACTOR) / MATRIX_ROUND_FACTOR;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Округлить все шесть компонент матрицы; форма 2×3 сохраняется. */
export function roundSceneMatrix(matrix: SceneMatrix): SceneMatrix {
  return [
    roundMatrixComponent(matrix[0]),
    roundMatrixComponent(matrix[1]),
    roundMatrixComponent(matrix[2]),
    roundMatrixComponent(matrix[3]),
    roundMatrixComponent(matrix[4]),
    roundMatrixComponent(matrix[5]),
  ];
}

/**
 * Матрица — identity с точностью до округления: отсутствие `matrix` и
 * `[1,0,0,1,0,0]` эквивалентны, поэтому явную identity при записи опускают.
 */
export function isIdentityMatrix(matrix: SceneMatrix): boolean {
  const rounded = roundSceneMatrix(matrix);
  return rounded.every(
    (value, index) => value === SCENE_MATRIX_IDENTITY[index],
  );
}

/** Определитель линейной части `a·d − b·c`; `det < 0` — отражение. */
export function matrixDet(matrix: SceneMatrix): number {
  const [a, b, c, d] = matrix;
  return a * d - b * c;
}

/**
 * Сингулярные числа линейной части `A = [[a, c], [b, d]]`, `σ1 ≥ σ2 ≥ 0`.
 * Собственные значения `AᵀA` считаются замкнутой формулой 2×2, а `σ2` — как
 * `|det A|/σ1`: вычитание близких собственных значений теряло бы точность
 * на почти вырожденных матрицах. У нулевой/вырожденной/переполненной
 * матрицы — `[0, 0]`, без NaN.
 */
export function matrixSingularValues(matrix: SceneMatrix): [number, number] {
  const [a, b, c, d] = matrix;
  const p = a * a + b * b;
  const q = c * c + d * d;
  const r = a * c + b * d;
  const discriminant = Math.max(0, (p - q) * (p - q) + 4 * r * r);
  const sigma1 = Math.sqrt(Math.max(0, (p + q + Math.sqrt(discriminant)) / 2));
  if (!Number.isFinite(sigma1) || sigma1 <= 0) return [0, 0];
  return [sigma1, Math.abs(a * d - b * c) / sigma1];
}

/** Образ точки: `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. */
export function applyMatrix(
  matrix: SceneMatrix,
  point: ScenePoint,
): ScenePoint {
  const [a, b, c, d, e, f] = matrix;
  return {
    x: a * point.x + c * point.y + e,
    y: b * point.x + d * point.y + f,
  };
}

/**
 * Композиция `left ∘ right`: сначала применяется `right`, затем `left`
 * (однородные 3×3). Результат не округляется — округление делает вызывающий
 * код на границе записи/жеста, чтобы промежуточные вычисления не теряли
 * точность.
 */
export function multiplyMatrices(
  left: SceneMatrix,
  right: SceneMatrix,
): SceneMatrix {
  const [la, lb, lc, ld, le, lf] = left;
  const [ra, rb, rc, rd, re, rf] = right;
  return [
    la * ra + lc * rb,
    lb * ra + ld * rb,
    la * rc + lc * rd,
    lb * rc + ld * rd,
    la * re + lc * rf + le,
    lb * re + ld * rf + lf,
  ];
}

/**
 * Обратная матрица `M⁻¹`; `null` при `|det| ≤ 1e-12` (вырожденная матрица не
 * задаёт взаимно однозначного отображения). Результат, как и композиция, не
 * округляется.
 */
export function invertMatrix(matrix: SceneMatrix): SceneMatrix | null {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) <= INVERTIBLE_MIN_DET) return null;
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}
