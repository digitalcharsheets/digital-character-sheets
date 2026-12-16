import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as chapterDelete,
  PATCH as chapterPatch,
} from '@/app/api/parties/[id]/chapters/[chapterId]/route';
import { PUT as chaptersOrderPut } from '@/app/api/parties/[id]/chapters/order/route';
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

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest, req } from '@tests/support/http';
import { partyUrl, setupParty } from '@tests/support/party-http';

/**
 * HTTP-контракт библиотеки LOCATIONS: главы, локации и расстановка сцен.
 * Сервисные инварианты покрыты `tests/unit/parties/layout-service*`, здесь —
 * тонкий слой роутов: сессия/роль, `If-Match: <scenesRev>`, форма ответа и
 * согласованность `GET /scenes` с раскладкой.
 */

let dataDir: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];
let gmCookie: string;
let playerCookie: string;
let rev = 0;

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('layout');
  party = setup.party;
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;
  rev = 0;
});

afterEach(() => {
  removeDir(dataDir);
});

const idParams = () => ({ params: Promise.resolve({ id: party.id }) });
const chapterParams = (chapterId: string) => ({
  params: Promise.resolve({ id: party.id, chapterId }),
});
const locationParams = (locationId: string) => ({
  params: Promise.resolve({ id: party.id, locationId }),
});
const sceneParams = (sceneId: string) => ({
  params: Promise.resolve({ id: party.id, sceneId }),
});

function headers(cookie = gmCookie, expected = rev) {
  return { cookie, 'If-Match': `"${expected}"` };
}

