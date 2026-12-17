import { newSceneGroupId } from '@/lib/storage/shared';

import type { ScenePrimitive, SceneRecord } from '../model';
import { groupMembers, pruneSingletonGroups } from './group-membership';
import {
  primitiveIdsOf,
  selectionFromIds,
  tokenIdsOf,
  type SceneSelection,
} from './selection';

/**
 * ─── LANDMARK: SCENE GROUPS ───────────────────────────────────────────────
 * Группа — плоский набор примитивов (форм и меток), связанных одним
 * `groupId`. Токены в группы не входят: у них нет поля, а выделение токенов
 * живёт отдельно. Операции чистые: сцена не мутируется, id групп — `grp_…`
 * (генерируются на клиенте, как id примитивов).
 *
 * UI сам расширяет клик по участнику до всей группы (`resolvePrimitiveGroupSelection`
 * / `expandSelectionToGroups`); рендер и occlusion `groupId` не читают.
 */

function withoutGroupId(primitive: ScenePrimitive): ScenePrimitive {
  const { groupId: _dropped, ...rest } = primitive;
  return rest as ScenePrimitive;
}

/**
 * Клик по примитиву: без группы — только он; в группе — все её участники в
 * порядке сцены. `single: true` (Ctrl/двойной клик) оставляет только id,
 * чтобы можно было выбрать один элемент группы.
 */
export function resolvePrimitiveGroupSelection(
  scene: SceneRecord,
  primitiveId: string,
  options: { single?: boolean } = {},
): string[] {
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (
    !primitive ||
    primitive.groupId === undefined ||
    options.single === true
  ) {
    return [primitiveId];
  }
  return groupMembers(scene, primitive.groupId).map((item) => item.id);
}

/**
 * Расширить выделение до полных групп: к выбранным примитивам добавляются
 * недостающие участники их групп (в порядке сцены). Токены не трогаются,
 * вид выделения сохраняется: `primitive` остаётся `primitive`, `mixed` —
 * `mixed`; одиночный токен и пустое выделение возвращаются как есть.
 */
export function expandSelectionToGroups(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneSelection {
  if (!selection) return null;
  const selected = primitiveIdsOf(selection);
  if (selected.length === 0) return selection;
  const seen = new Set(selected);
  const added: string[] = [];
  for (const id of selected) {
    const primitive = scene.primitives.find((item) => item.id === id);
    if (primitive?.groupId === undefined) continue;
    for (const member of groupMembers(scene, primitive.groupId)) {
      if (seen.has(member.id)) continue;
      seen.add(member.id);
      added.push(member.id);
    }
  }
  if (added.length === 0) return selection;
  return selectionFromIds([...selected, ...added], tokenIdsOf(selection));
}

/**
 * Сгруппировать выбранные примитивы. Нужно минимум два примитива (id
 * токенов игнорируются): иначе `null` — UI не должен показывать группу из
 * одного элемента. Участники переносятся из старых групп в новую; старые
 * группы, от которых ничего не осталось, исчезают, а одиночные остатки
 * теряют `groupId` (`pruneSingletonGroups`). Если выделение — ровно полный
 * состав одной существующей группы, сцена возвращается без изменений.
 */
export function groupPrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const selectedIds = new Set(ids);
  const selected = scene.primitives.filter((primitive) =>
    selectedIds.has(primitive.id),
  );
  if (selected.length < 2) return null;
  const existing = selected[0].groupId;
  if (
    existing !== undefined &&
    selected.every((primitive) => primitive.groupId === existing) &&
    groupMembers(scene, existing).length === selected.length
  ) {
    return scene;
  }
  const groupId = newSceneGroupId();
  const primitives = scene.primitives.map((primitive) =>
    selectedIds.has(primitive.id) ? { ...primitive, groupId } : primitive,
  );
  return pruneSingletonGroups({ ...scene, primitives });
}

/**
 * Разгруппировать: `ids` — id примитивов, снимается `groupId` у ВСЕХ
 * участников всех групп, которых касается выделение (а не только у
 * выбранных). Если ни один выбранный примитив не в группе — сцена без
 * изменений. Выделение после ungroup UI считает как полный состав
 * затронутых групп (например, `expandSelectionToGroups` до вызова).
 */
export function ungroupPrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord {
  const selectedIds = new Set(ids);
  const touched = new Set<string>();
  for (const primitive of scene.primitives) {
    if (selectedIds.has(primitive.id) && primitive.groupId !== undefined) {
      touched.add(primitive.groupId);
    }
  }
  if (touched.size === 0) return scene;
  let changed = false;
  const primitives = scene.primitives.map((primitive) => {
    if (primitive.groupId === undefined || !touched.has(primitive.groupId)) {
      return primitive;
    }
    changed = true;
    return withoutGroupId(primitive);
  });
  return changed ? { ...scene, primitives } : scene;
}

export { pruneSingletonGroups } from './group-membership';
