import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  listPartyScenes,
  setPartyActiveScene,
  type PartyRecordV1,
} from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { createScene, newSceneParty } from '@tests/support/party-scenes';

const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/lib/parties/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties/store')>();
  return {
    ...actual,
    readPartyRecord: async (partyId: string) => {
      reads.count += 1;
      return actual.readPartyRecord(partyId);
    },
  };
});

/**
 * `listPartyScenes` берёт `activeSceneId`/`scenesRev` из того же чтения
 * `party.json`, что и раскладка: счётчик `readPartyRecord` = 1, а переданный
 * устаревший снимок стола не влияет на ответ.
 */

let dataDir: string;
let gmUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  reads.count = 0;
  dataDir = useTempDataDir();
  ({ gmUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

describe('listPartyScenes: одно чтение party', () => {
  it('читает party один раз и отдаёт свежие activeSceneId/scenesRev', async () => {
    const first = await createScene(party, gmUid, 'Первая');
    const second = await createScene(first.party, gmUid, 'Вторая');
    const state = await setPartyActiveScene(
      second.party,
      gmUid,
      second.scene.id,
    );

    // `party` — снимок до создания сцен: сервис обязан взять свежую запись.
    reads.count = 0;
    const list = await listPartyScenes(party, gmUid);

    expect(reads.count).toBe(1);
    expect(list.scenesRev).toBe(state.scenesRev);
    expect(list.activeSceneId).toBe(second.scene.id);
    expect(list.scenes.map((item) => item.id)).toEqual([
      first.scene.id,
      second.scene.id,
    ]);
    expect(list.scenes.map((item) => item.active)).toEqual([false, true]);
  });

  it('снятая активная сцена приходит как null из того же чтения', async () => {
    const created = await createScene(party, gmUid);
    const cleared = await setPartyActiveScene(created.party, gmUid, null);

    reads.count = 0;
    const list = await listPartyScenes(party, gmUid);

    expect(reads.count).toBe(1);
    expect(list.scenesRev).toBe(cleared.scenesRev);
    expect(list.activeSceneId).toBeNull();
    expect(list.scenes[0].active).toBe(false);
  });
});
