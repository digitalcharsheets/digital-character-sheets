import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deletePartyScene,
  getPartyScene,
  updatePartyScene,
} from '@/lib/parties';
import type { ScenePortal } from '@/lib/scene';

import { readJson } from '@tests/support';
import { installLayoutTest } from '@tests/support/layout-service';
import { scenePath } from '@tests/support/party-scenes';

/**
 * Компенсация двусторонних ссылок: сцены пишутся раньше `party.json`, и сбой
 * любой записи обязан вернуть уже записанные файлы сцен к исходному виду.
 * Сбой инжектится в прод-функции записи через `vi.mock`, а не ожидается от ФС.
 */

const hook = vi.hoisted(() => ({
  writeCalls: 0,
  failWriteAt: 0,
  failParty: false,
}));

vi.mock('@/lib/parties/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties/store')>();
  return {
    ...actual,
    updateParty: vi.fn(
      async (...args: Parameters<typeof actual.updateParty>) => {
        if (hook.failParty) throw new Error('injected party write failure');
        return actual.updateParty(...args);
      },
    ),
  };
});

vi.mock('@/lib/parties/scenes-store', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/parties/scenes-store')>();
  return {
    ...actual,
    writeSceneFile: vi.fn(
      async (...args: Parameters<typeof actual.writeSceneFile>) => {
        hook.writeCalls += 1;
        if (hook.failWriteAt > 0 && hook.writeCalls === hook.failWriteAt) {
          throw new Error('injected scene write failure');
        }
        return actual.writeSceneFile(...args);
      },
    ),
  };
});

function resetHook() {
  hook.writeCalls = 0;
  hook.failWriteAt = 0;
  hook.failParty = false;
}

// Сброс хука — до setup из installLayoutTest: он создаёт стол через updateParty.
beforeEach(resetHook);
afterEach(resetHook);

async function expectLocationRollback(
  locationId: string,
  files: Array<{ id: string; raw: unknown }>,
): Promise<void> {
  await failWrite(() => t.deleteLocation(locationId), 2, files);
  await failParty(() => t.deleteLocation(locationId), files);
}

/** Откат deleteLocation: сцены целы, `scenesRev` и локация на месте. */
async function expectLocationRollbackResult(
  locationId: string,
  before: Awaited<ReturnType<typeof fresh>>,
  files: Array<{ id: string; raw: unknown }>,
): Promise<void> {
  await expectLocationRollback(locationId, files);
  const after = await fresh();
  expect(after.scenesRev).toBe(before.scenesRev);
  expect(after.locations).toEqual([before.locations[0]]);
}

const t = installLayoutTest();
const { fresh, addChapter, addScene, locatedScenes } = t;
const addLoc = t.addLocation;
const place = t.placeScene;
const patchLoc = t.updateLocation;

function portal(targetSceneId: string, id = 'po_0000000001'): ScenePortal {
  return { id, targetSceneId, x: 2, y: 2, label: 'Выход' };
}

/** Поставить порталы через PATCH; счётчик записей хука сбрасывается. */
async function setPortals(sceneId: string, portals: ScenePortal[]) {
  const current = await getPartyScene(t.party, t.gmUid, sceneId);
  const updated = await updatePartyScene(
    t.party,
    t.gmUid,
    sceneId,
    { portals },
    current.rev,
  );
  resetHook();
  return updated;
}

function rawScenes(...ids: string[]) {
  return ids.map((id) => ({ id, raw: readJson(scenePath(t.party.id, id)) }));
}

function expectFiles(files: Array<{ id: string; raw: unknown }>): void {
  for (const file of files) {
    expect(readJson(scenePath(t.party.id, file.id))).toEqual(file.raw);
  }
}

/** Инъекция сбоя party: отказ, снятие инъекции и сверка файлов сцен. */
async function failParty(
  run: () => Promise<unknown>,
  files: Array<{ id: string; raw: unknown }>,
): Promise<void> {
  hook.failParty = true;
  await expect(run()).rejects.toThrow('injected party write failure');
  hook.failParty = false;
  expectFiles(files);
}

/** Инъекция сбоя N-й записи сцены: отказ, сброс хука и сверка файлов. */
async function failWrite(
  run: () => Promise<unknown>,
  failAt: number,
  files: Array<{ id: string; raw: unknown }>,
): Promise<void> {
  resetHook();
  hook.failWriteAt = failAt;
  await expect(run()).rejects.toThrow('injected scene write failure');
  resetHook();
  expectFiles(files);
}

describe('компенсация записи сцен и party.json', () => {
  it('сбой party после переноса сцены возвращает файл сцены', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена');
    const files = rawScenes(scene.id);
    const before = await fresh();

    await failParty(
      () =>
        place(scene.id, {
          kind: 'location',
          locationId: location.id,
          x: 0,
          y: 0,
        }),
      files,
    );
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0].scenes).toEqual([]);
  });

  it('сбой updateLocation: откат сцен при сбое party и второй записи', async () => {
    const { location, a, b } = await locatedScenes();
    const before = await fresh();
    const files = rawScenes(a.id, b.id);
    const input = { grid: { unit: 'ft', size: 5 }, applyToScenes: true };

    await failParty(() => patchLoc(location.id, input), files);
    // Первая сцена уже записана, вторая падает — первая откатывается.
    await failWrite(() => patchLoc(location.id, input), 2, files);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0]).toEqual(before.locations[0]);
  });

  it('сбой deleteLocation: откат сцен при сбое party и второй записи', async () => {
    const { location, a, b } = await locatedScenes();
    const before = await fresh();
    const files = rawScenes(a.id, b.id);

    await expectLocationRollbackResult(location.id, before, files);
  });
});

describe('компенсация очистки порталов', () => {
  it('перенос сцены с порталами: сбой party или второй записи возвращает обе сцены', async () => {
    const { chapter, a, b } = await locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, 'po_0000000002')]);
    const before = await fresh();
    const files = rawScenes(a.id, b.id);
    const target = { kind: 'chapter', chapterId: chapter.id };

    await failParty(() => place(a.id, target), files);
    // Первая сцена (перемещаемая) записана, вторая (очистка входящего
    // портала) падает — первая откатывается.
    await failWrite(() => place(a.id, target), 2, files);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0]).toEqual(before.locations[0]);

    // Без сбоя перенос проходит и снимает порталы с обеих сцен.
    const moved = await place(a.id, target);
    expect(moved.scene.portals).toBeUndefined();
    expect(
      (await getPartyScene(t.party, t.gmUid, b.id)).portals,
    ).toBeUndefined();
  });

  it('deletePartyScene: сбой party/записи возвращает и удалённую сцену, и очищенную', async () => {
    const { a, b } = await locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, 'po_0000000002')]);
    const before = await fresh();
    const files = rawScenes(a.id, b.id);

    await failParty(() => deletePartyScene(t.party, t.gmUid, b.id), files);
    await failWrite(() => deletePartyScene(t.party, t.gmUid, b.id), 1, files);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0]).toEqual(before.locations[0]);

    // Успешное удаление: b исчезает, у a снимается входящий портал.
    await deletePartyScene(t.party, t.gmUid, b.id);
    expect(
      (await getPartyScene(t.party, t.gmUid, a.id)).portals,
    ).toBeUndefined();
    expect((await fresh()).locations[0].scenes).toHaveLength(1);
  });

  it('deleteLocation с порталами: сбой party или второй записи откатывает сцены', async () => {
    const { location, a, b } = await locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, 'po_0000000002')]);
    const before = await fresh();
    const files = rawScenes(a.id, b.id);

    await expectLocationRollbackResult(location.id, before, files);
  });
});
