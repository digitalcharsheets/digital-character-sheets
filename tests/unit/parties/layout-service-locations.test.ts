import { describe, expect, it } from 'vitest';

import { updatePartyScene } from '@/lib/parties';
import { SCENE_LIMITS } from '@/lib/scene';

import { readJson } from '@tests/support';
import {
  installLayoutTest,
  LAYOUT_GRID4,
  LAYOUT_TEST_NOW,
} from '@tests/support/layout-service';
import { makeShape, makeToken, scenePath } from '@tests/support/party-scenes';

/** Локации: дефолты, лимит, `grid`/`background`/холст, `applyToScenes`, порядок и отвязка сцен при удалении. */

const NOW = LAYOUT_TEST_NOW;

const t = installLayoutTest();
const { fresh, fails, addChapter, addScene, locatedScenes } = t;
const createLoc = t.createLocation;
const patchLoc = t.updateLocation;
const orderLocs = t.reorderLocations;
const removeLoc = t.deleteLocation;
const place = t.placeScene;

describe('локации', () => {
  it('создаёт локацию с дефолтами и проверяет ввод', async () => {
    const chapter = await addChapter();
    const before = await fresh();
    const created = await createLoc({ chapterId: chapter.id, name: '  Зал  ' });
    expect(created.location.id).toMatch(/^loc_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(created.location).toMatchObject({
      chapterId: chapter.id,
      name: 'Зал',
      order: 0,
      cols: 48,
      rows: 32,
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      scenes: [],
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    });
    expect(created.scenesRev).toBe(before.scenesRev + 1);

    const custom = await createLoc({
      chapterId: chapter.id,
      name: 'Зал 2',
      cols: 72,
      rows: 48,
      grid: { unit: 'ft', size: 5 },
      background: 'paper',
    });
    expect(custom.location).toMatchObject({
      order: 1,
      cols: 72,
      rows: 48,
      grid: { unit: 'ft', size: 5 },
      background: 'paper',
      scenes: [],
    });
    // Частичный холст: вторая сторона берёт дефолт 48×32.
    const partial = await createLoc({
      chapterId: chapter.id,
      name: 'Зал 3',
      cols: 72,
    });
    expect(partial.location).toMatchObject({ cols: 72, rows: 32 });
    await fails(
      createLoc({ chapterId: 'ch_0000000000', name: 'X' }),
      404,
      'not_found',
    );
    const badInputs: unknown[] = [
      null,
      {},
      { chapterId: 'ch_bad', name: 'X' },
      { chapterId: chapter.id, name: '' },
      { chapterId: chapter.id, name: 'X', grid: { unit: 'km', size: 5 } },
      { chapterId: chapter.id, name: 'X', background: 'void' },
      { chapterId: chapter.id, name: 'X', cols: 7 },
      { chapterId: chapter.id, name: 'X', rows: 481 },
      { chapterId: chapter.id, name: 'X', cols: 48.5 },
      { chapterId: chapter.id, name: 'X', cols: '48' },
    ];
    for (const input of badInputs) {
      await fails(createLoc(input), 400, 'invalid_payload');
    }
  });

  it('держит лимит 30 локаций', async () => {
    const chapter = await addChapter();
    for (let index = 0; index < SCENE_LIMITS.locationsPerParty; index += 1) {
      await createLoc(
        { chapterId: chapter.id, name: `Зал ${index}` },
        { nowMs: NOW + index },
      );
    }
    const full = await fresh();
    await fails(
      createLoc({ chapterId: chapter.id, name: 'Лишняя' }),
      409,
      'layout_conflict',
      { code: 'too_many_locations' },
    );
    expect((await fresh()).locations).toHaveLength(
      SCENE_LIMITS.locationsPerParty,
    );
    expect((await fresh()).scenesRev).toBe(full.scenesRev);
  });

  it('меняет имя, сетку и фон локации без сцен', async () => {
    const chapter = await addChapter();
    const { location } = await createLoc({
      chapterId: chapter.id,
      name: 'Зал',
    });
    const before = await fresh();
    const updated = await patchLoc(
      location.id,
      {
        name: '  Новый зал  ',
        grid: { unit: 'ft', size: 5 },
        background: 'paper',
      },
      { nowMs: NOW + 5 },
    );
    expect(updated.location).toMatchObject({
      id: location.id,
      name: 'Новый зал',
      cols: 48,
      rows: 32,
      grid: { unit: 'ft', size: 5 },
      background: 'paper',
      order: 0,
      createdAt: location.createdAt,
      updatedAt: new Date(NOW + 5).toISOString(),
    });
    expect(updated).not.toHaveProperty('scenes');
    expect(updated.scenesRev).toBe(before.scenesRev + 1);
    expect((await fresh()).locations[0]).toEqual(updated.location);

    await fails(patchLoc('loc_0000000000', { name: 'X' }), 404, 'not_found');
    await fails(patchLoc('loc_bad', { name: 'X' }), 400, 'invalid_id');
    const badInputs: unknown[] = [
      null,
      {},
      { name: '' },
      { grid: { unit: 'km', size: 1 } },
      { grid: { unit: 'ft', size: 101 } },
      { cols: 7 },
      { rows: 481 },
      { cols: '48' },
      { name: 'X', applyToScenes: 'yes' },
    ];
    for (const input of badInputs) {
      await fails(patchLoc(location.id, input), 400, 'invalid_payload');
    }
  });

  it('applyToScenes: без него смена сетки или фона отклоняется', async () => {
    const { location, a: s1, b: s2 } = await locatedScenes();
    const before = await fresh();
    const rawA = readJson(scenePath(t.party.id, s1.id));
    const rawB = readJson(scenePath(t.party.id, s2.id));

    await fails(
      patchLoc(location.id, { grid: { unit: 'ft', size: 5 } }),
      409,
      'layout_conflict',
      { code: 'grid_mismatch', locationId: location.id, sceneId: s1.id },
    );
    await fails(
      patchLoc(location.id, { background: 'paper' }),
      409,
      'layout_conflict',
      { code: 'background_mismatch', locationId: location.id },
    );
    const after = await fresh();
    expect(after.scenesRev).toBe(before.scenesRev);
    expect(after.locations[0]).toEqual(before.locations[0]);
    expect(readJson(scenePath(t.party.id, s1.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, s2.id))).toEqual(rawB);
  });

  it('applyToScenes: синхронно меняет сетку и фон сцен, сохраняя содержимое', async () => {
    const chapter = await addChapter();
    const { location } = await createLoc({
      chapterId: chapter.id,
      name: 'Зал',
    });
    const a = await addScene('A', {
      grid: { cols: 4, rows: 4, unit: 'm', size: 1 },
    });
    const b = await addScene('B', {
      grid: { cols: 6, rows: 4, unit: 'm', size: 1 },
    });
    await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      {
        primitives: [makeShape('sp_0123456789')],
        tokens: [makeToken('tk_0123456789')],
      },
      a.rev,
    );
    await place(a.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    await place(b.id, {
      kind: 'location',
      locationId: location.id,
      x: 4,
      y: 0,
    });
    const beforeA = readJson(scenePath(t.party.id, a.id));
    const beforeB = readJson(scenePath(t.party.id, b.id));
    const before = await fresh();
    const at = NOW + 20;

    const updated = await patchLoc(
      location.id,
      {
        grid: { unit: 'ft', size: 5 },
        background: 'paper',
        applyToScenes: true,
      },
      { nowMs: at },
    );
    expect(updated.scenes?.map((scene) => scene.id)).toEqual([a.id, b.id]);
    expect(updated.location).toMatchObject({
      grid: { unit: 'ft', size: 5 },
      background: 'paper',
      updatedAt: new Date(at).toISOString(),
    });
    // cols/rows остаются у сцены; примитивы и токены целы.
    expect(updated.scenes?.[0]).toEqual({
      ...beforeA,
      grid: { cols: 4, rows: 4, unit: 'ft', size: 5 },
      background: 'paper',
      rev: beforeA.rev + 1,
      updatedAt: new Date(at).toISOString(),
    });
    expect(updated.scenes?.[1]).toEqual({
      ...beforeB,
      grid: { cols: 6, rows: 4, unit: 'ft', size: 5 },
      background: 'paper',
      rev: beforeB.rev + 1,
      updatedAt: new Date(at).toISOString(),
    });
    expect(updated.scenesRev).toBe(before.scenesRev + 1);
    expect(readJson(scenePath(t.party.id, a.id))).toEqual(updated.scenes?.[0]);
  });

  it('меняет холст без applyToScenes; сужение под сцену отклоняется', async () => {
    const { location, a: s1, b: s2 } = await locatedScenes();
    const rawA = readJson(scenePath(t.party.id, s1.id));
    const rawB = readJson(scenePath(t.party.id, s2.id));
    const before = await fresh();

    const grown = await patchLoc(
      location.id,
      { cols: 72, rows: 48 },
      { nowMs: NOW + 15 },
    );
    expect(grown.location).toMatchObject({ cols: 72, rows: 48 });
    expect(grown).not.toHaveProperty('scenes');
    expect(grown.scenesRev).toBe(before.scenesRev + 1);
    // Файлы сцен ресайз не трогает: холст — только свойство локации.
    expect(readJson(scenePath(t.party.id, s1.id))).toEqual(rawA);
    expect(readJson(scenePath(t.party.id, s2.id))).toEqual(rawB);

    // Частичный PATCH: только rows, cols сохраняется.
    const partial = await patchLoc(location.id, { rows: 32 });
    expect(partial.location).toMatchObject({ cols: 72, rows: 32 });

    // Двигаем b в (16,16): bbox сцен — 20×20; холст 19×19 уже мал.
    await place(
      s2.id,
      { kind: 'location', locationId: location.id, x: 16, y: 16 },
      { nowMs: NOW + 16 },
    );
    await fails(patchLoc(location.id, { cols: 19 }), 409, 'layout_conflict', {
      code: 'scene_out_of_canvas',
      locationId: location.id,
      sceneId: s2.id,
    });
    await fails(patchLoc(location.id, { rows: 19 }), 409, 'layout_conflict', {
      code: 'scene_out_of_canvas',
      locationId: location.id,
      sceneId: s2.id,
    });
    const tight = await patchLoc(location.id, { cols: 20, rows: 20 });
    expect(tight.location).toMatchObject({ cols: 20, rows: 20 });
  });

  it('переставляет локации и отклоняет неполный или чужой список', async () => {
    const ch1 = await addChapter('Глава 1');
    const ch2 = await addChapter('Глава 2');
    const l1 = (await createLoc({ chapterId: ch1.id, name: 'L1' })).location;
    const l2 = (await createLoc({ chapterId: ch2.id, name: 'L2' })).location;
    const l3 = (await createLoc({ chapterId: ch1.id, name: 'L3' })).location;
    const before = await fresh();
    const ordered = await orderLocs([l3.id, l1.id, l2.id], {
      nowMs: NOW + 30,
    });
    expect(ordered.locations.map((item) => [item.id, item.order])).toEqual([
      [l3.id, 0],
      [l1.id, 1],
      [l2.id, 2],
    ]);
    expect(ordered.scenesRev).toBe(before.scenesRev + 1);

    await fails(orderLocs([l1.id, l2.id]), 409, 'layout_conflict', {
      code: 'invalid_order',
      missing: [l3.id],
    });
    await fails(
      orderLocs([l1.id, l2.id, l3.id, 'loc_0000000000']),
      409,
      'layout_conflict',
      { code: 'invalid_order', unknown: ['loc_0000000000'] },
    );
    for (const ids of [[l1.id, l1.id], [l1.id, 'loc_bad'], 'nope', null]) {
      await fails(orderLocs(ids), 400, 'invalid_payload');
    }
  });

  it('удаляет локацию: сцены становятся одиночными в её главе', async () => {
    const chapter = await addChapter();
    const { location } = await createLoc({
      chapterId: chapter.id,
      name: 'Зал',
    });
    const grid = LAYOUT_GRID4;
    const s1 = await addScene('A', { grid });
    const s2 = await addScene('B', { grid });
    await updatePartyScene(
      t.party,
      t.gmUid,
      s1.id,
      { primitives: [makeShape('sp_0123456789')] },
      s1.rev,
    );
    await place(s1.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    await place(s2.id, {
      kind: 'location',
      locationId: location.id,
      x: 4,
      y: 0,
    });
    // Чужая локация и пустая локация не должны измениться.
    const { location: away } = await createLoc({
      chapterId: chapter.id,
      name: 'Далёкая',
    });
    const far = await addScene('Далёкая сцена', { grid });
    await place(far.id, { kind: 'location', locationId: away.id, x: 0, y: 0 });

    const before = await fresh();
    const rawS1 = readJson(scenePath(t.party.id, s1.id));
    const rawS2 = readJson(scenePath(t.party.id, s2.id));
    const rawFar = readJson(scenePath(t.party.id, far.id));
    const at = NOW + 40;
    const result = await removeLoc(location.id, { nowMs: at });
    expect(result.detachedSceneIds).toEqual([s1.id, s2.id]);
    expect(result.scenesRev).toBe(before.scenesRev + 1);

    const after = await fresh();
    expect(after.locations.map((item) => item.id)).toEqual([away.id]);
    expect(after.scenesRev).toBe(result.scenesRev);
    expect(after.sceneOrder).toEqual(before.sceneOrder);
    expect(after.activeSceneId).toBe(before.activeSceneId);
    const updatedAt = new Date(at).toISOString();
    for (const raw of [rawS1, rawS2]) {
      const stored = readJson(scenePath(t.party.id, raw.id));
      expect(stored).toMatchObject({
        chapterId: chapter.id,
        rev: raw.rev + 1,
        updatedAt,
      });
      expect(stored.locationId).toBeUndefined();
    }
    expect(readJson(scenePath(t.party.id, far.id))).toEqual(rawFar);

    await fails(removeLoc(location.id), 404, 'not_found');
    await fails(removeLoc('loc_bad'), 400, 'invalid_id');
  });
});
