import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const t = installLayoutTest();
const { fresh, addChapter, addScene, locatedScenes } = t;
const addLoc = t.addLocation;
const place = t.placeScene;
const patchLoc = t.updateLocation;

describe('компенсация записи сцен и party.json', () => {
  it('сбой party после переноса сцены возвращает файл сцены', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена');
    const raw = readJson(scenePath(t.party.id, scene.id));
    const before = await fresh();

    hook.failParty = true;
    await expect(
      place(scene.id, {
        kind: 'location',
        locationId: location.id,
        x: 0,
        y: 0,
      }),
    ).rejects.toThrow('injected party write failure');
    hook.failParty = false;

    expect(readJson(scenePath(t.party.id, scene.id))).toEqual(raw);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0].scenes).toEqual([]);
  });

  it('сбой updateLocation: откат сцен при сбое party и второй записи', async () => {
    const { location, a, b } = await locatedScenes();
    const before = await fresh();
    const rawA = readJson(scenePath(t.party.id, a.id));
    const rawB = readJson(scenePath(t.party.id, b.id));
    const input = { grid: { unit: 'ft', size: 5 }, applyToScenes: true };

    hook.failParty = true;
    await expect(patchLoc(location.id, input)).rejects.toThrow(
      'injected party write failure',
    );
    hook.failParty = false;
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, b.id))).toEqual(rawB);

    // Первая сцена уже записана, вторая падает — первая откатывается.
    hook.writeCalls = 0;
    hook.failWriteAt = 2;
    await expect(patchLoc(location.id, input)).rejects.toThrow(
      'injected scene write failure',
    );
    resetHook();
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, b.id))).toEqual(rawB);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0]).toEqual(before.locations[0]);
  });

  it('сбой deleteLocation: откат сцен при сбое party и второй записи', async () => {
    const { location, a, b } = await locatedScenes();
    const before = await fresh();
    const rawA = readJson(scenePath(t.party.id, a.id));
    const rawB = readJson(scenePath(t.party.id, b.id));

    hook.writeCalls = 0;
    hook.failWriteAt = 2;
    await expect(t.deleteLocation(location.id)).rejects.toThrow(
      'injected scene write failure',
    );
    resetHook();
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, b.id))).toEqual(rawB);

    hook.failParty = true;
    await expect(t.deleteLocation(location.id)).rejects.toThrow(
      'injected party write failure',
    );
    resetHook();
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, b.id))).toEqual(rawB);
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations).toEqual([before.locations[0]]);
  });
});
