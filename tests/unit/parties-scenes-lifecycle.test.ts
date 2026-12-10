import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getPartyScenesDir, getQuarantineDir } from '@/lib/data-dir';
import type { PartyRecordV1 } from '@/lib/parties/record';
import {
  createPartyScene,
  deletePartyScene,
  getPartyScene,
  listPartyScenes,
  setPartyActiveScene,
  updatePartyScene,
} from '@/lib/parties/scenes';
import { updateParty } from '@/lib/parties/store';

import { readJson, removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  expectSceneError,
  newSceneParty,
  reloadParty,
  scenePath,
} from '@tests/support/party-scenes';

/**
 * Жизненный цикл сцены: rev/If-Match, активная, удаление, доступ, архив и
 * карантин битого файла. Модель и лимиты — в `parties-scenes.test.ts`.
 */

const NOW = Date.parse('2026-06-01T12:00:00.000Z');

let dataDir: string;
let gmUid: string;
let playerUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ gmUid, playerUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

describe('сцена: rev, активная и удаление', () => {
  it('сверяет If-Match и отдаёт актуальный rev', async () => {
    const { scene } = await createScene(party, gmUid);
    const updated = await updatePartyScene(
      party,
      gmUid,
      scene.id,
      { name: 'Мост (вечер)' },
      1,
    );
    expect(updated.rev).toBe(2);
    const error = await expectSceneError(
      updatePartyScene(party, gmUid, scene.id, { name: 'Старое' }, 1),
    );
    expect(error.status).toBe(409);
    expect(error.reason).toBe('rev_mismatch');
    expect(error.extra).toEqual({ rev: 2 });

    const fresh = await reloadParty(party.id);
    expect(fresh.scenesRev).toBe(2);
    expect(fresh.rev).toBe(party.rev);
  });

  it('переключает активную сцену и двигает scenesRev', async () => {
    await createScene(party, gmUid, 'Мост');
    const { scene: second, party: fresh } = await createScene(
      party,
      gmUid,
      'Лагерь',
    );

    const state = await setPartyActiveScene(fresh, gmUid, second.id);
    expect(state).toMatchObject({ activeSceneId: second.id });
    expect(state.scenesRev).toBe(fresh.scenesRev + 1);
    expect((await reloadParty(party.id)).activeSceneId).toBe(second.id);

    const cleared = await setPartyActiveScene(fresh, gmUid, null);
    expect(cleared.activeSceneId).toBeNull();
    expect((await reloadParty(party.id)).activeSceneId).toBeUndefined();

    const missing = await expectSceneError(
      setPartyActiveScene(fresh, gmUid, 'sc_0000000000'),
    );
    expect(missing.status).toBe(404);
  });

  it('удаляет сцену и передаёт экран соседней', async () => {
    const first = await createScene(party, gmUid, 'Мост');
    const second = await createScene(first.party, gmUid, 'Лагерь');
    expect((await reloadParty(party.id)).activeSceneId).toBe(first.scene.id);

    const state = await deletePartyScene(party, gmUid, first.scene.id);
    expect(state.activeSceneId).toBe(second.scene.id);
    expect(fs.existsSync(scenePath(party.id, first.scene.id))).toBe(false);

    const only = await deletePartyScene(party, gmUid, second.scene.id);
    expect(only.activeSceneId).toBeNull();
    expect((await reloadParty(party.id)).activeSceneId).toBeUndefined();
    expect((await listPartyScenes(party, gmUid)).scenes).toEqual([]);
  });
});

describe('сцена: доступ, архив и карантин', () => {
  it('игрок не читает и не правит сцены', async () => {
    const { scene } = await createScene(party, gmUid);
    const actions = [
      () => listPartyScenes(party, playerUid),
      () => getPartyScene(party, playerUid, scene.id),
      () => createPartyScene(party, playerUid, { name: 'Своя' }),
      () => updatePartyScene(party, playerUid, scene.id, { name: 'И' }, 1),
      () => deletePartyScene(party, playerUid, scene.id),
      () => setPartyActiveScene(party, playerUid, scene.id),
    ];
    for (const action of actions) {
      expect((await expectSceneError(action())).reason).toBe('gm_required');
    }
  });

  it('архивный стол читается, но не правится', async () => {
    const { scene } = await createScene(party, gmUid);
    await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: new Date(NOW).toISOString(),
    }));
    const archived = await reloadParty(party.id);

    expect((await listPartyScenes(archived, gmUid)).scenes).toHaveLength(1);
    expect((await getPartyScene(archived, gmUid, scene.id)).id).toBe(scene.id);
    const actions = [
      () => createPartyScene(archived, gmUid, { name: 'Новая' }),
      () => updatePartyScene(archived, gmUid, scene.id, { name: 'И' }, 1),
      () => deletePartyScene(archived, gmUid, scene.id),
      () => setPartyActiveScene(archived, gmUid, null),
    ];
    for (const action of actions) {
      const error = await expectSceneError(action());
      expect(error.status).toBe(403);
      expect(error.reason).toBe('party_archived');
    }
  });

  it('битый файл уходит в карантин и пропускается в списке', async () => {
    const { scene: good } = await createScene(party, gmUid, 'Мост');
    const badId = 'sc_0123456789';
    const badPath = scenePath(party.id, badId);
    fs.mkdirSync(getPartyScenesDir(party.id)!, { recursive: true });
    fs.writeFileSync(badPath, '{"v":1,"id":"sc_0123456789"}');

    const list = await listPartyScenes(party, gmUid);
    expect(list.scenes.map((item) => item.id)).toEqual([good.id]);
    const quarantined = fs.readdirSync(getQuarantineDir('parties'));
    expect(
      quarantined.some((name) => name.startsWith(`${party.id}-${badId}`)),
    ).toBe(true);
    expect(fs.existsSync(badPath)).toBe(true);
  });

  it('файл более новой версии не карантинится и не перезаписывается', async () => {
    const futureId = 'sc_0123456789';
    const futurePath = scenePath(party.id, futureId);
    fs.mkdirSync(getPartyScenesDir(party.id)!, { recursive: true });
    const raw = JSON.stringify({ v: 2, id: futureId, name: 'Будущее' });
    fs.writeFileSync(futurePath, raw);

    expect((await listPartyScenes(party, gmUid)).scenes).toEqual([]);
    expect(fs.readFileSync(futurePath, 'utf8')).toBe(raw);
    const quarantine = fs.existsSync(getQuarantineDir('parties'))
      ? fs.readdirSync(getQuarantineDir('parties'))
      : [];
    expect(quarantine.some((name) => name.includes(futureId))).toBe(false);
  });

  it('оставляет сцену читаемой, если участник токена вышел из стола', async () => {
    const { scene } = await createScene(party, gmUid);
    const stored = readJson(scenePath(party.id, scene.id));
    stored.rev += 1;
    stored.tokens = [
      {
        id: 'tk_0123456789',
        kind: 'pc',
        memberId: 'm_0123456789',
        label: 'Кай',
        x: 1,
        y: 1,
        size: 1,
        visible: true,
        showHp: true,
      },
    ];
    fs.writeFileSync(scenePath(party.id, scene.id), JSON.stringify(stored));

    const read = await getPartyScene(party, gmUid, scene.id);
    expect(read.tokens).toHaveLength(1);
    // Связь с участником больше не подтверждена: токен остаётся, ссылка нет.
    expect(read.tokens[0]).toMatchObject({ kind: 'pc', label: 'Кай' });
    expect(read.tokens[0].memberId).toBeUndefined();
  });
});
