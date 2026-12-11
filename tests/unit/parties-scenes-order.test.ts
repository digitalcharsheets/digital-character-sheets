import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PartyRecordV1 } from '@/lib/parties/record';
import {
  getPartyScene,
  listPartyScenes,
  reorderPartyScenes,
  updatePartyScene,
} from '@/lib/parties/scenes';

import { removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  newSceneParty,
  reloadParty,
} from '@tests/support/party-scenes';

/** Порядок и папки сцен: перетаскивание в списке мастера и группировка. */

let dataDir: string;
let gmUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ gmUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

describe('порядок и папки сцен', () => {
  it('сохраняет порядок перетаскивания и отдаёт его списку', async () => {
    const first = await createScene(party, gmUid, 'A');
    const second = await createScene(first.party, gmUid, 'B');
    const third = await createScene(second.party, gmUid, 'C');

    const reordered = await reorderPartyScenes(
      third.party,
      gmUid,
      [third.scene.id, first.scene.id, second.scene.id],
      { nowMs: Date.parse('2026-06-01T12:00:00.000Z') },
    );
    expect(reordered.scenes.map((scene) => scene.name)).toEqual([
      'C',
      'A',
      'B',
    ]);
    expect(reordered.scenesRev).toBe(third.party.scenesRev + 1);

    const list = await listPartyScenes(
      await reloadParty(third.party.id),
      gmUid,
    );
    expect(list.scenes.map((scene) => scene.name)).toEqual(['C', 'A', 'B']);
  });

  it('хранит папку в сцене и умеет её очищать', async () => {
    const created = await createScene(party, gmUid);
    const withFolder = await updatePartyScene(
      created.party,
      gmUid,
      created.scene.id,
      { folder: '  Глава 1  ' },
      1,
    );
    expect(withFolder.folder).toBe('Глава 1');
    expect(
      (await getPartyScene(created.party, gmUid, created.scene.id)).folder,
    ).toBe('Глава 1');

    const list = await listPartyScenes(
      await reloadParty(created.party.id),
      gmUid,
    );
    expect(list.scenes[0]?.folder).toBe('Глава 1');

    const cleared = await updatePartyScene(
      created.party,
      gmUid,
      created.scene.id,
      { folder: null },
      2,
    );
    expect(cleared.folder).toBeUndefined();
  });

  it('отклоняет чужой/неполный набор id при перестановке', async () => {
    const created = await createScene(party, gmUid);
    await expect(
      reorderPartyScenes(created.party, gmUid, [
        created.scene.id,
        'sc_AAAAAAAAAA',
      ]),
    ).rejects.toMatchObject({ status: 409 });
  });
});
