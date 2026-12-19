import { SCENE_LIMITS } from '../limits';
import type {
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';

/**
 * ─── LANDMARK: STROKE WIDTH OPS ───────────────────────────────────────────
 * Толщина обводки/стены для всех фигур (v11): `width` 0.1…2 клетки, шаг
 * редактора 0.05. Вынесено из `ops/edit.ts`, чтобы редакторский модуль не
 * рос сверх бюджета; публичный вход — по-прежнему `@/lib/scene`.
 *
 * Толщина есть у всех фигур, включая `rect`, `ellipse`, `polygon` и
 * замкнутую `arc`; метка её не хранит. У замкнутой заливки без обводки
 * (роль не `wall`/`door` и нет пунктира) значение сохраняется, но на
 * картинку не влияет — правило видимости живёт в `surface-style.ts`.
 */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Фигура (не метка): только у неё есть толщина обводки. */
function isStrokeWidthPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  return primitive.kind !== 'label';
}

/**
 * Установить толщину обводки фигуре: 0.1…2, шаг 0.05, с клэмпом. Неконечное
 * значение (NaN/Infinity) не должно попадать в документ — как у прозрачности,
 * берём максимум. Неподдерживаемая фигура (метка) и чужой id — no-op.
 */
export function updatePolylineWidth(
  scene: SceneRecord,
  id: string,
  width: number,
): SceneRecord {
  const safe = Number.isFinite(width) ? width : SCENE_LIMITS.strokeWidthMax;
  const clamped = clamp(
    Math.round(safe * 20) / 20,
    SCENE_LIMITS.strokeWidthMin,
    SCENE_LIMITS.strokeWidthMax,
  );
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitive.id === id && isStrokeWidthPrimitive(primitive)
        ? { ...primitive, width: clamped }
        : primitive,
    ),
  };
}
