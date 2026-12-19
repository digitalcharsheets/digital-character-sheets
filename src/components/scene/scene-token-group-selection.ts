import {
  expandSelectionToTokenGroups,
  primitiveIdsOf,
  resolveTokenGroupSelection,
  selectionFromIds,
  tokenGroupMembers,
  tokenIdsOf,
  type SceneRecord,
  type SceneSelection,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN GROUP SELECTION ────────────────────────────────
 * Семантика выделения токен-групп в редакторе и ведении: обычный клик по
 * одиночному токену берёт всю его группу, Ctrl/Cmd (и Alt в стопке) — только
 * токен, Shift переключает группу, «Выбрать группу» расширяет частичное
 * выделение до полного состава. Ядро владеет `token.groupId` и чистыми
 * операциями (`resolveTokenGroupSelection`, `expandSelectionToTokenGroups`);
 * здесь только перевод жестов и состояния UI в `SceneSelection`.
 *
 * Почему отдельный модуль: у примитивов группы уже есть в
 * `scene-group-selection.ts`; общие флаги «Сгруппировать/Разгруппировать»
 * остаются там, а токен-специфика (состав группы для инспектора, выбор
 * группы из меню) не раздувает общий модуль.
 */

export interface SelectedTokenGroup {
  groupId: string;
  /** Все участники группы в порядке сцены. */
  members: SceneToken[];
  /** Выделение содержит полный состав группы. */
  complete: boolean;
}

/**
 * Группа, к которой относится выделение: `null`, если токенов нет, они не в
 * группе или относятся к разным группам. Частичный выбор (одиночный токен,
 * Ctrl+клик, стопка) тоже возвращает группу — инспектору нужно показать
 * «Группа (N)» и предложить «Выбрать группу».
 */
export function selectedTokenGroup(
  scene: SceneRecord,
  selection: SceneSelection,
): SelectedTokenGroup | null {
  const selectedIds = new Set(tokenIdsOf(selection));
  if (selectedIds.size === 0) return null;
  const selected = scene.tokens.filter((token) => selectedIds.has(token.id));
  if (selected.length === 0) return null;
  const groupId = selected[0].groupId;
  if (groupId === undefined) return null;
  if (!selected.every((token) => token.groupId === groupId)) return null;
  const members = tokenGroupMembers(scene, groupId);
  if (members.length === 0) return null;
  return {
    groupId,
    members,
    complete: members.length === selected.length,
  };
}

/**
 * Можно ли расширить выделение до полной токен-группы: среди выбранных есть
 * участник группы, а часть её состава не выбрана. Пункт «Выбрать группу» в
 * меню показывается только тогда, когда он что-то меняет.
 */
export function canSelectTokenGroup(
  scene: SceneRecord,
  selection: SceneSelection,
): boolean {
  if (tokenIdsOf(selection).length === 0) return false;
  const expanded = expandSelectionToTokenGroups(scene, selection);
  return tokenIdsOf(expanded).length > tokenIdsOf(selection).length;
}

/**
 * Выделение по клику на токен: обычный клик выбирает всю группу, `single`
 * (Ctrl/Cmd, Alt) — только этот токен. Примитивы не сохраняются: жест
 * заменяет выделение, как и у фигур.
 */
export function tokenClickSelection(
  scene: SceneRecord,
  tokenId: string,
  single = false,
): SceneSelection {
  return selectionFromIds(
    [],
    resolveTokenGroupSelection(scene, tokenId, { single }),
  );
}

/**
 * Shift+клик по токену: переключает группу целиком (при `single` —
 * Ctrl/Cmd+Shift — только этот токен). Примитивы текущего выделения
 * сохраняются, как и у Shift+клика по фигуре.
 */
export function toggleTokenGroupInSelection(
  scene: SceneRecord,
  selection: SceneSelection,
  tokenId: string,
  single = false,
): SceneSelection {
  const groupIds = resolveTokenGroupSelection(scene, tokenId, { single });
  const current = tokenIdsOf(selection);
  const allSelected = groupIds.every((id) => current.includes(id));
  const next = allSelected
    ? current.filter((id) => !groupIds.includes(id))
    : [...new Set([...current, ...groupIds])];
  return selectionFromIds(primitiveIdsOf(selection), next);
}

/**
 * «Выбрать группу»: расширить выделение до полных токен-групп, не трогая
 * примитивы и уже выбранных участников. Возвращает текущее выделение, если
 * расширять нечего.
 */
export function expandSelectionToSelectedTokenGroups(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneSelection {
  return expandSelectionToTokenGroups(scene, selection);
}

/**
 * Два выделения семантически равны (тот же состав фигур и токенов). Нужно,
 * чтобы чистый клик не повторял `onSelect` для уже выбранной группы.
 */
export function sameSelection(
  left: SceneSelection,
  right: SceneSelection,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const sameIds = (first: readonly string[], second: readonly string[]) =>
    first.length === second.length && first.every((id) => second.includes(id));
  return (
    sameIds(primitiveIdsOf(left), primitiveIdsOf(right)) &&
    sameIds(tokenIdsOf(left), tokenIdsOf(right))
  );
}
