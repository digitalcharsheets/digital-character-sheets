import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createChapter,
  createLocation,
  getPartyScene,
  listPartyScenes,
  placeScene,
  reorderPartyScenes,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';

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

  it('не хранит folder и не даёт PATCH-ом назначить родителя', async () => {
    const created = await createScene(party, gmUid);
    const patched = await updatePartyScene(
      created.party,
      gmUid,
      created.scene.id,
      { folder: '  Глава 1  ', chapterId: 'ch_0000000001' },
      1,
    );
    expect(patched).not.toHaveProperty('folder');
    expect(patched).not.toHaveProperty('chapterId');
    expect(patched).not.toHaveProperty('locationId');

    const list = await listPartyScenes(
      await reloadParty(created.party.id),
      gmUid,
    );
    expect(list.scenes[0]).not.toHaveProperty('folder');
    expect(list.scenes[0]).not.toHaveProperty('chapterId');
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

  it('не даёт PATCH сцены в локации сломать общую сетку/фон', async () => {
    const chapter = await createChapter(party, gmUid, { name: 'Глава' });
    const location = await createLocation(await reloadParty(party.id), gmUid, {
      chapterId: chapter.chapter.id,
      name: 'Локация',
    });
    const created = await createScene(
      await reloadParty(party.id),
      gmUid,
      'Мост',
    );
    const placed = await placeScene(
      await reloadParty(party.id),
      gmUid,
      created.scene.id,
      { kind: 'location', locationId: location.location.id, x: 0, y: 0 },
    );

    await expect(
      updatePartyScene(
        await reloadParty(party.id),
        gmUid,
        created.scene.id,
        { background: 'paper' },
        placed.scene.rev,
      ),
    ).rejects.toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: { code: 'background_mismatch' },
    });

    const renamed = await updatePartyScene(
      await reloadParty(party.id),
      gmUid,
      created.scene.id,
      { name: 'Мост (новый)' },
      placed.scene.rev,
    );
    expect(renamed.name).toBe('Мост (новый)');
    expect(renamed.background).toBe('stone-dark');
  });
});
