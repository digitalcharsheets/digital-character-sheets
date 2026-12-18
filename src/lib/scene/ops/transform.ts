import type { SceneMatrix, ScenePoint, SceneRecord } from '../model';
import {
  applyMatrix,
  invertMatrix,
  matrixSingularValues,
  multiplyMatrices,
  roundSceneMatrix,
  SCENE_MATRIX_LIMITS,
} from '../transform';
import { activeSceneMatrix } from '../world-geometry';
import { resizePrimitiveInGrid, type ResizeCorner } from './edit';
import {
  aroundPivot,
  composeTarget,
  cornerPoint,
  matrixLimitsValid,
  normalizeAngleDegrees,
  OPPOSITE_CORNER,
  SCENE_TRANSFORM_LIMITS,
  sceneWithinWorldBounds,
  toDegrees,
  toRadians,
  withMatrix,
  type GroupTransformTarget,
  type ResizeTargetOptions,
  type SingleTransformTarget,
  type TransformTarget,
} from './transform-shared';

export {
  hasTransformMatrix,
  primitiveHasMatrix,
  SCENE_TRANSFORM_LIMITS,
  sceneWithinWorldBounds,
  transformFrame,
  transformTarget,
} from './transform-shared';
export type {
  ApplyTransformResult,
  GroupTransformTarget,
  ResizeTargetOptions,
  SingleTransformTarget,
  TransformFields,
  TransformFrame,
  TransformTarget,
} from './transform-shared';
export {
  applyNumericTransform,
  resetPrimitiveTransform,
} from './transform-numeric';

/**
 * ─── LANDMARK: SCENE TRANSFORM OPS ────────────────────────────────────────
 * Чистые жесты трансформации редактора: поворот и resize одиночной фигуры и
 * полной группы. Цель, рамка, канон записи матрицы и проверка кандидата —
 * в `transform-shared.ts`; числовые поля и сброс — в `transform-numeric.ts`.
 *
 * Соглашения (этап 3, §5.8):
 * - pivot поворота — центр мирового AABB цели; resize — противоположный угол
 *   локального bbox (одиночная в локальных осях, `M' = M · S_local`) или
 *   мирового AABB (группа, `M_i' = D · M_i`);
 * - метка с матрицей масштабируется равномерно вокруг мирового центра;
 * - отражение (`det < 0`) ручками не создаётся: масштабы положительные;
 * - `groupId` и локальная геометрия не меняются; identity-матрица после
 *   округления опускается;
 * - невалидный кандидат (пределы матрицы, выход за холст) не возвращается:
 *   операция отдаёт исходную сцену, и жест останавливается на последнем
 *   допустимом состоянии.
 */

/** Допуск на «нулевой» extent рамки при делении в resize. */
const EXTENT_EPSILON = 1e-9;

/** Кандидат жеста целиком: пределы матриц и мировые границы холста. */
function validCandidate(scene: SceneRecord): boolean {
  return matrixLimitsValid(scene) && sceneWithinWorldBounds(scene);
}

/**
 * `R(θ)` в градусах (экранные координаты, y вниз): `a = cosθ`, `b = sinθ`,
 * `c = −sinθ`, `d = cosθ` — та же раскладка, что у `linearMatrix` при
 * нулевом наклоне и единичном масштабе.
 */
function rotationMatrix(degrees: number): SceneMatrix {
  const radians = toRadians(degrees);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [cos, sin, -sin, cos, 0, 0];
}

/**
 * Дельта поворота для жеста: угол между векторами `pivot→start` и
 * `pivot→current` в градусах, канон `(−180, 180]`. При `snap15` — шаг 15° от
 * начала жеста (`round(deg/15)·15`); −180 после округления приводится к 180.
 */
