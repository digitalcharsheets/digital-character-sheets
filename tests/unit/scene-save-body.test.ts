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

  it('не отправляет memberId у NPC/врага — сервер такой PATCH отклонит', () => {
    const scene = makeTestScene({
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'enemy',
          memberId: 'm_abcdefghijklmnop',
          characterId: 'ch_enemy123',
          label: 'Митраторг',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    });
    const body = sceneSaveBody(scene);
    expect(body.tokens[0]).not.toHaveProperty('memberId');
    expect(body.tokens[0]).toMatchObject({ characterId: 'ch_enemy123' });
  });

  it('не выдумывает инициативу, если её нет', () => {
    expect(sceneSaveBody(makeTestScene())).not.toHaveProperty('initiative');
  });
});
