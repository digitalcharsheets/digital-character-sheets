import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as activeScenePut } from '@/app/api/parties/[id]/active-scene/route';
import {
  DELETE as sceneDelete,
  PATCH as scenePatch,
} from '@/app/api/parties/[id]/scenes/[sceneId]/route';
import { PUT as scenesOrderPut } from '@/app/api/parties/[id]/scenes/order/route';
import {
  GET as scenesGet,
  POST as scenesPost,
} from '@/app/api/parties/[id]/scenes/route';
import { getPartyFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * HTTP-контракт `scenesRev`: контентный PATCH сцены не двигает ревизию
 * раскладки и не пишет `party.json`; структурные операции двигают.
 */

let dataDir: string;
let gmCookie: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('scenes-revision');
  gmCookie = setup.gmCookie;
  party = setup.party;
});

afterEach(() => {
  removeDir(dataDir);
});

async function createScene(name: string): Promise<string> {
  const response = await scenesPost(
    json({ name }, { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(201);
  return (await response.json()).scene.id as string;
}

async function listScenes(): Promise<{ scenesRev: number; scenes: unknown[] }> {
  const response = await scenesGet(
    req(partyUrl(party.id, '/scenes'), 'GET', { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(200);
  return response.json();
}

describe('/api/parties/[id]/scenes/{sceneId}: scenesRev', () => {
  it('контентный PATCH не двигает scenesRev и не переписывает party.json', async () => {
    const sceneId = await createScene('Мост');
    const rawParty = fs.readFileSync(getPartyFile(party.id)!, 'utf8');
    const before = await listScenes();
    expect(before.scenesRev).toBe(1);

    const patched = await scenePatch(
      jsonRequest(
        partyUrl(party.id, `/scenes/${sceneId}`),
        'PATCH',
        {
          name: 'Мост (вечер)',
          tokens: [
            {
              id: 'tk_0123456789',
              kind: 'enemy',
              label: 'Гоблин',
              x: 2,
              y: 2,
              size: 1,
              visible: true,
              showHp: false,
            },
          ],
        },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      sceneParams(party.id, sceneId),
    );
    expect(patched.status).toBe(200);
    expect((await patched.json()).scene).toMatchObject({
      name: 'Мост (вечер)',
      rev: 2,
    });

    const after = await listScenes();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.scenes[0]).toMatchObject({
      id: sceneId,
      name: 'Мост (вечер)',
      rev: 2,
    });
    expect(fs.readFileSync(getPartyFile(party.id)!, 'utf8')).toBe(rawParty);
  });

  it('создание, активная сцена, порядок и удаление двигают scenesRev', async () => {
    const first = await createScene('Мост');
    const second = await createScene('Лагерь');
    expect((await listScenes()).scenesRev).toBe(2);

    const active = await activeScenePut(
      jsonRequest(
        partyUrl(party.id, '/active-scene'),
        'PUT',
        { sceneId: second },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(active.status).toBe(200);
    expect((await active.json()).scenesRev).toBe(3);

    const ordered = await scenesOrderPut(
      jsonRequest(
        partyUrl(party.id, '/scenes/order'),
        'PUT',
        { ids: [second, first] },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(ordered.status).toBe(200);
    expect((await ordered.json()).scenesRev).toBe(4);

    const removed = await sceneDelete(
      req(partyUrl(party.id, `/scenes/${second}`), 'DELETE', {
        cookie: gmCookie,
      }),
      sceneParams(party.id, second),
    );
    expect(removed.status).toBe(200);
    expect(await removed.json()).toMatchObject({
      activeSceneId: first,
      scenesRev: 5,
    });
  });
});
