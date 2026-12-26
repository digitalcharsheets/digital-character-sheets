import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as activeScenePut } from '@/app/api/parties/[id]/active-scene/route';
import {
  DELETE as sceneDelete,
  GET as sceneGet,
  PATCH as scenePatch,
} from '@/app/api/parties/[id]/scenes/[sceneId]/route';
import {
  GET as scenesGet,
  POST as scenesPost,
} from '@/app/api/parties/[id]/scenes/route';
import { readPartyRecord, updateParty } from '@/lib/parties';
import { getPartySceneFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * HTTP-контракт сцен: только мастер, `If-Match`, id из URL проверяется до
 * пути, скрытые токены остаются в ответе мастера (экран собирает display-слой).
 */

let dataDir: string;
let gm: Awaited<ReturnType<typeof setupParty>>['gm'];
let player: Awaited<ReturnType<typeof setupParty>>['player'];
let party: Awaited<ReturnType<typeof setupParty>>['party'];
let gmCookie: string;
let playerCookie: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('scenes');
  gm = setup.gm;
  player = setup.player;
  party = setup.party;
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;
});

afterEach(() => {
  removeDir(dataDir);
});

async function createScene(name = 'Мост через каньон'): Promise<string> {
  const response = await scenesPost(
    json({ name }, { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  expect(body.success).toBe(true);
  expect(body.scene).toMatchObject({ v: 12, texture: 'off' });
  return body.scene.id as string;
}

describe('/api/parties/[id]/scenes', () => {
  it('требует сессию и членство', async () => {
    const anonymous = await scenesGet(
      req(partyUrl(party.id, '/scenes')),
      paramsFor(party.id),
    );
    expect(anonymous.status).toBe(401);

    const foreignParty = 'p_0000000000';
    const foreign = await scenesGet(
      req(partyUrl(foreignParty, '/scenes'), 'GET', { cookie: gmCookie }),
      paramsFor(foreignParty),
    );
    expect(foreign.status).toBe(404);
  });

  it('создаёт сцену мастером и отдаёт список без uid', async () => {
    const gmOnly = await scenesPost(
      json({ name: 'Чужая' }, { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(gmOnly.status).toBe(403);
    expect(await gmOnly.json()).toMatchObject({ reason: 'gm_required' });

    const sceneId = await createScene();
    const list = await scenesGet(
      req(partyUrl(party.id, '/scenes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expect(listBody).toMatchObject({
      success: true,
      activeSceneId: sceneId,
      scenesRev: 1,
    });
    expect(listBody.scenes).toHaveLength(1);
    expect(listBody.scenes[0]).toMatchObject({
      id: sceneId,
      name: 'Мост через каньон',
      active: true,
      texture: 'off',
      primitiveCount: 0,
      tokenCount: 0,
    });
    // В сцене мастера нет аккаунтов: ни uid владельца, ни игрока.
    const serialized = JSON.stringify(listBody);
    expect(serialized).not.toContain(gm.uid);
    expect(serialized).not.toContain(player.uid);

    const file = getPartySceneFile(party.id, sceneId)!;
    expect(fs.existsSync(file)).toBe(true);

    const record = (await readPartyRecord(party.id))!;
    expect(record.activeSceneId).toBe(sceneId);
    expect(record.rev).toBe(party.rev);
  });

  it('валидирует тело и лимиты', async () => {
    for (const payload of [
      {},
      { name: 'x'.repeat(81) },
      { name: 'Сцена', grid: { cols: 99, rows: 16, unit: 'ft', size: 5 } },
      { name: 'Сцена', background: 'neon' },
      { name: 'Сцена', texture: 'neon' },
      { name: 'Сцена', texture: 'OFF' },
    ]) {
      const response = await scenesPost(
        json(payload, { cookie: gmCookie }),
        paramsFor(party.id),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        reason: 'invalid_payload',
      });
    }
  });
});

describe('/api/parties/[id]/scenes/[sceneId]', () => {
  it('читает сцену и проверяет id до файла', async () => {
    const sceneId = await createScene();
    const read = await sceneGet(
      req(partyUrl(party.id, `/scenes/${sceneId}`), 'GET', {
        cookie: gmCookie,
      }),
      sceneParams(party.id, sceneId),
    );
    expect(read.status).toBe(200);
    const readBody = await read.json();
    expect(readBody.scene.id).toBe(sceneId);
    expect(readBody.scene).toMatchObject({ v: 12, texture: 'off' });

    const playerRead = await sceneGet(
      req(partyUrl(party.id, `/scenes/${sceneId}`), 'GET', {
        cookie: playerCookie,
      }),
      sceneParams(party.id, sceneId),
    );
    expect(playerRead.status).toBe(403);

    const traversal = await sceneGet(
      req(partyUrl(party.id, '/scenes/..'), 'GET', { cookie: gmCookie }),
      sceneParams(party.id, '..'),
    );
    expect(traversal.status).toBe(400);
    expect(await traversal.json()).toMatchObject({ reason: 'invalid_id' });
  });

  it('правит по If-Match и отдаёт 409 на устаревшую версию', async () => {
    const sceneId = await createScene();
    const url = partyUrl(party.id, `/scenes/${sceneId}`);

    const withoutMatch = await scenePatch(
      jsonRequest(url, 'PATCH', { name: 'Новая' }, { cookie: gmCookie }),
      sceneParams(party.id, sceneId),
    );
    expect(withoutMatch.status).toBe(428);

    const first = await scenePatch(
      jsonRequest(
        url,
        'PATCH',
        {
          name: 'Мост (вечер)',
          texture: 'soft',
          primitives: [
            {
              id: 'sp_0123456789',
              kind: 'polygon',
              role: 'water',
              opacity: 1,
              points: [
                { x: 0, y: 0 },
                { x: 2, y: 0 },
                { x: 2, y: 1 },
              ],
            },
          ],
        },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      sceneParams(party.id, sceneId),
    );
    expect(first.status).toBe(200);
    const patched = (await first.json()).scene;
    expect(patched).toMatchObject({
      v: 12,
      rev: 2,
      name: 'Мост (вечер)',
      texture: 'soft',
    });
    expect(patched.primitives).toHaveLength(1);

    // Сводка списка обновляется вместе с сохранённой сценой.
    const afterPatch = await scenesGet(
      req(partyUrl(party.id, '/scenes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await afterPatch.json()).scenes[0]).toMatchObject({
      id: sceneId,
      rev: 2,
      texture: 'soft',
    });

    const stale = await scenePatch(
      jsonRequest(
        url,
        'PATCH',
        { name: 'Старое' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      sceneParams(party.id, sceneId),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 2,
    });
  });

  it('принимает в PATCH только v12: тела с v11, v10, v9, v8 и v7 — 400, сцена не меняется', async () => {
    const sceneId = await createScene();
    const url = partyUrl(party.id, `/scenes/${sceneId}`);

    for (const body of [
      { v: 7, name: 'Из v7' },
      { v: 11, name: 'Из v11' },
      { v: 8, name: 'Из v8' },
      { v: 9, name: 'Из v9' },
      { v: 9, texture: 'soft' },
      { v: 10, name: 'Из v10' },
      { v: 10, texture: 'soft' },
      { texture: 'neon' },
    ]) {
      const rejected = await scenePatch(
        jsonRequest(url, 'PATCH', body, {
          cookie: gmCookie,
          'if-match': '"1"',
        }),
        sceneParams(party.id, sceneId),
      );
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toMatchObject({
        reason: 'invalid_payload',
      });
    }

    const unchanged = await sceneGet(
      req(partyUrl(party.id, `/scenes/${sceneId}`), 'GET', {
        cookie: gmCookie,
      }),
      sceneParams(party.id, sceneId),
    );
    expect((await unchanged.json()).scene).toMatchObject({
      v: 12,
      name: 'Мост через каньон',
      rev: 1,
      texture: 'off',
    });

    const accepted = await scenePatch(
      jsonRequest(
        url,
        'PATCH',
        { v: 12, name: 'Из v12', texture: 'strong' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      sceneParams(party.id, sceneId),
    );
    expect(accepted.status).toBe(200);
    expect((await accepted.json()).scene).toMatchObject({
      v: 12,
      name: 'Из v12',
      rev: 2,
      texture: 'strong',
    });
  });

  it('удаляет сцену и отвечает состоянием активной', async () => {
    const sceneId = await createScene();
    const response = await sceneDelete(
      req(partyUrl(party.id, `/scenes/${sceneId}`), 'DELETE', {
        cookie: gmCookie,
      }),
      sceneParams(party.id, sceneId),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      activeSceneId: null,
      scenesRev: 2,
    });
    expect(getPartySceneFile(party.id, sceneId)).toBeTruthy();
  });
});

describe('/api/parties/[id]/active-scene', () => {
  it('переключает активную сцену и снимает выбор', async () => {
    const first = await createScene('Мост');
    const second = await createScene('Лагерь');
    const url = partyUrl(party.id, '/active-scene');

    const switched = await activeScenePut(
      jsonRequest(url, 'PUT', { sceneId: second }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(switched.status).toBe(200);
    expect(await switched.json()).toMatchObject({
      activeSceneId: second,
      scenesRev: 3,
    });

    const cleared = await activeScenePut(
      jsonRequest(url, 'PUT', { sceneId: null }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ activeSceneId: null });

    const missing = await activeScenePut(
      jsonRequest(
        url,
        'PUT',
        { sceneId: 'sc_0000000000' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(missing.status).toBe(404);

    const unknownField = await activeScenePut(
      jsonRequest(url, 'PUT', {}, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(unknownField.status).toBe(400);

    const playerSwitch = await activeScenePut(
      jsonRequest(url, 'PUT', { sceneId: first }, { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(playerSwitch.status).toBe(403);
  });

  it('не принимает вызов на архивном столе', async () => {
    const sceneId = await createScene();
    const { archivedAt } = (await readPartyRecord(party.id))!;
    expect(archivedAt).toBeUndefined();

    // Архивация идёт через store: проверяем только контракт сцен на архиве.
    await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: new Date().toISOString(),
    }));

    const response = await activeScenePut(
      jsonRequest(
        partyUrl(party.id, '/active-scene'),
        'PUT',
        { sceneId },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'party_archived' });
  });
});