export function rotationAngleForDrag(
  pivot: ScenePoint,
  start: ScenePoint,
  current: ScenePoint,
  snap15 = false,
): number {
  if (
    ![pivot.x, pivot.y, start.x, start.y, current.x, current.y].every(
      Number.isFinite,
    )
  ) {
    return 0;
  }
  const from = Math.atan2(start.y - pivot.y, start.x - pivot.x);
  const to = Math.atan2(current.y - pivot.y, current.x - pivot.x);
  const degrees = normalizeAngleDegrees(toDegrees(to - from));
  return snap15
    ? normalizeAngleDegrees(Math.round(degrees / 15) * 15)
    : degrees;
}

/**
 * Поворот цели на `deltaDegrees` вокруг центра её мирового AABB:
 * `D = T(P) · R(δ) · T(−P)`, `M' = D ∘ M` (у группы — у каждого участника).
 * Нулевая/нечисловая дельта, отсутствие изменений и невалидный кандидат
 * (пределы матрицы или выход за холст) возвращают исходную сцену — жест
 * останавливается на последнем допустимом состоянии. `groupId` не меняется.
 */
export function rotateTarget(
  scene: SceneRecord,
  target: TransformTarget,
  deltaDegrees: number,
): SceneRecord {
  if (!Number.isFinite(deltaDegrees)) return scene;
  // Порог ниже шага округления матрицы: вращение на 1e-8° не меняет запись.
  if (Math.abs(deltaDegrees) < 1e-6) return scene;
  const transform = aroundPivot(rotationMatrix(deltaDegrees), target.center);
  const candidate = composeTarget(scene, target, transform);
  if (candidate === scene) return scene;
  return validCandidate(candidate) ? candidate : scene;
}

/**
 * Минимальный положительный масштаб для оси: extent после масштаба не меньше
 * `minExtent`, но фигуру, которая уже меньше минимума (короткая дуга/путь),
 * нельзя «раздуть» одним касанием ручки — для неё минимум равен текущему
 * размеру. Ось нулевого extent не масштабируется (`1`).
 */
function minScaleForExtent(extent: number, minExtent: number): number {
  if (!(extent > 0)) return 1;
  if (extent <= minExtent) return 1;
  return minExtent / extent;
}

/**
 * Масштабы по осям из сырых отношений `(p − anchor)/(corner − anchor)`.
 * Нулевой extent оси — отношение `null`, масштаб `1` (ось не участвует).
 * Масштабы положительные (без отражения): отрицательное/нулевое отношение
 * прижимается к минимуму. При `uniform` берётся один `f` — по оси с большим
 * отклонением `|ratio − 1|` (при равенстве — по X): так Shift следует за
 * осью, которую пользователь увёл дальше, и даёт одинаковый масштаб без
 * shear; оси нулевого extent остаются с `1`.
 */
function axisScales(
  rawX: number | null,
  rawY: number | null,
  extentX: number,
  extentY: number,
  minExtent: number,
  uniform: boolean,
): { sx: number; sy: number } {
  const minX = minScaleForExtent(extentX, minExtent);
  const minY = minScaleForExtent(extentY, minExtent);
  if (!uniform) {
    return {
      sx: extentX > 0 && rawX !== null ? Math.max(rawX, minX) : 1,
      sy: extentY > 0 && rawY !== null ? Math.max(rawY, minY) : 1,
    };
  }
  let factor = 1;
  let bestDeviation = -1;
  let factorMin = 1;
  const consider = (
    raw: number | null,
    extent: number,
    axisMin: number,
  ): void => {
    if (raw === null || !(extent > 0)) return;
    factorMin = Math.max(factorMin, axisMin);
    const deviation = Math.abs(raw - 1);
    if (deviation > bestDeviation) {
      bestDeviation = deviation;
      factor = raw;
    }
  };
  consider(rawX, extentX, minX);
  consider(rawY, extentY, minY);
  if (bestDeviation < 0) return { sx: 1, sy: 1 };
  const clamped = Math.max(factor, factorMin);
  return {
    sx: extentX > 0 ? clamped : 1,
    sy: extentY > 0 ? clamped : 1,
  };
}

