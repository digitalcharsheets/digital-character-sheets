import {
  clampMarqueePoint,
  expandSelectionToGroups,
  marqueeRect,
  marqueeSelection,
  primitiveIdsOf,
  resolvePrimitiveGroupSelection,
  selectionFromIds,
  subtractSelection,
  tokenIdsOf,
  unionSelection,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE GROUP SELECTION ─────────────────────────────────────
 * Семантика группового выделения в редакторе: клик по участнику выбирает
 * группу целиком, Ctrl/Cmd+клик и двойной клик — только элемент, Shift+клик
 * переключает группу (Ctrl+Shift — участника), рамка расширяет попавшее до
 * групп до union/subtract. Ядро владеет `groupId` и чистыми операциями; здесь
 * только перевод жестов указателя в `SceneSelection`, общий для канваса,
 * контекстного меню и тулбара.
 */

export interface GroupSelectionFlags {
  /** Есть ≥2 выбранных примитивов, и это не полный состав одной группы. */
  canGroup: boolean;
  /** Среди выбранных есть хотя бы один примитив с `groupId`. */
  canUngroup: boolean;
}

/** Доступность «Сгруппировать»/«Разгруппировать» для текущего выделения. */
export function groupSelectionFlags(
  scene: SceneRecord,
  selection: SceneSelection,
): GroupSelectionFlags {
  const ids = new Set(primitiveIdsOf(selection));
  const selected = scene.primitives.filter((primitive) =>
    ids.has(primitive.id),
  );
  const canUngroup = selected.some(
    (primitive) => primitive.groupId !== undefined,
  );
  let canGroup = selected.length >= 2;
  if (canGroup) {
    const firstGroup = selected[0].groupId;
    const allSameGroup =
      firstGroup !== undefined &&
      selected.every((primitive) => primitive.groupId === firstGroup);
    if (allSameGroup) {
      const members = scene.primitives.filter(
        (primitive) => primitive.groupId === firstGroup,
      ).length;
      // Полный состав уже одной группы: повторная группировка — no-op.
      if (members === selected.length) canGroup = false;
    }
  }
  return { canGroup, canUngroup };
}

/**
 * id группы, если выделение — ровно полный состав одной группы (≥2 фигур).
 * Инспектор показывает по нему подсказку о группе; `null` — обычный набор.
 */
export function selectedGroupId(
  scene: SceneRecord,
  selection: SceneSelection,
): string | null {
  const ids = new Set(primitiveIdsOf(selection));
  const selected = scene.primitives.filter((primitive) =>
    ids.has(primitive.id),
  );
  if (selected.length < 2) return null;
  const groupId = selected[0].groupId;
  if (groupId === undefined) return null;
  if (!selected.every((primitive) => primitive.groupId === groupId))
    return null;
  const members = scene.primitives.filter(
    (primitive) => primitive.groupId === groupId,
  ).length;
  return members === selected.length ? groupId : null;
}

/**
 * Выделение по клику на примитив: обычный клик берёт всю группу, `single`
 * (Ctrl/Cmd+клик) — только этот примитив. Токены при клике по фигуре не
 * сохраняются: жест заменяет выделение.
 */
export function primitiveClickSelection(
  scene: SceneRecord,
  primitiveId: string,
  single = false,
): SceneSelection {
  return selectionFromIds(
    resolvePrimitiveGroupSelection(scene, primitiveId, { single }),
    [],
  );
}

/**
 * Shift+клик по примитиву: переключает группу целиком, а при `single`
 * (Ctrl/Cmd+Shift) — только этот примитив. Токены текущего выделения
 * сохраняются, как и у обычного Shift+клика.
 */
export function toggleGroupInSelection(
  scene: SceneRecord,
  selection: SceneSelection,
  primitiveId: string,
  single = false,
): SceneSelection {
  const groupIds = resolvePrimitiveGroupSelection(scene, primitiveId, {
    single,
  });
  const current = primitiveIdsOf(selection);
  const allSelected = groupIds.every((id) => current.includes(id));
  const next = allSelected
    ? current.filter((id) => !groupIds.includes(id))
    : [...new Set([...current, ...groupIds])];
  return selectionFromIds(next, tokenIdsOf(selection));
}

export interface GroupMarqueeModifiers {
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Итог рамки с учётом групп: попавший участник расширяет выделение до всей
 * группы до union/subtract, поэтому Shift добавляет и Alt вычитает группы
 * целиком. Поведение без модификаторов прежнее — рамка заменяет выделение.
 */
export function resolveGroupedMarqueeSelection(
  scene: SceneRecord,
  current: SceneSelection,
  drag: { start: ScenePoint; current: ScenePoint },
  modifiers?: GroupMarqueeModifiers | null,
): SceneSelection {
  const picked = marqueeSelection(
    scene,
    marqueeRect(
      clampMarqueePoint(drag.start, scene.grid),
      clampMarqueePoint(drag.current, scene.grid),
      scene.grid,
    ),
  );
  const expanded = expandSelectionToGroups(scene, picked);
  if (modifiers?.shiftKey) return unionSelection(current, expanded);
  if (modifiers?.altKey) return subtractSelection(current, expanded);
  return expanded;
}
