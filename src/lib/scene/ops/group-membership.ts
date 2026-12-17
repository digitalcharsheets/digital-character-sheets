import type { ScenePrimitive, SceneRecord } from '../model';

/**
 * ─── LANDMARK: SCENE GROUP MEMBERSHIP ─────────────────────────────────────
 * Членство в группе хранится только полем `groupId` у примитивов: отдельного
 * списка групп в сцене нет. Здесь низкоуровневые операции над этим полем —
 * без выделения и UI, чтобы `edit`/`duplicate`/`boolean`/`knife` чистили
 * одиночные группы, не втягивая модель выделения (и не создавая циклов).
 */

/** Примитивы группы в порядке сцены. */
export function groupMembers(
  scene: SceneRecord,
  groupId: string,
): ScenePrimitive[] {
  return scene.primitives.filter((primitive) => primitive.groupId === groupId);
}

/** Сколько примитивов в каждой группе сцены. */
export function groupMemberCounts(scene: SceneRecord): Map<string, number> {
  const counts = new Map<string, number>();
  for (const primitive of scene.primitives) {
    if (primitive.groupId === undefined) continue;
    counts.set(primitive.groupId, (counts.get(primitive.groupId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Убрать `groupId` у одиночных групп: группа из одного примитива ничего не
 * значит, а после удаления/булевой операции/ножа такие «остатки» появляются
 * сами. Если чистить нечего, возвращается та же сцена.
 */
export function pruneSingletonGroups(scene: SceneRecord): SceneRecord {
  const counts = groupMemberCounts(scene);
  let changed = false;
  const primitives = scene.primitives.map((primitive) => {
    if (
      primitive.groupId === undefined ||
      (counts.get(primitive.groupId) ?? 0) >= 2
    ) {
      return primitive;
    }
    changed = true;
    const { groupId: _dropped, ...rest } = primitive;
    return rest as ScenePrimitive;
  });
  return changed ? { ...scene, primitives } : scene;
}