/** Сырое отношение координаты курсора к стороне рамки; `null` — нулевой extent. */
function axisRatio(numerator: number, denominator: number): number | null {
  if (!(Math.abs(denominator) > EXTENT_EPSILON)) return null;
  return numerator / denominator;
}

/**
 * Resize метки с матрицей: равномерный масштаб вокруг мирового центра.
 * `f = |worldPoint − C| / |startCornerWorld − C|`, `D = T(C)·S(f,f)·T(−C)`,
 * `M' = D ∘ M`; `f` прижимается к положительному диапазону пределов матрицы.
 */
function resizeMatrixLabel(
  scene: SceneRecord,
  target: SingleTransformTarget,
  corner: ResizeCorner,
  worldPoint: ScenePoint,
): SceneRecord {
  const { matrix, localBounds, center } = target;
  const startCorner = applyMatrix(matrix, cornerPoint(localBounds, corner));
  const startDistance = Math.hypot(
    startCorner.x - center.x,
    startCorner.y - center.y,
  );
  const [sigma1, sigma2] = matrixSingularValues(matrix);
  if (
    !Number.isFinite(sigma1) ||
    !Number.isFinite(sigma2) ||
    sigma1 <= 0 ||
    sigma2 <= 0
  ) {
    return scene;
  }
  const raw =
    startDistance > EXTENT_EPSILON
      ? Math.hypot(worldPoint.x - center.x, worldPoint.y - center.y) /
        startDistance
      : 1;
  if (!Number.isFinite(raw)) return scene;
  // Равномерный масштаб умножает сингулярные числа на f: клэмп держит
  // матрицу в пределах 0.01…100 и не даёт выродиться в ноль.
  const lower = Math.max(
    SCENE_TRANSFORM_LIMITS.minPositiveScale,
    SCENE_MATRIX_LIMITS.minScale / sigma2,
  );
  const upper = SCENE_MATRIX_LIMITS.maxScale / sigma1;
  if (upper < lower) return scene;
  const factor = Math.min(upper, Math.max(lower, raw));
  if (Math.abs(factor - 1) < 1e-9) return scene;
  const transform = aroundPivot([factor, 0, 0, factor, 0, 0], center);
  const candidate = composeTarget(scene, target, transform);
  if (candidate === scene) return scene;
  return validCandidate(candidate) ? candidate : scene;
}

/**
 * Resize одиночной фигуры в её локальных осях (`M' = M · S_local`):
 * якорь — противоположный локальный угол, курсор переводится `M⁻¹` в локаль,
 * `S_local` масштабирует локальный bbox вокруг якоря. Работает для
 * arc/path/polygon/polyline (identity и с матрицей) и трансформированных
 * rect/ellipse. Локальная геометрия не меняется — матрица получает
 * масштаб; identity после округления опускается.
 */
function resizeLocalAxes(
  scene: SceneRecord,
  target: SingleTransformTarget,
  corner: ResizeCorner,
  worldPoint: ScenePoint,
  uniform: boolean,
): SceneRecord {
  const { primitive, matrix, localBounds } = target;
  const inverse = invertMatrix(matrix);
  if (!inverse) return scene;
  const localPoint = applyMatrix(inverse, worldPoint);
  const anchor = cornerPoint(localBounds, OPPOSITE_CORNER[corner]);
  const dragged = cornerPoint(localBounds, corner);
  const minExtent =
    primitive.kind === 'ellipse'
      ? SCENE_TRANSFORM_LIMITS.minEllipseExtent
      : SCENE_TRANSFORM_LIMITS.minExtent;
  const { sx, sy } = axisScales(
    axisRatio(localPoint.x - anchor.x, dragged.x - anchor.x),
    axisRatio(localPoint.y - anchor.y, dragged.y - anchor.y),
    localBounds.w,
    localBounds.h,
    minExtent,
    uniform,
  );
  const localScale = aroundPivot([sx, 0, 0, sy, 0, 0], anchor);
  const next = roundSceneMatrix(multiplyMatrices(matrix, localScale));
  const updated = withMatrix(primitive, next);
  if (updated === primitive) return scene;
  const candidate: SceneRecord = {
    ...scene,
    primitives: scene.primitives.map((item) =>
      item.id === primitive.id ? updated : item,
    ),
  };
  return validCandidate(candidate) ? candidate : scene;
}

