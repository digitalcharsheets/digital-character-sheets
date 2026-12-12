import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { parsePortableTable, toPortableTable } from '@/lib/portable-table';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Сцены в переносимом столе: без `memberId`, с порядком активной сцены и
 * полным round-trip через парсер 4.1.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

async function source(
  scenes: ReturnType<typeof makeTestScene>[],
  activeSceneId?: string,
) {
  const party = await createPartyWithPlayer({ playerUid: newUid() });
  const withActive: PartyRecordV1 =
    activeSceneId === undefined
      ? party
      : {
          ...party,
          activeSceneId,
        };
  return {
    party: withActive,
    ownerUid: withActive.ownerUid,
    notes: [],
    shared: [],
    journal: [],
    scenes,
  };
}

describe('сцены в переносимом столе', () => {
  it('выгружает сцены без memberId и сохраняет порядок активной', async () => {
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Мост',
      visibleToPlayers: true,
      folder: 'Акт I',
      primitives: [
        {
          id: 'sp_0123456789',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 3 },
          ],
        },
      ],
      tokens: [
        {
          id: 'tk_0123456789',
          kind: 'pc',
          memberId: 'm_0123456789',
          characterId: 'char-a',
          label: 'Кай',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    });
    const table = toPortableTable(await source([scene], scene.id));

    expect(table.activeSceneIndex).toBe(0);
    expect(table.scenes?.[0]).toMatchObject({
      name: 'Мост',
      visibleToPlayers: true,
      folder: 'Акт I',
    });
    expect(table.scenes?.[0].tokens[0]).not.toHaveProperty('memberId');
    expect(table.scenes?.[0].tokens[0]).toHaveProperty('characterId', 'char-a');

    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.table!.scenes).toHaveLength(1);
    expect(parsed.table!.activeSceneIndex).toBe(0);
  });
});
