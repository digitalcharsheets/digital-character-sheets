import { describe, expect, it } from 'vitest';

import {
  addInitiativeEntry,
  addToken,
  advanceInitiative,
  enableSceneInitiative,
  initiativeEntries,
  makeToken,
  removeInitiativeEntry,
  resetInitiativeRound,
  setInitiativeRound,
  setInitiativeTurn,
  updateInitiativeEntry,
} from '@/lib/parties/scene-edit';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('инициатива сцены', () => {
  function initiativeScene() {
    const visible = makeToken(
      GRID,
      { x: 2, y: 2 },
      {
        label: 'Видимый',
        visible: true,
      },
    );
    const hidden = makeToken(
      GRID,
      { x: 5, y: 5 },
      {
        label: 'Скрытый',
        visible: false,
      },
    );
    return addToken(addToken(scene(), visible), hidden);
  }

  it('включает трекер по видимым токенам и сохраняет значения при выключении', () => {
    const source = initiativeScene();
    const enabled = enableSceneInitiative(source, true);
    expect(enabled.initiative?.enabled).toBe(true);
    expect(enabled.initiative?.entries).toHaveLength(1);
    expect(enabled.initiative?.turnTokenId).toBe(
      enabled.initiative?.entries[0]?.tokenId,
    );

    const withHidden = addInitiativeEntry(
      enabled,
      source.tokens.find((token) => !token.visible)!.id,
    );
    expect(withHidden.initiative?.entries).toHaveLength(2);
    const disabled = enableSceneInitiative(withHidden, false);
    expect(disabled.initiative?.enabled).toBe(false);
    expect(disabled.initiative?.entries).toHaveLength(2);
  });

  it('сортирует, шагает по ходам и ведёт раунд', () => {
    const source = initiativeScene();
    const visibleId = source.tokens[0].id;
    const hiddenId = source.tokens[1].id;
    let next = enableSceneInitiative(source, true);
    next = addInitiativeEntry(next, hiddenId);
    next = updateInitiativeEntry(next, visibleId, 21);
    next = updateInitiativeEntry(next, hiddenId, 2);
    expect(initiativeEntries(next).map((entry) => entry.value)).toEqual([
      21, 2,
    ]);

    next = setInitiativeTurn(next, visibleId);
    expect(advanceInitiative(next, 1).initiative?.turnTokenId).toBe(hiddenId);
    const wrapped = advanceInitiative(setInitiativeTurn(next, hiddenId), 1);
    expect(wrapped.initiative?.turnTokenId).toBe(visibleId);
    expect(wrapped.initiative?.round).toBe(2);

    const back = advanceInitiative(
      { ...next, initiative: { ...next.initiative!, round: 3 } },
      -1,
    );
    expect(back.initiative?.turnTokenId).toBe(hiddenId);
    expect(back.initiative?.round).toBe(2);

    expect(
      advanceInitiative(setInitiativeTurn(next, visibleId), -1).initiative
        ?.round,
    ).toBe(1);
    expect(resetInitiativeRound(next).initiative?.round).toBe(1);
    expect(setInitiativeRound(next, 42).initiative?.round).toBe(42);
  });

  it('убирает участника и сбрасывает текущий ход', () => {
    const source = enableSceneInitiative(initiativeScene(), true);
    const tokenId = source.tokens[0].id;
    const current = setInitiativeTurn(source, tokenId);
    const removed = removeInitiativeEntry(current, tokenId);
    expect(removed.initiative?.entries).toHaveLength(0);
    expect(removed.initiative?.turnTokenId).toBeNull();
    expect(advanceInitiative(removed, 1).initiative?.turnTokenId).toBeNull();
  });
});