/**
 * Resize группы в мировых осях вокруг противоположного угла её AABB:
 * `D = T(A)·S(sx,sy)·T(−A)`, `M_i' = D ∘ M_i`. Без Shift повёрнутые
 * участники получают аффинный shear (корректное поведение полной матрицы),
 * Shift — равномерный масштаб без shear; `groupId` не меняется.
 */
function resizeGroup(
  scene: SceneRecord,
  target: GroupTransformTarget,
  corner: ResizeCorner,
  worldPoint: ScenePoint,
  uniform: boolean,
): SceneRecord {
  const { worldBounds } = target;
  const anchor = cornerPoint(worldBounds, OPPOSITE_CORNER[corner]);
  const dragged = cornerPoint(worldBounds, corner);
  const minExtent = SCENE_TRANSFORM_LIMITS.minExtent;
  const { sx, sy } = axisScales(
    axisRatio(worldPoint.x - anchor.x, dragged.x - anchor.x),
    axisRatio(worldPoint.y - anchor.y, dragged.y - anchor.y),
    worldBounds.w,
    worldBounds.h,
    minExtent,
    uniform,
  );
  const transform = aroundPivot([sx, 0, 0, sy, 0, 0], anchor);
  const candidate = composeTarget(scene, target, transform);
  if (candidate === scene) return scene;
  return validCandidate(candidate) ? candidate : scene;
}

/**
 * Потянуть угол цели. Ветки:
 * - identity rect/ellipse и identity label — прежний путь
 *   `resizePrimitiveInGrid` (снап 0.5, клэмп, `size` у метки);
 * - label с матрицей — равномерно вокруг мирового центра;
 * - arc/path/polygon/polyline (identity и с матрицей) и трансформированные
 *   rect/ellipse — локальные оси (`M' = M · S_local`);
 * - группа — мировые оси вокруг противоположного угла AABB.
 * Невалидный кандидат (пределы/холст) и отсутствие изменений в локальных
 * осях/группе возвращают исходную сцену — жест останавливается на последнем
 * допустимом состоянии. Identity-ветка `resizePrimitiveInGrid` при нулевом
 * сдвиге собирает новую запись с тем же содержимым (вызывающий сравнивает
 * сцену по содержимому, как это делает жест).
 */
export function resizeTarget(
  scene: SceneRecord,
  target: TransformTarget,
  corner: ResizeCorner,
  worldPoint: ScenePoint,
  options: ResizeTargetOptions = {},
): SceneRecord {
  if (!Number.isFinite(worldPoint.x) || !Number.isFinite(worldPoint.y)) {
    return scene;
  }
  const uniform = options.uniform === true;
  if (target.kind === 'group') {
    return resizeGroup(scene, target, corner, worldPoint, uniform);
  }
  const { primitive } = target;
  const identity = activeSceneMatrix(primitive) === undefined;
  if (
    identity &&
    (primitive.kind === 'rect' ||
      primitive.kind === 'ellipse' ||
      primitive.kind === 'label')
  ) {
    return resizePrimitiveInGrid(scene, primitive.id, corner, worldPoint);
  }
  if (primitive.kind === 'label') {
    return resizeMatrixLabel(scene, target, corner, worldPoint);
  }
  return resizeLocalAxes(scene, target, corner, worldPoint, uniform);
}
