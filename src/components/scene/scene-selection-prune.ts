import {
  primitiveIdsOf,
  selectionFromIds,
  tokenIdsOf,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SELECTION PRUNE ──────────────────────────────────────
 * Undo/redo возвращает снимок сцены, в котором может не быть объектов
 * текущего выделения: разрез ножом, булева операция и дублирование заменяют
 * выделенные примитивы новыми id, а откат возвращает старые. Оставлять в
 * выделении несуществующие id нельзя — Delete по такому набору помечал бы
 * сцену изменённой впустую, а инспектор показывал бы фантомное «Выбрано: N».
 * Возвращает исходную ссылку, если все id на месте, чтобы не вызывать лишний
 * рендер.
 */
export function pruneSelectionToScene(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneSelection {
  if (!selection) return selection;
  const primitiveIds = new Set(
    scene.primitives.map((primitive) => primitive.id),
  );
  const tokenIds = new Set(scene.tokens.map((token) => token.id));
  const selectedPrimitives = primitiveIdsOf(selection);
  const selectedTokens = tokenIdsOf(selection);
  const keptPrimitives = selectedPrimitives.filter((id) =>
    primitiveIds.has(id),
  );
  const keptTokens = selectedTokens.filter((id) => tokenIds.has(id));
  if (
    keptPrimitives.length === selectedPrimitives.length &&
    keptTokens.length === selectedTokens.length
  ) {
    return selection;
  }
  return selectionFromIds(keptPrimitives, keptTokens);
}
