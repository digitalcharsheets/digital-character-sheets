import { newSceneGroupId } from '@/lib/storage/shared';

import type { SceneRecord, SceneToken } from '../model';
import {
  pruneSingletonTokenGroups,
  tokenGroupMembers,
} from './group-membership';
import {
  primitiveIdsOf,
  selectionFromIds,
  tokenIdsOf,
  type SceneSelection,
} from './selection';

/**
 * ─── LANDMARK: SCENE TOKEN GROUPS ─────────────────────────────────────────
 * Группа токенов — плоский набор токенов с общим `groupId` (схема v10).
 * Отдельного списка групп нет; группы однородны: `groupId` не встречается
 * одновременно у примитивов и токенов, а операции примитивов (`group.ts`)
 * токенов не касаются. HP, инициатива, `visible`/`showHp`, привязка к листу и
 * стопка остаются per-token: группа влияет только на выделение и перенос.
 *
 * Чистые операции: сцена не мутируется, `grp_…` генерируется на клиенте.
 * UI сам решает, когда клик по одиночному токену выбирает группу, а в стопке
 * — перебирает токены; здесь только семантика выбора и чистка. Рендер,
 * occlusion и display/player payload `groupId` не читают и не получают.
 */

/** Ре-экспорт низкоуровневых операций: публичный вход — `@/lib/scene`. */
export { pruneSingletonTokenGroups, tokenGroupMembers };

function withoutGroupId(token: SceneToken): SceneToken {
  const { groupId: _dropped, ...rest } = token;
  return rest as SceneToken;
}

/**
 * Клик по токену: без группы — только он; в группе — все её участники в
 * порядке сцены. `single: true` (Ctrl/Cmd+клик или Alt в стопке) оставляет
 * только id, чтобы выбрать/перетащить один токен группы.
 */
export function resolveTokenGroupSelection(
  scene: SceneRecord,
  tokenId: string,
  options: { single?: boolean } = {},
): string[] {
  const token = scene.tokens.find((item) => item.id === tokenId);
  if (!token || token.groupId === undefined || options.single === true) {
    return [tokenId];
  }
  return tokenGroupMembers(scene, token.groupId).map((item) => item.id);
}

/**
 * Расширить выделение до полных групп токенов: к выбранным токенам
 * добавляются недостающие участники их групп (в порядке сцены). Примитивы не
 * трогаются, вид выделения сохраняется; одиночный примитив и пустое
 * выделение возвращаются как есть.
 */
export function expandSelectionToTokenGroups(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneSelection {
  if (!selection) return null;
  const selected = tokenIdsOf(selection);
  if (selected.length === 0) return selection;
  const seen = new Set(selected);
  const added: string[] = [];
  for (const id of selected) {
    const token = scene.tokens.find((item) => item.id === id);
    if (token?.groupId === undefined) continue;
    for (const member of tokenGroupMembers(scene, token.groupId)) {
      if (seen.has(member.id)) continue;
      seen.add(member.id);
      added.push(member.id);
    }
  }
  if (added.length === 0) return selection;
  return selectionFromIds(primitiveIdsOf(selection), [...selected, ...added]);
}

/**
 * Сгруппировать выбранные токены. Нужно минимум два токена; смешанный выбор
 * (в `ids` есть примитив) — отказ `null`, чтобы группа не собрала разнородные
 * объекты. Участники переносятся из старых групп в новую; одиночные остатки
 * теряют `groupId` (`pruneSingletonTokenGroups`). Если выбран ровно полный
 * состав одной существующей группы, сцена возвращается без изменений.
 */
export function groupTokens(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const selectedIds = new Set(ids);
  if (scene.primitives.some((primitive) => selectedIds.has(primitive.id))) {
    return null;
  }
  const selected = scene.tokens.filter((token) => selectedIds.has(token.id));
  if (selected.length < 2) return null;
  const existing = selected[0].groupId;
  if (
    existing !== undefined &&
    selected.every((token) => token.groupId === existing) &&
    tokenGroupMembers(scene, existing).length === selected.length
  ) {
    return scene;
  }
  const groupId = newSceneGroupId();
  const tokens = scene.tokens.map((token) =>
    selectedIds.has(token.id) ? { ...token, groupId } : token,
  );
  return pruneSingletonTokenGroups({ ...scene, tokens });
}

/**
 * Разгруппировать токены: `ids` — id токенов, снимается `groupId` у ВСЕХ
 * участников всех групп, которых касается выделение. Смешанный выбор (в `ids`
 * есть примитив) — отказ `null`: UI показывает подсказку, а не растворяет
 * половину выделения. Если ни один выбранный токен не в группе — сцена без
 * изменений.
 */
export function ungroupTokens(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const selectedIds = new Set(ids);
  if (scene.primitives.some((primitive) => selectedIds.has(primitive.id))) {
    return null;
  }
  const touched = new Set<string>();
  for (const token of scene.tokens) {
    if (selectedIds.has(token.id) && token.groupId !== undefined) {
      touched.add(token.groupId);
    }
  }
  if (touched.size === 0) return scene;
  let changed = false;
  const tokens = scene.tokens.map((token) => {
    if (token.groupId === undefined || !touched.has(token.groupId)) {
      return token;
    }
    changed = true;
    return withoutGroupId(token);
  });
  return changed ? { ...scene, tokens } : scene;
}
