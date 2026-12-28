import fs from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getPartyLayout, getPartyScene, updatePartyScene } from '@/lib/parties';

import { readJson } from '@tests/support';
import {
  installLayoutTest,
  LAYOUT_TEST_NOW,
} from '@tests/support/layout-service';
import { expectSceneError, scenePath } from '@tests/support/party-scenes';

/**
 * PATCH сцены с новым `grid` в локации: авто-фит расширяет холст и сдвигает
 * соседей атомарно со сценой, а не отвечает `layout_conflict`. Отказ фита
 * (`resize_no_space`) инжектится: при валидных лимитах (20 сцен × 24×24 на
 * 150×150) места хватает всегда — предел проверяется отдельным кейсом.
 */

const hooks = vi.hoisted(() => ({
  forceNoSpace: false,
  failPartyWrite: false,
}));

vi.mock('@/lib/parties/layout-resize-fit', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/parties/layout-resize-fit')>();
  return {
    ...actual,
    autoFitSceneResize: (
      input: Parameters<typeof actual.autoFitSceneResize>[0],
    ) =>
      hooks.forceNoSpace
        ? { fit: null, reason: 'resize_no_space' as const }
        : actual.autoFitSceneResize(input),
  };
});

vi.mock('@/lib/parties/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties/store')>();
  return {
    ...actual,
    updateParty: async (...args: Parameters<typeof actual.updateParty>) => {
      if (hooks.failPartyWrite) {
        throw new Error('injected party write failure');
      }
      return actual.updateParty(...args);
    },
  };
});

const NOW = LAYOUT_TEST_NOW;
const t = installLayoutTest();
const { fresh, addChapter, addLocation, addScene, placeScene } = t;

/** Сетка локации по умолчанию в `installLayoutTest`: m/1, фон stone-dark. */
function grid(cols: number, rows: number) {
  return { cols, rows, unit: 'm', size: 1 };
}

async function addLocated(
  locationId: string,
  name: string,
  cols: number,
  rows: number,
  x: number,
  y: number,
) {
  const scene = await addScene(name, { grid: grid(cols, rows) });
  await placeScene(scene.id, {
    kind: 'location',
    locationId,
    x,
    y,
  });
  return scene;
}

/** PATCH только сетки (cols/rows) с актуальной ревизией сцены. */
async function patchGrid(sceneId: string, cols: number, rows: number) {
  const current = await getPartyScene(t.party, t.gmUid, sceneId);
  return updatePartyScene(
    t.party,
    t.gmUid,
    sceneId,
    { grid: grid(cols, rows) },
    current.rev,
    { nowMs: NOW + 5000 },
  );
}

function locationOf(
  record: Awaited<ReturnType<typeof fresh>>,
  locationId: string,
) {
  const location = record.locations.find((item) => item.id === locationId);
  if (!location) throw new Error(`location ${locationId} not found`);
  return location;
}

afterEach(() => {
  hooks.forceNoSpace = false;
  hooks.failPartyWrite = false;
});

