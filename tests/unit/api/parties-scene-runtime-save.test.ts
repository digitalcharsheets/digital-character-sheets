import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GET as sceneGet,
  PATCH as scenePatch,
} from '@/app/api/parties/[id]/scenes/[sceneId]/route';
import { POST as scenesPost } from '@/app/api/parties/[id]/scenes/route';
import { SCENE_SAVE_HEADER, SCENE_SAVE_RUNTIME } from '@/lib/scene';
import { getPartySceneFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest } from '@tests/support/http';
import {
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * Явный runtime-признак сохранения ведения: он меняет только политику
 * `.bak` сцены. Права, `If-Match`, строгая проверка тела и квота остаются
 * прежними, а без заголовка обновление `.bak` не меняется.
 */
let dataDir: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];
let gmCookie: string;
let playerCookie: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ party, gmCookie, playerCookie } = await setupParty('scene-runtime'));
});

afterEach(() => {
  removeDir(dataDir);
});

async function newScene(name = 'Мост через каньон'): Promise<string> {
  const response = await scenesPost(
    json({ name }, { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  return body.scene.id as string;
}

function sceneUrl(sceneId: string): string {
  return partyUrl(party.id, `/scenes/${sceneId}`);
}

function patchScene(
  sceneId: string,
  body: unknown,
  headers: Record<string, string>,
) {
  return scenePatch(
    jsonRequest(sceneUrl(sceneId), 'PATCH', body, headers),
    sceneParams(party.id, sceneId),
  );
}

function sceneFile(sceneId: string): string {
  const file = getPartySceneFile(party.id, sceneId);
  if (!file) throw new Error('unexpected scene id');
  return file;
}

describe('X-DCS-Scene-Save: runtime', () => {
  it('обычный PATCH обновляет .bak, runtime-сохранение — нет', async () => {
    const sceneId = await newScene();
    const file = sceneFile(sceneId);
    const bak = `${file}.bak`;
    expect(fs.existsSync(bak)).toBe(false);

    const authorPatch = await patchScene(
      sceneId,
      { name: 'Мост (автор)' },
      { cookie: gmCookie, 'if-match': '"1"' },
    );
    expect(authorPatch.status).toBe(200);
    expect(fs.existsSync(bak)).toBe(true);
    const authorBak = fs.readFileSync(bak, 'utf8');
    expect(JSON.parse(authorBak)).toMatchObject({
      rev: 1,
      name: 'Мост через каньон',
    });

    const runtimePatch = await patchScene(
      sceneId,
      { tokens: [] },
      {
        cookie: gmCookie,
        'if-match': '"2"',
        [SCENE_SAVE_HEADER]: SCENE_SAVE_RUNTIME,
      },
    );
    expect(runtimePatch.status).toBe(200);
    expect(fs.readFileSync(bak, 'utf8')).toBe(authorBak);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      rev: 3,
      name: 'Мост (автор)',
    });

    const secondAuthorPatch = await patchScene(
      sceneId,
      { name: 'Мост (автор 2)' },
      { cookie: gmCookie, 'if-match': '"3"' },
    );
    expect(secondAuthorPatch.status).toBe(200);
    expect(JSON.parse(fs.readFileSync(bak, 'utf8'))).toMatchObject({
      rev: 3,
      name: 'Мост (автор)',
    });
  });

  it('другое значение заголовка не отключает .bak', async () => {
    const sceneId = await newScene();
    const file = sceneFile(sceneId);

    const response = await patchScene(
      sceneId,
      { name: 'Мост' },
      {
        cookie: gmCookie,
        'if-match': '"1"',
        [SCENE_SAVE_HEADER]: 'author',
      },
    );
    expect(response.status).toBe(200);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
  });

  it('runtime-заголовок не меняет права, If-Match и проверку тела', async () => {
    const sceneId = await newScene();
    const file = sceneFile(sceneId);
    const before = fs.readFileSync(file, 'utf8');
    const runtime = { [SCENE_SAVE_HEADER]: SCENE_SAVE_RUNTIME };

    const asPlayer = await patchScene(
      sceneId,
      { tokens: [] },
      { cookie: playerCookie, 'if-match': '"1"', ...runtime },
    );
    expect(asPlayer.status).toBe(403);

    const stale = await patchScene(
      sceneId,
      { tokens: [] },
      { cookie: gmCookie, 'if-match': '"99"', ...runtime },
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ reason: 'rev_mismatch' });

    const invalid = await patchScene(
      sceneId,
      { name: 'x'.repeat(81) },
      { cookie: gmCookie, 'if-match': '"1"', ...runtime },
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ reason: 'invalid_payload' });

    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    const read = await sceneGet(
      new Request(sceneUrl(sceneId), {
        headers: { cookie: gmCookie },
      }),
      sceneParams(party.id, sceneId),
    );
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      scene: { rev: 1, name: 'Мост через каньон' },
    });
  });
});
