import { describe, expect, it } from 'vitest';

import {
  addInitiativeEntry,
  addToken,
  enableSceneInitiative,
  makeToken,
  normalizeSceneRecord,
  removeToken,
  removeTokens,
  setInitiativeTurn,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Удаление токена не должно оставлять инициативу со ссылкой на него: сервер
 * валидирует сцену целиком, и PATCH падал с 400 «unknown token» до того, как
 * мастер успевал сохранить бой. Здесь — регрессия.
 */
function combatScene() {
  const first = makeToken(GRID, { x: 2, y: 2 }, { label: 'A' });
  const second = makeToken(GRID, { x: 5, y: 5 }, { label: 'B' });
  const withTokens = addToken(addToken(scene(), first), second);
  const enabled = enableSceneInitiative(withTokens, true);
  return { scene: enabled, first, second };
}

describe('удаление токенов и инициатива', () => {
  it('убирает строку и текущий ход удалённого токена', () => {
    const { scene: combat, first, second } = combatScene();
    const withTurn = setInitiativeTurn(combat, first.id);
    expect(withTurn.initiative?.entries).toHaveLength(2);
    expect(withTurn.initiative?.turnTokenId).toBe(first.id);

    const removed = removeToken(withTurn, first.id);
    expect(removed.tokens.map((token) => token.id)).toEqual([second.id]);
    expect(removed.initiative?.entries.map((entry) => entry.tokenId)).toEqual([
      second.id,
    ]);
    expect(removed.initiative?.turnTokenId).toBeNull();
    // Главное: сцена снова проходит строгий разбор, который делает PATCH.
    expect(normalizeSceneRecord(removed)).not.toBeNull();
  });

  it('чистит инициативу при удалении нескольких токенов', () => {
    const { scene: combat, first, second } = combatScene();
    const removed = removeTokens(combat, [first.id, second.id]);
    expect(removed.tokens).toHaveLength(0);
    expect(removed.initiative?.entries).toEqual([]);
    expect(removed.initiative?.turnTokenId).toBeNull();
    expect(normalizeSceneRecord(removed)).not.toBeNull();
  });

  it('старое поведение (токены без чистки) действительно ломало сохранение', () => {
    const { scene: combat, first } = combatScene();
    const stale = {
      ...combat,
      tokens: combat.tokens.filter((token) => token.id !== first.id),
    };
    expect(normalizeSceneRecord(stale)).toBeNull();
    // Явное удаление записи инициативы (как в TurnsPanel) — другой путь.
    const explicit = addInitiativeEntry(combat, first.id);
    expect(normalizeSceneRecord(explicit)).not.toBeNull();
  });
});