async function createChapter(name: string) {
  const response = await chapterPost(
    jsonRequest(partyUrl(party.id, '/chapters'), 'POST', { name }, headers()),
    idParams(),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  rev = body.scenesRev;
  return body.chapter as { id: string; name: string; order: number };
}

async function createLocation(
  chapterId: string,
  name: string,
  extra: Record<string, unknown> = {},
) {
  const response = await locationPost(
    jsonRequest(
      partyUrl(party.id, '/locations'),
      'POST',
      { chapterId, name, ...extra },
      headers(),
    ),
    idParams(),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  rev = body.scenesRev;
  return body.location as { id: string; scenes: unknown[] };
}

async function createScene(name: string) {
  const response = await scenePost(
    jsonRequest(
      partyUrl(party.id, '/scenes'),
      'POST',
      { name },
      {
        cookie: gmCookie,
      },
    ),
    idParams(),
  );
  expect(response.status).toBe(201);
  const body = await response.json();
  // POST сцены меняет scenesRev, но не возвращает его: читаем список, чтобы
  // следующий If-Match был точным.
  rev = (await listScenes()).scenesRev;
  return body.scene as { id: string; rev: number };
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
  cookie = gmCookie,
) {
  const response = await placementPut(
    jsonRequest(
      partyUrl(party.id, `/scenes/${sceneId}/placement`),
      'PUT',
      target,
      headers(cookie, expected),
    ),
    sceneParams(sceneId),
  );
  if (response.ok) {
    // Тело ещё понадобится тесту: читаем клон, чтобы не исчерпать поток.
    const body = await response.clone().json();
    rev = body.scenesRev;
  }
  return response;
}

describe('/api/parties/[id]/{chapters,locations,placement}', () => {
  it('требует сессию, GM и If-Match по scenesRev', async () => {
    const anonymous = await chapterPost(
      json({ name: 'Глава' }, { cookie: '' }),
      idParams(),
    );
    expect(anonymous.status).toBe(401);

    const noMatch = await chapterPost(
      json({ name: 'Глава' }, { cookie: gmCookie }),
      idParams(),
    );
    expect(noMatch.status).toBe(428);
    expect(await noMatch.json()).toMatchObject({ reason: 'if_match_required' });

    const byPlayer = await chapterPost(
      jsonRequest(
        partyUrl(party.id, '/chapters'),
        'POST',
        { name: 'Глава' },
        headers(playerCookie),
      ),
      idParams(),
    );
    expect(byPlayer.status).toBe(403);
    expect(await byPlayer.json()).toMatchObject({ reason: 'gm_required' });

    const stale = await chapterPost(
      jsonRequest(
        partyUrl(party.id, '/chapters'),
        'POST',
        { name: 'Глава' },
        headers(gmCookie, 5),
      ),
      idParams(),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      scenesRev: 0,
    });
  });

  it('создаёт, переименовывает, переставляет и удаляет пустую главу', async () => {
    const first = await createChapter('Акт I');
    const second = await createChapter('Акт II');
    expect(first.order).toBe(0);
    expect(second.order).toBe(1);

    const body = await listScenes();
    expect(body.scenesRev).toBe(2);
    expect(body.chapters.map((item: { name: string }) => item.name)).toEqual([
      'Акт I',
      'Акт II',
    ]);
    expect(body.locations).toEqual([]);

    const renamed = await chapterPatch(
      jsonRequest(
        partyUrl(party.id, `/chapters/${first.id}`),
        'PATCH',
        { name: 'Пролог' },
        headers(),
      ),
      chapterParams(first.id),
    );
    expect(renamed.status).toBe(200);
    const renamedBody = await renamed.json();
    rev = renamedBody.scenesRev;
    expect(renamedBody.chapter.name).toBe('Пролог');

    const ordered = await chaptersOrderPut(
      jsonRequest(
        partyUrl(party.id, '/chapters/order'),
        'PUT',
        { ids: [second.id, first.id] },
        headers(),
      ),
      idParams(),
    );
    expect(ordered.status).toBe(200);
    const orderedBody = await ordered.json();
    rev = orderedBody.scenesRev;
    expect(orderedBody.chapters.map((item: { id: string }) => item.id)).toEqual(
      [second.id, first.id],
    );

    const removed = await chapterDelete(
      req(partyUrl(party.id, `/chapters/${first.id}`), 'DELETE', headers()),
      chapterParams(first.id),
    );
    expect(removed.status).toBe(200);
    rev = (await removed.json()).scenesRev;

    const scene = await createScene('Мост');
    const placed = await place(scene.id, {
      kind: 'chapter',
      chapterId: second.id,
    });
    expect(placed.status).toBe(200);
    expect((await placed.json()).scene.chapterId).toBe(second.id);

    const notEmpty = await chapterDelete(
      req(partyUrl(party.id, `/chapters/${second.id}`), 'DELETE', headers()),
      chapterParams(second.id),
    );
    expect(notEmpty.status).toBe(409);
    expect(await notEmpty.json()).toMatchObject({
      reason: 'chapter_not_empty',
      sceneIds: [scene.id],
    });
  });

  it('создаёт локацию, размещает сцены, применяет сетку/фон и удаляет без потери сцен', async () => {
    const chapter = await createChapter('Глава 1');
    const location = await createLocation(chapter.id, 'Гавань', {
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
    });
    const first = await createScene('Причал');
    const second = await createScene('Склад');

    const placed = await place(first.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    expect(placed.status).toBe(200);
    const placedScene = (await placed.json()).scene;
    expect(placedScene).toMatchObject({ locationId: location.id });
    expect(placedScene).not.toHaveProperty('chapterId');

    const overlap = await place(second.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    expect(overlap.status).toBe(409);
    expect(await overlap.json()).toMatchObject({
      reason: 'layout_conflict',
      code: 'placement_overlap',
    });

    const secondPlaced = await place(second.id, {
      kind: 'location',
      locationId: location.id,
      x: 24,
      y: 0,
    });
    expect(secondPlaced.status).toBe(200);

    const list = await listScenes();
    expect(list.chapters).toHaveLength(1);
    expect(list.locations[0]).toMatchObject({
      id: location.id,
      chapterId: chapter.id,
      grid: { unit: 'm', size: 1 },
      scenes: [
        { sceneId: first.id, x: 0, y: 0 },
        { sceneId: second.id, x: 24, y: 0 },
      ],
    });
    const byId = new Map(
      list.scenes.map((item: { id: string }) => [item.id, item]),
    );
    const firstInList = byId.get(first.id) as Record<string, unknown>;
    expect(firstInList).toMatchObject({ locationId: location.id });
    expect(firstInList).not.toHaveProperty('chapterId');

    const conflict = await locationPatch(
      jsonRequest(
        partyUrl(party.id, `/locations/${location.id}`),
        'PATCH',
        { background: 'paper' },
        headers(),
      ),
      locationParams(location.id),
    );
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      reason: 'layout_conflict',
      code: 'background_mismatch',
    });

    const applied = await locationPatch(
      jsonRequest(
        partyUrl(party.id, `/locations/${location.id}`),
        'PATCH',
        { background: 'paper', applyToScenes: true },
        headers(),
      ),
      locationParams(location.id),
    );
    expect(applied.status).toBe(200);
    const appliedBody = await applied.json();
    rev = appliedBody.scenesRev;
    expect(appliedBody.scenes).toHaveLength(2);
    expect(
      appliedBody.scenes.every(
        (scene: { background: string }) => scene.background === 'paper',
      ),
    ).toBe(true);

    const removed = await locationDelete(
      req(partyUrl(party.id, `/locations/${location.id}`), 'DELETE', headers()),
      locationParams(location.id),
    );
    expect(removed.status).toBe(200);
    const removedBody = await removed.json();
    rev = removedBody.scenesRev;
    expect(removedBody.detachedSceneIds).toEqual([first.id, second.id]);

    const after = await listScenes();
    expect(after.locations).toEqual([]);
    for (const scene of after.scenes) {
      expect(scene.chapterId).toBe(chapter.id);
      expect(scene.locationId).toBeUndefined();
    }
  });

  it('отклоняет битый target и возвращает 404 для чужой сцены', async () => {
    const chapter = await createChapter('Глава');
    const scene = await createScene('Мост');
    const bad = await place(scene.id, {
      kind: 'location',
      locationId: 'loc_0000000000',
      x: 0,
      y: 0,
    });
    expect(bad.status).toBe(404);

    const missingScene = await placementPut(
      jsonRequest(
        partyUrl(party.id, '/scenes/sc_0000000000/placement'),
        'PUT',
        { kind: 'chapter', chapterId: chapter.id },
        headers(),
      ),
      sceneParams('sc_0000000000'),
    );
    expect(missingScene.status).toBe(404);

    const detached = await place(scene.id, { kind: 'none' });
    expect(detached.status).toBe(200);
    const body = await listScenes();
    expect(body.scenes[0]).not.toHaveProperty('chapterId');
    expect(body.scenes[0]).not.toHaveProperty('locationId');
  });
});
