import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as chapterPost } from '@/app/api/parties/[id]/chapters/route';
import {
  DELETE as locationDelete,
  PATCH as locationPatch,
} from '@/app/api/parties/[id]/locations/[locationId]/route';
import { POST as locationPost } from '@/app/api/parties/[id]/locations/route';
import { PUT as placementPut } from '@/app/api/parties/[id]/scenes/[sceneId]/placement/route';
import {
  POST as scenePost,
  GET as scenesGet,
} from '@/app/api/parties/[id]/scenes/route';
import { SCENE_GRID_PRESETS, type SceneGrid } from '@/lib/scene';

import { removeDir, useTempDataDir } from '@tests/support';
import { jsonRequest, req } from '@tests/support/http';
import { partyUrl, setupParty } from '@tests/support/party-http';

/**
 * HTTP-контракт фиксированного холста локации: `cols`/`rows` в
 * `POST`/`PATCH /locations`, пресеты сцены через `POST /scenes`, проверка
 * «сцена влезает в холст» на placement и ресайзе, а также `GET /scenes`,
 * который отдаёт холст вместе с локациями.
 */

let dataDir: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];
let gmCookie: string;
let rev = 0;

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('canvas');
  party = setup.party;
  gmCookie = setup.gmCookie;
  rev = 0;
});

afterEach(() => {
  removeDir(dataDir);
});

const idParams = () => ({ params: Promise.resolve({ id: party.id }) });
const locationParams = (locationId: string) => ({
  params: Promise.resolve({ id: party.id, locationId }),
});
const sceneParams = (sceneId: string) => ({
  params: Promise.resolve({ id: party.id, sceneId }),
});

function headers(expected = rev) {
  return { cookie: gmCookie, 'If-Match': `"${expected}"` };
}

