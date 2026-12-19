import { newSceneGroupId } from '@/lib/storage/shared';

import type { ScenePrimitive, SceneRecord, SceneToken } from '../model';

/**
 * ─── LANDMARK: SCENE GROUP MEMBERSHIP ─────────────────────────────────────
 * Членство в группе хранится только полем `groupId` у примитивов и токенов:
 * отдельного списка групп в сцене нет. Группы плоские и однородные —
 * примитивы и токены не смешиваются. Здесь низкоуровневые операции над этим
 * полем — без выделения и UI, чтобы `edit`/`duplicate`/`boolean`/`knife`
 * чистили одиночные группы, не втягивая модель выделения (и не создавая
 * циклов).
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
 * Убрать `groupId` у одиночных групп примитивов: группа из одного примитива
 * ничего не значит, а после удаления/булевой операции/ножа такие «остатки»
 * появляются сами. Если чистить нечего, возвращается та же сцена.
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

/** Токены группы в порядке сцены. */
export function tokenGroupMembers(
  scene: SceneRecord,
  groupId: string,
): SceneToken[] {
  return scene.tokens.filter((token) => token.groupId === groupId);
}

/** Сколько токенов в каждой группе сцены. */
function tokenGroupMemberCounts(scene: SceneRecord): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of scene.tokens) {
    if (token.groupId === undefined) continue;
    counts.set(token.groupId, (counts.get(token.groupId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Убрать `groupId` у одиночных групп токенов — зеркально примитивам: после
 * удаления участника или переноса в другую группу одиночный остаток не
 * должен оставаться невидимой группой. Если чистить нечего, возвращается та
 * же сцена.
 */
export function pruneSingletonTokenGroups(scene: SceneRecord): SceneRecord {
  const counts = tokenGroupMemberCounts(scene);
  let changed = false;
  const tokens = scene.tokens.map((token) => {
    if (token.groupId === undefined || (counts.get(token.groupId) ?? 0) >= 2) {
      return token;
    }
    changed = true;
    const { groupId: _dropped, ...rest } = token;
    return rest as SceneToken;
  });
  return changed ? { ...scene, tokens } : scene;
}

/**
 * Перевыдать `groupId` копиям примитивов/токенов: каждая группа исходника,
 * представленная в копиях двумя и более участниками, получает собственный
 * новый `grp_…`; одиночный скопированный участник теряет группу (одиночная
 * группа ничего не значит). Нестроковый `groupId` (сырой буфер обмена)
 * отбрасывается. Исходные объекты не мутируются.
 */
export function remapCopiedGroupIds<T extends { groupId?: string }>(
  copies: readonly T[],
): T[] {
  const counts = new Map<string, number>();
  for (const copy of copies) {
    if (typeof copy.groupId !== 'string') continue;
    counts.set(copy.groupId, (counts.get(copy.groupId) ?? 0) + 1);
  }
  const mapping = new Map<string, string>();
  return copies.map((copy) => {
    const source = copy.groupId;
    if (typeof source !== 'string' || (counts.get(source) ?? 0) < 2) {
      if ('groupId' in copy) {
        const { groupId: _dropped, ...rest } = copy;
        return rest as T;
      }
      return copy;
    }
    let next = mapping.get(source);
    if (next === undefined) {
      next = newSceneGroupId();
      mapping.set(source, next);
    }
    return { ...copy, groupId: next };
  });
}
