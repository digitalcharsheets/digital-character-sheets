import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildPublicSceneView } from '@/lib/display';
import { newUid } from '@/lib/ids';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Порталы — только ГМ-объект: публичный allowlist-вид сцены (ТВ и вкладка
 * «Сцены» игрока) не содержит `portals`, id портала и id цели. Сцена с
 * порталами при этом отдаётся целиком по видимым токенам.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('buildPublicSceneView: порталы не утекают игрокам', () => {
  it('не отдаёт portals, po_… и targetSceneId, сохраняя видимые токены', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Вход',
      locationId: 'loc_0000000001',
      portals: [
        {
          id: 'po_0000000001',
          targetSceneId: 'sc_BBBBBBBBBB',
          x: 2,
          y: 2,
          label: 'Тайный ход',
        },
      ],
      tokens: [
        {
          id: 'tk_AAAAAAAAAA',
          kind: 'npc',
          label: 'Страж',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: false,
        },
        {
          id: 'tk_BBBBBBBBBB',
          kind: 'enemy',
          label: 'Скрытый',
          x: 3,
          y: 3,
          size: 1,
          visible: false,
          showHp: false,
        },
      ],
    });

    const view = await buildPublicSceneView(party, scene);
    expect(view).toMatchObject({ id: scene.id, name: 'Вход' });
    expect(view.tokens.map((token) => token.id)).toEqual(['tk_AAAAAAAAAA']);

    const json = JSON.stringify(view);
    expect(json).not.toContain('portals');
    expect(json).not.toContain('po_0000000001');
    expect(json).not.toContain('sc_BBBBBBBBBB');
    expect(json).not.toContain('Тайный ход');
    expect(json).not.toContain('locationId');
  });
});