async function createChapter(name = 'Глава'): Promise<string> {
  const response = await chapterPost(
    jsonRequest(partyUrl(party.id, '/chapters'), 'POST', { name }, headers()),
    idParams(),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  rev = body.scenesRev;
  return body.chapter.id;
}

async function postLocation(
  chapterId: string,
  extra: Record<string, unknown> = {},
) {
  const response = await locationPost(
    jsonRequest(
      partyUrl(party.id, '/locations'),
      'POST',
      { chapterId, name: 'Зал', ...extra },
      headers(),
    ),
    idParams(),
  );
  if (response.ok) rev = (await response.clone().json()).scenesRev;
  return response;
}

async function createScene(name: string, grid: SceneGrid) {
  const response = await scenePost(
    jsonRequest(
      partyUrl(party.id, '/scenes'),
      'POST',
      { name, grid },
      { cookie: gmCookie },
    ),
    idParams(),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  rev = (await listScenes()).scenesRev;
  return body.scene as {
    id: string;
    grid: SceneGrid;
    rev: number;
  };
}

async function listScenes() {
  const response = await scenesGet(
    req(partyUrl(party.id, '/scenes'), 'GET', { cookie: gmCookie }),
    idParams(),
  );
  expect(response.status).toBe(200);
  return response.json();
}

async function place(
  sceneId: string,
  target: Record<string, unknown>,
  expected = rev,
) {
  const response = await placementPut(
    jsonRequest(
      partyUrl(party.id, `/scenes/${sceneId}/placement`),
      'PUT',
      target,
      headers(expected),
    ),
    sceneParams(sceneId),
  );
  if (response.ok) rev = (await response.clone().json()).scenesRev;
  return response;
}

async function patchLocation(
  locationId: string,
  body: Record<string, unknown>,
) {
  const response = await locationPatch(
    jsonRequest(
      partyUrl(party.id, `/locations/${locationId}`),
      'PATCH',
      body,
      headers(),
    ),
    locationParams(locationId),
  );
  if (response.ok) rev = (await response.clone().json()).scenesRev;
  return response;
}

describe('POST/PATCH /api/parties/[id]/locations: холст', () => {
  it('создаёт локацию с дефолтом 48×32 и с пресетом 72×48', async () => {
    const chapterId = await createChapter();
    const defaults = await postLocation(chapterId);
    expect(defaults.status).toBe(201);
    const defaultBody = await defaults.json();
    expect(defaultBody.location).toMatchObject({
      chapterId,
      cols: 48,
      rows: 32,
      grid: { unit: 'm', size: 1 },
    });

    const preset = await postLocation(chapterId, {
      name: 'Большой зал',
      cols: 72,
      rows: 48,
    });
    expect(preset.status).toBe(201);
    expect((await preset.json()).location).toMatchObject({
      cols: 72,
      rows: 48,
    });

    const list = await listScenes();
    expect(
      list.locations.map((item: { cols: number; rows: number }) => [
        item.cols,
        item.rows,
      ]),
    ).toEqual([
      [48, 32],
      [72, 48],
    ]);
  });

  it('отклоняет невалидный холст 400 invalid_payload', async () => {
    const chapterId = await createChapter();
    for (const extra of [
      { cols: 7 },
      { rows: 481 },
      { cols: 48.5 },
      { cols: '48' },
      { rows: null },
    ]) {
      const response = await postLocation(chapterId, extra);
      expect(response.status, JSON.stringify(extra)).toBe(400);
      expect(await response.json()).toMatchObject({
        reason: 'invalid_payload',
      });
    }
    const location = (await (await postLocation(chapterId)).json()).location;
    for (const body of [{ cols: 7 }, { rows: 481 }, { cols: '48' }]) {
      const response = await patchLocation(location.id, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toMatchObject({
        reason: 'invalid_payload',
      });
    }
  });

  it('ресайз холста: расширение без applyToScenes, сужение под сцену — 409', async () => {
    const chapterId = await createChapter();
    const location = (await (await postLocation(chapterId)).json()).location;
    const scene = await createScene('Сцена', {
      cols: 24,
      rows: 16,
      unit: 'm',
      size: 1,
    });
    const placed = await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 24,
      y: 16,
    });
    expect(placed.status).toBe(200);

    // Холст 48×32: сцена в (24,16) занимает 24×16 → bbox 48×32.
    const grown = await patchLocation(location.id, { cols: 72, rows: 48 });
    expect(grown.status).toBe(200);
    const grownBody = await grown.json();
    expect(grownBody.location).toMatchObject({ cols: 72, rows: 48 });
    expect(grownBody).not.toHaveProperty('scenes');

    // Сцена заканчивается на 48/32: cols 47 или rows 31 её не вмещают.
    const tooNarrow = await patchLocation(location.id, { cols: 47 });
    expect(tooNarrow.status).toBe(409);
    expect(await tooNarrow.json()).toMatchObject({
      reason: 'layout_conflict',
      code: 'scene_out_of_canvas',
      locationId: location.id,
      sceneId: scene.id,
    });
    const tooShort = await patchLocation(location.id, { rows: 31 });
    expect(tooShort.status).toBe(409);
    expect(await tooShort.json()).toMatchObject({
      reason: 'layout_conflict',
      code: 'scene_out_of_canvas',
    });
    // Ровно по bbox — допустимо; частичный PATCH сохраняет вторую сторону.
    const tight = await patchLocation(location.id, { cols: 48, rows: 32 });
    expect(tight.status).toBe(200);
    expect((await tight.json()).location).toMatchObject({ cols: 48, rows: 32 });
  });
});

describe('POST /scenes: пресеты сцены и холст', () => {
  it('принимает все SCENE_GRID_PRESETS и размещает их в холсте', async () => {
    const chapterId = await createChapter();
    const location = (
      await (
        await postLocation(chapterId, {
          cols: 48,
          rows: 32,
          grid: { unit: 'ft', size: 5 },
        })
      ).json()
    ).location;
    const positions: Array<[number, number]> = [
      [0, 0],
      [24, 0],
      [0, 16],
    ];
    const expected = SCENE_GRID_PRESETS.map((preset) => ({
      cols: preset.cols,
      rows: preset.rows,
      unit: 'ft',
      size: 5,
    }));
    for (const [index, preset] of SCENE_GRID_PRESETS.entries()) {
      const scene = await createScene(`Сцена ${index + 1}`, {
        ...preset,
        unit: 'ft',
        size: 5,
      });
      expect(scene.grid).toMatchObject(preset);
      expect(scene.grid).toEqual(expected[index]);
      const [x, y] = positions[index];
      const response = await place(scene.id, {
        kind: 'location',
        locationId: location.id,
        x,
        y,
      });
      expect(response.status).toBe(200);
    }
    const list = await listScenes();
    expect(list.locations[0].scenes).toHaveLength(3);
  });

  it('24×24 у правого/нижнего края холста 48×32 влезает, за краем — 409', async () => {
    const chapterId = await createChapter();
    const location = (
      await (await postLocation(chapterId, { cols: 48, rows: 32 })).json()
    ).location;
    const scene = await createScene('Арена', {
      cols: 24,
      rows: 24,
      unit: 'm',
      size: 1,
    });
    const outside = await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 25,
      y: 0,
    });
    expect(outside.status).toBe(409);
    expect(await outside.json()).toMatchObject({
      reason: 'layout_conflict',
      code: 'scene_out_of_canvas',
      sceneId: scene.id,
      locationId: location.id,
    });
    const corner = await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 24,
      y: 8,
    });
    expect(corner.status).toBe(200);
    const list = await listScenes();
    expect(list.locations[0].scenes).toEqual([
      { sceneId: scene.id, x: 24, y: 8 },
    ]);
    // Удаление локации по-прежнему освобождает сцены.
    const removed = await locationDelete(
      req(partyUrl(party.id, `/locations/${location.id}`), 'DELETE', headers()),
      locationParams(location.id),
    );
    expect(removed.status).toBe(200);
    expect((await removed.json()).detachedSceneIds).toEqual([scene.id]);
  });
});
