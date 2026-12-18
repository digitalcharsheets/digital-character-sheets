import type { SceneRecord, SceneSummaryView } from '@/lib/scene';

import type { SceneListData } from './scene-client';

/**
 * ─── LANDMARK: SCENE LIST UPDATE ──────────────────────────────────────────
 * Обновление сводки сцены в списке после успешного PATCH: имя, сетка, фон,
 * ревизия и счётчики. Один помощник на редактор и экран ведения, чтобы
 * карточка/список не расходились с сохранённой сценой.
 */
export function sceneSummaryFromRecord(
  existing: SceneSummaryView,
  saved: SceneRecord,
): SceneSummaryView {
  return {
    ...existing,
    name: saved.name,
    grid: saved.grid,
    background: saved.background,
    texture: saved.texture,
    rev: saved.rev,
    updatedAt: saved.updatedAt,
    primitiveCount: saved.primitives.length,
    tokenCount: saved.tokens.length,
    visibleTokenCount: saved.tokens.filter((token) => token.visible).length,
    visibleToPlayers: saved.visibleToPlayers,
  };
}

/** Заменить сводку сохранённой сцены в списке, остальные не трогая. */
export function applySavedSceneToList(
  list: SceneListData,
  saved: SceneRecord,
): SceneListData {
  return {
    ...list,
    scenes: list.scenes.map((item) =>
      item.id === saved.id ? sceneSummaryFromRecord(item, saved) : item,
    ),
  };
}
