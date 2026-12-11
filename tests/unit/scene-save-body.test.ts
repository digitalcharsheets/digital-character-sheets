import { describe, expect, it } from 'vitest';

import { sceneSaveBody } from '@/lib/parties/scene-save-body';

import { makeTestScene } from '@tests/support/scene-fixtures';

describe('тело сохранения сцены', () => {
  it('включает инициативу, видимость игрокам и остальные поля', () => {
    const scene = makeTestScene({
      visibleToPlayers: true,
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: null,
        entries: [],
      },
    });
    const body = sceneSaveBody(scene);
    expect(body).toMatchObject({
      name: scene.name,
      visibleToPlayers: true,
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: null,
        entries: [],
      },
    });
    expect(body.primitives).toEqual([]);
    expect(body.tokens).toEqual([]);
  });

  it('не выдумывает инициативу, если её нет', () => {
    expect(sceneSaveBody(makeTestScene())).not.toHaveProperty('initiative');
  });
});
