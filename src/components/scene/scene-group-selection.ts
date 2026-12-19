import {
  clampMarqueePoint,
  expandSelectionToGroups,
  expandSelectionToTokenGroups,
  marqueeRect,
  marqueeSelection,
  primitiveIdsOf,
  resolvePrimitiveGroupSelection,
  selectionFromIds,
  subtractSelection,
  tokenGroupMembers,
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
 * групп до union/subtract. Для токенов действует то же правило (стопка
 * перебирает токены, см. `scene-token-stack`); расширение рамки захватывает и
 * примитивы, и токены. Ядро владеет `groupId` и чистыми операциями; здесь
 * только перевод жестов указателя в `SceneSelection`, общий для канваса,
 * контекстного меню и тулбара, и флаги группировки.
 */

export interface GroupSelectionFlags {
  /** Есть ≥2 выбранных объектов одного вида, и это не полный состав группы. */
  canGroup: boolean;
  /** Среди выбранных есть хотя бы один участник группы. */
  canUngroup: boolean;
}

/** Смешанное выделение (примитивы + токены): группы разнородны, отказ. */
export function isMixedSelection(selection: SceneSelection): boolean {
  return (
    primitiveIdsOf(selection).length > 0 && tokenIdsOf(selection).length > 0
  );
}

/**
 * Доступность «Сгруппировать»/«Разгруппировать» для текущего выделения.
 * Группы однородны: смешанный выбор (примитивы + токены) не группируется и
 * не разгруппировывается — вызывающий код показывает подсказку. Для фигур и
 * токенов правило одно: ≥2 выбранных и это не полный состав уже одной группы.
 */
export function groupSelectionFlags(
  scene: SceneRecord,
  selection: SceneSelection,
): GroupSelectionFlags {
  if (isMixedSelection(selection)) {
    return { canGroup: false, canUngroup: false };
  }
  const primitiveIds = new Set(primitiveIdsOf(selection));
  if (primitiveIds.size > 0) {
    const selected = scene.primitives.filter((primitive) =>
      primitiveIds.has(primitive.id),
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
  const tokenIds = new Set(tokenIdsOf(selection));
  const selectedTokens = scene.tokens.filter((token) => tokenIds.has(token.id));
  const canUngroup = selectedTokens.some(
    (token) => token.groupId !== undefined,
  );
  let canGroup = selectedTokens.length >= 2;
  if (canGroup) {
    const firstGroup = selectedTokens[0].groupId;
    const allSameGroup =
      firstGroup !== undefined &&
      selectedTokens.every((token) => token.groupId === firstGroup);
    // Полный состав уже одной токен-группы: повторная группировка — no-op.
    if (
      allSameGroup &&
      tokenGroupMembers(scene, firstGroup).length === selectedTokens.length
    ) {
      canGroup = false;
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
 * целиком. Токены расширяются до своих групп так же, как примитивы.
 * Поведение без модификаторов прежнее — рамка заменяет выделение.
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
  const expanded = expandSelectionToTokenGroups(
    scene,
    expandSelectionToGroups(scene, picked),
  );
  if (modifiers?.shiftKey) return unionSelection(current, expanded);
  if (modifiers?.altKey) return subtractSelection(current, expanded);
  return expanded;
}
