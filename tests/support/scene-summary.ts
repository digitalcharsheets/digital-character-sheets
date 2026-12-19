import type { SceneRecord, SceneSummaryView } from '@/lib/scene';

/**
 * Общий `SceneSummaryView` для in-memory серверов тестов сцен (actions/editor):
 * один набор полей, чтобы harness'ы не дублировали сводку (`dedupe:check`).
 */
export function sceneSummaryOf(
  scene: SceneRecord,
  options: { active: boolean },
): SceneSummaryView {
  return {
    id: scene.id,
    name: scene.name,
    grid: scene.grid,
    background: scene.background,
    texture: scene.texture,
    rev: scene.rev,
    createdAt: scene.createdAt,
    updatedAt: scene.updatedAt,
    primitiveCount: scene.primitives.length,
    tokenCount: scene.tokens.length,
    visibleTokenCount: scene.tokens.filter((token) => token.visible).length,
    active: options.active,
    visibleToPlayers: scene.visibleToPlayers,
    ...(scene.chapterId === undefined ? {} : { chapterId: scene.chapterId }),
    ...(scene.locationId === undefined ? {} : { locationId: scene.locationId }),
  };
}
