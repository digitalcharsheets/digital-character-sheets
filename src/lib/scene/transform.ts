/**
 * ─── LANDMARK: SCENE AFFINE MATRIX ────────────────────────────────────────
 * Аффинная матрица 2×3 примитива (`[a, b, c, d, e, f]`, как SVG
 * `matrix(a b c d e f)`): `x' = a·x + c·y + e`, `y' = b·x + d·y + f`.
 * Локальная геометрия примитива остаётся авторской, матрица переводит её в
 * мировые координаты сцены; отсутствие поля — identity. Здесь арифметика
 * матрицы (пределы, округление, определитель, сингулярные числа, композиция,
 * инверсия) и SVD/декомпозиция `T·R·S·K`, на которых стоят образы дуг и
 * мировые границы (`world-geometry.ts`).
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

// ─── 2×2 SVD, дуги и декомпозиция R·S·K ────────────────────────────────────

/**
 * Привести угол в градусах к канону `(−180, 180]`: так `θ` и `β` не зависят
 * от того, сколько оборотов намотала матрица, а `−180` не дублирует `180`.
 */
function normalizeAngleDegrees(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let wrapped = angle % 360;
  if (wrapped > 180) wrapped -= 360;
  else if (wrapped <= -180) wrapped += 360;
  // Углы чистятся до 1e-9°: шум `atan2` на точных 90°/180° иначе давал бы
  // skewX ≈ −3.5e-15° и мешал сверке декомпозиции; на геометрию это не влияет.
  const rounded = Math.round(wrapped * 1e9) / 1e9;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Результат SVD линейной части: `M = U · diag(σ1, σ2) · Vᵀ`, где `U` —
 * поворот (`det U = +1`), `σ1 ≥ σ2 > 0` у невырожденной матрицы,
 * `det V = sign(det M)` (отражение уходит в `V`). `rotation` — угол первой
 * колонки `U` (φ), `beta` — угол первой колонки `V` (β), оба в градусах в
 * каноне `(−180, 180]`; `reflected` — `det M < 0`.
 */
export interface MatrixSvd {
  sigma1: number;
  sigma2: number;
  rotation: number;
  beta: number;
  reflected: boolean;
}

/** SVD вырожденной/нечисловой матрицы: без NaN, нули вместо осей. */
const DEGENERATE_SVD: MatrixSvd = {
  sigma1: 0,
  sigma2: 0,
  rotation: 0,
  beta: 0,
  reflected: false,
};

/**
 * SVD произвольной 2×2-матрицы `M = [[m00, m01], [m10, m11]]` (строки —
 * выходные оси x/y, колонки — входные). Замкнутая формула через собственные
 * значения `MᵀM`: `σ1 = sqrt(λ1)`, `σ2 = |det M|/σ1` (не через вычитание
 * близких собственных значений), `v1` — собственный вектор для `λ1`,
 * `v2 = sign(det M)·(−v1y, v1x)`, `U = M·V·Σ⁻¹`.
 *
 * Ветка собственного вектора выбирается так, чтобы не вычитать близкие
 * `p` и `q`; при `r ≈ 0` (диагональ/чистый поворот) берётся координатная
 * ось — поэтому поворот на 90° даёт точные `φ = 90°`, `β = 0°`, а не шум
 * `atan2(6e-17, 1)`.
 */
export function linearSvd(
  m00: number,
  m01: number,
  m10: number,
  m11: number,
): MatrixSvd {
  if (![m00, m01, m10, m11].every(Number.isFinite))
    return { ...DEGENERATE_SVD };
  const p = m00 * m00 + m10 * m10;
  const q = m01 * m01 + m11 * m11;
  const r = m00 * m01 + m10 * m11;
  const det = m00 * m11 - m01 * m10;
  const disc = Math.sqrt(Math.max(0, (p - q) * (p - q) + 4 * r * r));
  const lambda1 = (p + q + disc) / 2;
  const sigma1 = Math.sqrt(Math.max(0, lambda1));
  if (!(sigma1 > 0) || !Number.isFinite(sigma1)) return { ...DEGENERATE_SVD };
  const sigma2 = Math.abs(det) / sigma1;
  let v1x: number;
  let v1y: number;
  if (Math.abs(r) <= 1e-12 * (p + q)) {
    if (p >= q) {
      v1x = 1;
      v1y = 0;
    } else {
      v1x = 0;
      v1y = 1;
    }
  } else if (p >= q) {
    // (λ1 − q, r) не вычитает близкие числа при p ≥ q.
    const x = lambda1 - q;
    const norm = Math.hypot(x, r);
    v1x = x / norm;
    v1y = r / norm;
  } else {
    const y = lambda1 - p;
    const norm = Math.hypot(r, y);
    v1x = r / norm;
    v1y = y / norm;
  }
  // Вторая колонка `v2 = sign(det M)·(−v1y, v1x)` обеспечивает
  // `det V = sign(det M)` и `det U = +1`, но углы φ/β задают первые колонки,
  // поэтому в вычислении достаточно `v1` и `u1 = M·v1/σ1`.
  const u1x = (m00 * v1x + m01 * v1y) / sigma1;
  const u1y = (m10 * v1x + m11 * v1y) / sigma1;
  return {
    sigma1,
    sigma2,
    rotation: normalizeAngleDegrees(toDegrees(Math.atan2(u1y, u1x))),
    beta: normalizeAngleDegrees(toDegrees(Math.atan2(v1y, v1x))),
    reflected: det < 0,
  };
}

/** SVD линейной части матрицы сцены (`A = [[a, c], [b, d]]`). */
export function matrixSvd(matrix: SceneMatrix): MatrixSvd {
  return linearSvd(matrix[0], matrix[2], matrix[1], matrix[3]);
}

/**
 * Разложение матрицы `M = T(x, y) · R(angle) · S(scaleX, scaleY) · K(skewX)`,
 * где `K(α) = [[1, tan α], [0, 1]]` — наклон по X. Это канон числовых полей
 * редактора: `angle = atan2(b, a)`, `scaleX = hypot(a, b) ≥ 0`,
 * `u = R(θ)ᵀ·(c, d)`, `scaleY = u_y` (знаковый: `det < 0` даёт `scaleY < 0`),
 * `skewX = atan2(u_x, scaleX)`. Углы в градусах в каноне `(−180, 180]`.
 *
 * `x`/`y` — перенос (`e`, `f`); для подписи `angle`/`scaleX`/`|scaleY|`
 * задают поворот и масштаб глифов, `skewX` на текст не переносится.
 */
export interface SceneMatrixParts {
  x: number;
  y: number;
  angle: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
}

export function decomposeSceneMatrix(matrix: SceneMatrix): SceneMatrixParts {
  const [a, b, c, d, e, f] = matrix;
  const scaleX = Math.hypot(a, b);
  const angle = scaleX > 0 ? Math.atan2(b, a) : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // u = R(θ)ᵀ·(c, d): вторая колонка матрицы в осях первой.
  const ux = cos * c + sin * d;
  const uy = -sin * c + cos * d;
  const skewX = scaleX > 0 ? Math.atan2(ux, scaleX) : 0;
  return {
    x: e,
    y: f,
    angle: normalizeAngleDegrees(toDegrees(angle)),
    scaleX,
    scaleY: uy,
    skewX: normalizeAngleDegrees(toDegrees(skewX)),
  };
}

/**
 * Обратная сборка `T(x, y) · R(angle) · S(scaleX, scaleY) · K(skewX)` по
 * частям `decomposeSceneMatrix`; результат округляется до 1e-6, чтобы
 * декомпозиция и запись не копили шум. Identity возвращается как
 * `[1,0,0,1,0,0]`: опускание поля — забота записи (`isIdentityMatrix`).
 */
export function composeSceneMatrix(parts: SceneMatrixParts): SceneMatrix {
  const angle = toRadians(parts.angle);
  const skew = toRadians(parts.skewX);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tan = Math.tan(skew);
  const { x, y, scaleX, scaleY } = parts;
  // R·(S·K): S·K = [[sx, sx·tanα], [0, sy]].
  return roundSceneMatrix([
    cos * scaleX,
    sin * scaleX,
    cos * scaleX * tan - sin * scaleY,
    sin * scaleX * tan + cos * scaleY,
    x,
    y,
  ]);
}
