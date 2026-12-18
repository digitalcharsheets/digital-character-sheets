import type { SceneMatrix, SceneRecord } from '../model';
import {
  decomposeSceneMatrix,
  invertMatrix,
  multiplyMatrices,
} from '../transform';
import type { SceneSelection } from './selection';
import {
  aroundPivot,
  composeTarget,
  linearMatrix,
  matrixLimitsValid,
  SCENE_TRANSFORM_LIMITS,
  sceneWithinWorldBounds,
  transformTarget,
  type ApplyTransformResult,
  type TransformFields,
} from './transform-shared';

/**
 * ─── LANDMARK: SCENE TRANSFORM NUMERIC ────────────────────────────────────
 * Числовые поля секции «Трансформация» и сброс одиночной фигуры. Одиночная
 * фигура: поля абсолютные относительно локальной геометрии —
 * `L_old = R(θ)·S(sx,sy)·K(α)` из `decomposeSceneMatrix`,
 * `L_new = R(θf)·S(sx%, sySign·|sy%|)·K(αf)` (знак `sy` сохраняет отражение
 * из API/матрицы), `L_delta = L_new·L_old⁻¹`, `D = T(P)·L_delta·T(−P)`,
 * `M' = D ∘ M`. Группа: поля относительные в мировых осях вокруг центра
 * AABB — `D = T(P)·R(θ)·S(sx%,sy%)·K(α)·T(−P)`, `M_i' = D ∘ M_i`
 * (нейтраль 0/100/100/0 — identity).
 *
 * Ошибки не меняют сцену: `invalid` — некорректные поля/нет цели, `bounds` —
 * пределы матрицы или выход за холст. `groupId` не меняется, identity
 * опускается; при отсутствии изменений возвращается исходная сцена.
 */

/** Кандидат числовой команды: пределы матриц и мировые границы холста. */
function validCandidate(scene: SceneRecord): boolean {
  return matrixLimitsValid(scene) && sceneWithinWorldBounds(scene);
}

function isValidTransformFields(fields: TransformFields): boolean {
  if (fields === null || typeof fields !== 'object') return false;
  const { angle, scaleX, scaleY, skewX } = fields;
  if (![angle, scaleX, scaleY, skewX].every(Number.isFinite)) return false;
  if (
    scaleX < SCENE_TRANSFORM_LIMITS.minScalePercent ||
    scaleX > SCENE_TRANSFORM_LIMITS.maxScalePercent ||
    scaleY < SCENE_TRANSFORM_LIMITS.minScalePercent ||
    scaleY > SCENE_TRANSFORM_LIMITS.maxScalePercent
  ) {
    return false;
  }
  if (Math.abs(angle) > SCENE_TRANSFORM_LIMITS.maxAngleDegrees) return false;
  // |skew| < 90°, иначе K вырожден и tan уходит в бесконечность; реальный
  // предел наклона дополнительно задают сингулярные числа матрицы.
  return Math.abs(skewX) < SCENE_TRANSFORM_LIMITS.skewLimitDegrees;
}

export function applyNumericTransform(
  scene: SceneRecord,
  selection: SceneSelection,
  fields: TransformFields,
): ApplyTransformResult {
  if (!isValidTransformFields(fields)) {
    return { scene, ok: false, reason: 'invalid' };
  }
  const target = transformTarget(scene, selection);
  if (!target) return { scene, ok: false, reason: 'invalid' };
  let transform: SceneMatrix;
  if (target.kind === 'group') {
    transform = aroundPivot(
      linearMatrix(
        fields.angle,
        fields.skewX,
        fields.scaleX / 100,
        fields.scaleY / 100,
      ),
      target.center,
    );
  } else {
    const old = decomposeSceneMatrix(target.matrix);
    const oldLinear = linearMatrix(
      old.angle,
      old.skewX,
      old.scaleX,
      old.scaleY,
    );
    const inverseOld = invertMatrix(oldLinear);
    if (!inverseOld) return { scene, ok: false, reason: 'invalid' };
    const sySign = old.scaleY < 0 ? -1 : 1;
    const newLinear = linearMatrix(
      fields.angle,
      fields.skewX,
      fields.scaleX / 100,
      (sySign * fields.scaleY) / 100,
    );
    const delta = multiplyMatrices(newLinear, inverseOld);
    transform = aroundPivot(
      [delta[0], delta[1], delta[2], delta[3], 0, 0],
      target.center,
    );
  }
  const candidate = composeTarget(scene, target, transform);
  if (candidate === scene) return { scene, ok: true };
  if (!validCandidate(candidate)) {
    return { scene, ok: false, reason: 'bounds' };
  }
  return { scene: candidate, ok: true };
}

/**
 * «Сбросить трансформацию» одиночной фигуры: снять `matrix`, вернув
 * локальную форму. Вызывающий гарантирует, что фигура одиночная (не
 * участник группы); для отсутствующей фигуры или фигуры без матрицы сцена
 * возвращается без изменений. Кандидат проверяется пределами/холстом.
 */
export function resetPrimitiveTransform(
  scene: SceneRecord,
  id: string,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === id);
  if (!primitive || primitive.matrix === undefined) return scene;
  const { matrix: _matrix, ...rest } = primitive;
  const updated = rest as SceneRecord['primitives'][number];
  const candidate: SceneRecord = {
    ...scene,
    primitives: scene.primitives.map((item) =>
      item.id === id ? updated : item,
    ),
  };
  return validCandidate(candidate) ? candidate : scene;
}
