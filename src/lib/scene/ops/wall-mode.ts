import type { SceneRecord, SceneShapePrimitive, SceneWallMode } from '../model';
import { isClosedShapePrimitive } from '../wall-mode';

/**
 * Смена режима одной или нескольких замкнутых стен. Открытые стены и
 * не-стены игнорируются; при отсутствии изменений возвращается тот же
 * объект сцены, чтобы редактор не добавлял пустой шаг undo.
 */
export function updateWallMode(
  scene: SceneRecord,
  ids: string | readonly string[],
  mode: SceneWallMode,
): SceneRecord {
  if (mode !== 'line' && mode !== 'area') return scene;
  const selected = new Set(typeof ids === 'string' ? [ids] : ids);
  let changed = false;
  const primitives = scene.primitives.map((primitive) => {
    if (
      !selected.has(primitive.id) ||
      primitive.kind === 'label' ||
      primitive.role !== 'wall' ||
      !isClosedShapePrimitive(primitive)
    ) {
      return primitive;
    }
    if ((primitive as SceneShapePrimitive).wallMode === mode) return primitive;
    changed = true;
    return { ...primitive, wallMode: mode };
  });
  return changed ? { ...scene, primitives } : scene;
}