describe('PATCH сцены с новым grid в локации: авто-фит', () => {
  it('выход за холст: растит 48×32 до 64×44 и сохраняет сцену', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 8, 8, 40, 20);
    const before = await fresh();

    const saved = await patchGrid(a.id, 24, 24);
    expect(saved.grid).toEqual(grid(24, 24));
    expect(saved.locationId).toBe(location.id);

    const after = await fresh();
    const moved = locationOf(after, location.id);
    expect(moved).toMatchObject({ cols: 64, rows: 44 });
    expect(moved.scenes).toEqual([{ sceneId: a.id, x: 40, y: 20 }]);
    expect(moved.updatedAt).toBe(saved.updatedAt);
    expect(after.scenesRev).toBe(before.scenesRev + 1);
    expect(after.rev).toBe(before.rev);
    expect(after.activeSceneId).toBe(before.activeSceneId);
    expect(after.sceneOrder).toEqual(before.sceneOrder);
    await expect(getPartyLayout(after, t.gmUid)).resolves.toBeDefined();
  });

  it('нахлёст: сдвигает соседа на ближайшее место, его файл не трогает', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 16, 16, 0, 0);
    const b = await addLocated(location.id, 'B', 16, 16, 16, 0);
    const bBefore = await getPartyScene(t.party, t.gmUid, b.id);
    const rawB = fs.readFileSync(scenePath(t.party.id, b.id), 'utf8');
    const before = await fresh();

    await patchGrid(a.id, 24, 24);

    const after = await fresh();
    const loc = locationOf(after, location.id);
    expect(loc.cols).toBe(48);
    expect(loc.rows).toBe(32);
    expect(loc.scenes).toEqual([
      { sceneId: a.id, x: 0, y: 0 },
      { sceneId: b.id, x: 24, y: 0 },
    ]);
    expect(after.scenesRev).toBe(before.scenesRev + 1);
    // Позиция живёт только в `party.json`: файл и ревизия соседа не меняются.
    expect(await getPartyScene(t.party, t.gmUid, b.id)).toEqual(bBefore);
    expect(fs.readFileSync(scenePath(t.party.id, b.id), 'utf8')).toBe(rawB);
    await expect(getPartyLayout(after, t.gmUid)).resolves.toBeDefined();
  });

  it('порталы, переданные вместе с grid, сохраняются и валидируются с фитом', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 16, 16, 0, 0);
    const b = await addLocated(location.id, 'B', 16, 16, 16, 0);
    const portal = {
      id: 'po_0000000001',
      targetSceneId: b.id,
      x: 2,
      y: 2,
      label: 'Выход',
    };
    const current = await getPartyScene(t.party, t.gmUid, a.id);

    const saved = await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      { grid: grid(24, 24), portals: [portal] },
      current.rev,
      { nowMs: NOW + 5000 },
    );
    expect(saved.portals).toEqual([portal]);

    const after = await fresh();
    expect(locationOf(after, location.id).scenes).toEqual([
      { sceneId: a.id, x: 0, y: 0 },
      { sceneId: b.id, x: 24, y: 0 },
    ]);
    expect((await getPartyScene(t.party, t.gmUid, a.id)).portals).toEqual([
      portal,
    ]);
    await expect(getPartyLayout(after, t.gmUid)).resolves.toBeDefined();
  });

  it('150×150 с 20 сценами 24×24: сцену у предела переселяет, все сцены целы', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал', {
      cols: 150,
      rows: 150,
    });
    // R стоит в правом нижнем углу 8×8; остальные 19 сцен — в узлах сетки
    // 24×24, кроме узла (120,120), который пересекается со старой R.
    const resized = await addLocated(location.id, 'R', 8, 8, 140, 140);
    const slots: Array<{ x: number; y: number }> = [];
    for (let x = 0; x + 24 <= 150; x += 24) {
      for (let y = 0; y + 24 <= 150; y += 24) {
        if (x === 120 && y === 120) continue;
        slots.push({ x, y });
      }
    }
    for (const [index, slot] of slots.slice(0, 19).entries()) {
      await addLocated(location.id, `S${index}`, 24, 24, slot.x, slot.y);
    }
    const before = await fresh();
    const beforeScenes = locationOf(before, location.id).scenes;
    expect(beforeScenes).toHaveLength(20);

    const saved = await patchGrid(resized.id, 24, 24);
    expect(saved.grid).toEqual(grid(24, 24));

    const after = await fresh();
    const loc = locationOf(after, location.id);
    expect(loc.cols).toBe(150);
    expect(loc.rows).toBe(150);
    expect(loc.scenes).toHaveLength(20);
    // Ближайшее свободное место к (140,140) при пределе 150×150 — (126,126).
    expect(loc.scenes.find((item) => item.sceneId === resized.id)).toEqual({
      sceneId: resized.id,
      x: 126,
      y: 126,
    });
    expect(loc.scenes.filter((item) => item.sceneId !== resized.id)).toEqual(
      beforeScenes.filter((item) => item.sceneId !== resized.id),
    );
    await expect(getPartyLayout(after, t.gmUid)).resolves.toBeDefined();
  });

  it('легаси 200×100: ширина не растёт, высота может вырасти до 114', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Старый зал', {
      cols: 200,
      rows: 100,
    });
    const top = await addLocated(location.id, 'Top', 8, 8, 190, 0);
    const bottom = await addLocated(location.id, 'Bottom', 8, 8, 190, 90);

    await patchGrid(top.id, 24, 24);
    let after = await fresh();
    let loc = locationOf(after, location.id);
    expect(loc.cols).toBe(200);
    expect(loc.rows).toBe(100);
    expect(loc.scenes).toEqual([
      { sceneId: top.id, x: 176, y: 0 },
      { sceneId: bottom.id, x: 190, y: 90 },
    ]);

    await patchGrid(bottom.id, 24, 24);
    after = await fresh();
    loc = locationOf(after, location.id);
    expect(loc.cols).toBe(200);
    expect(loc.rows).toBe(114);
    expect(loc.scenes).toEqual([
      { sceneId: top.id, x: 176, y: 0 },
      { sceneId: bottom.id, x: 176, y: 90 },
    ]);
    await expect(getPartyLayout(after, t.gmUid)).resolves.toBeDefined();
  });

  it('PATCH без grid и уменьшение сцены не двигают раскладку', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 24, 24, 0, 0);
    await addLocated(location.id, 'B', 16, 16, 24, 0);
    const before = await fresh();

    const current = await getPartyScene(t.party, t.gmUid, a.id);
    const renamed = await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      { name: 'Переименована' },
      current.rev,
      { nowMs: NOW + 5000 },
    );
    expect(renamed.name).toBe('Переименована');
    expect(renamed.grid).toEqual(grid(24, 24));
    const afterRename = await fresh();
    expect(afterRename.locations).toEqual(before.locations);

    const saved = await patchGrid(a.id, 16, 12);
    expect(saved.grid).toEqual(grid(16, 12));
    const afterShrink = await fresh();
    expect(afterShrink.locations).toEqual(before.locations);
    // Ни переименование, ни уменьшение без фита не меняют структуру набора.
    expect(afterShrink.scenesRev).toBe(before.scenesRev);
    await expect(getPartyLayout(afterShrink, t.gmUid)).resolves.toBeDefined();
  });

  it('повторный PATCH с тем же grid идемпотентен', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 16, 16, 0, 0);
    const b = await addLocated(location.id, 'B', 16, 16, 16, 0);
    await patchGrid(a.id, 24, 24);
    const afterFirst = await fresh();
    expect(locationOf(afterFirst, location.id).scenes).toEqual([
      { sceneId: a.id, x: 0, y: 0 },
      { sceneId: b.id, x: 24, y: 0 },
    ]);

    await patchGrid(a.id, 24, 24);
    const afterSecond = await fresh();
    expect(afterSecond.locations).toEqual(afterFirst.locations);
    // Размер не изменился — auto-fit не сработал и `party.json` не переписан.
    expect(afterSecond.scenesRev).toBe(afterFirst.scenesRev);
    await expect(getPartyLayout(afterSecond, t.gmUid)).resolves.toBeDefined();
  });

  it('отказ фита: 409 resize_no_space, сцена и party.json не изменены', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 8, 8, 40, 20);
    const sceneBefore = await getPartyScene(t.party, t.gmUid, a.id);
    const rawBefore = fs.readFileSync(scenePath(t.party.id, a.id), 'utf8');
    const partyBefore = await fresh();

    hooks.forceNoSpace = true;
    const current = await getPartyScene(t.party, t.gmUid, a.id);
    const error = await expectSceneError(
      updatePartyScene(
        t.party,
        t.gmUid,
        a.id,
        { grid: grid(24, 24) },
        current.rev,
        { nowMs: NOW + 5000 },
      ),
    );
    hooks.forceNoSpace = false;
    expect(error).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: {
        code: 'resize_no_space',
        sceneId: a.id,
        locationId: location.id,
      },
    });

    expect(await getPartyScene(t.party, t.gmUid, a.id)).toEqual(sceneBefore);
    expect(fs.readFileSync(scenePath(t.party.id, a.id), 'utf8')).toBe(
      rawBefore,
    );
    const partyAfter = await fresh();
    expect(partyAfter.scenesRev).toBe(partyBefore.scenesRev);
    expect(partyAfter.locations).toEqual(partyBefore.locations);
    await expect(getPartyLayout(partyAfter, t.gmUid)).resolves.toBeDefined();
  });

  it('сбой записи party.json после фита: сцена откатывается, раскладка прежняя', async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id, 'Зал');
    const a = await addLocated(location.id, 'A', 16, 16, 0, 0);
    const b = await addLocated(location.id, 'B', 16, 16, 16, 0);
    const sceneBefore = await getPartyScene(t.party, t.gmUid, a.id);
    const partyBefore = await fresh();

    hooks.failPartyWrite = true;
    const current = await getPartyScene(t.party, t.gmUid, a.id);
    await expect(
      updatePartyScene(
        t.party,
        t.gmUid,
        a.id,
        { grid: grid(24, 24) },
        current.rev,
        { nowMs: NOW + 5000 },
      ),
    ).rejects.toThrow('injected party write failure');
    hooks.failPartyWrite = false;

    expect(await getPartyScene(t.party, t.gmUid, a.id)).toEqual(sceneBefore);
    // Ключи восстановленной записи могут идти в другом порядке, чем в
    // исходном файле: сверяем содержимое, а не байты.
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(sceneBefore);
    const partyAfter = await fresh();
    expect(partyAfter.scenesRev).toBe(partyBefore.scenesRev);
    // Сосед не сдвинут и холст не вырос: фит живёт только в памяти до записи.
    expect(partyAfter.locations).toEqual(partyBefore.locations);
    expect(partyAfter.locations[0].scenes).toEqual([
      { sceneId: a.id, x: 0, y: 0 },
      { sceneId: b.id, x: 16, y: 0 },
    ]);
    await expect(getPartyLayout(partyAfter, t.gmUid)).resolves.toBeDefined();
  });
});
