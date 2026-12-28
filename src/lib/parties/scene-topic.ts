import type { SceneRecord } from '@/lib/scene';

import { PARTY_TOPICS, sceneTopic } from './topics';

/**
 * Темы правки одной сцены. Скрытая сцена не должна раскрывать себя игрокам
 * через `party.scenes`: для неё остаётся только `scene:<id>` для мастера.
 * Движение токена не меняет счётчики и не дёргает список.
 */
function listSummaryChanged(before: SceneRecord, after: SceneRecord): boolean {
  if (!before.visibleToPlayers && !after.visibleToPlayers) return false;
  if (before.visibleToPlayers !== after.visibleToPlayers) return true;
  const visibleTokenCount = (scene: SceneRecord) =>
    scene.tokens.filter((token) => token.visible).length;
  return (
    before.name !== after.name ||
    JSON.stringify(before.grid) !== JSON.stringify(after.grid) ||
    JSON.stringify(before.background) !== JSON.stringify(after.background) ||
    JSON.stringify(before.texture) !== JSON.stringify(after.texture) ||
    before.primitives.length !== after.primitives.length ||
    before.tokens.length !== after.tokens.length ||
    visibleTokenCount(before) !== visibleTokenCount(after)
  );
}

export interface SceneContentChange {
  topics: string[];
  revisions: Record<string, number>;
}

export function sceneContentChange(
  before: SceneRecord,
  after: SceneRecord,
  fittedLocation: boolean,
): SceneContentChange {
  const topics = [sceneTopic(after.id)];
  if (listSummaryChanged(before, after) || fittedLocation) {
    topics.push(PARTY_TOPICS.scenes);
  }
  return { topics, revisions: { [sceneTopic(after.id)]: after.rev } };
}
