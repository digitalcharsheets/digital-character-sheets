import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  deleteLocation,
  getPartyLayout,
  updateChapter,
  updateLocation,
} from '@/lib/parties';

import { readJson } from '@tests/support';
import {
  installLayoutTest,
  LAYOUT_GRID4,
  LAYOUT_TEST_NOW,
} from '@tests/support/layout-service';
import { scenePath } from '@tests/support/party-scenes';

/**
 * Расстановка сцен (`placeScene`) и fail-closed чтение при пропавшем файле
 * сцены. Сбои записи и компенсация — в `layout-service-compensation.test.ts`.
 */

const NOW = LAYOUT_TEST_NOW;
const GRID4 = LAYOUT_GRID4;

const t = installLayoutTest();
const { fresh, fails, addChapter, addScene } = t;
const addLoc = t.addLocation;
const place = t.placeScene;

describe('placeScene', () => {
  it('ставит сцену в главу, локацию и без родителя', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена', { grid: GRID4 });
    const at = await fresh();

    const inChapter = await place(scene.id, {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    expect(inChapter.scene).toMatchObject({
      chapterId: chapter.id,
      rev: 2,
    });
    expect(inChapter.scene.locationId).toBeUndefined();
    expect(inChapter.scenesRev).toBe(at.scenesRev + 1);

    const inLocation = await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 2,
      y: 3,
    });
    expect(inLocation.scene).toMatchObject({
      locationId: location.id,
      rev: 3,
    });
    expect(inLocation.scene.chapterId).toBeUndefined();
    const afterLoc = await fresh();
    expect(afterLoc.locations[0].scenes).toEqual([
      { sceneId: scene.id, x: 2, y: 3 },
    ]);
    expect(afterLoc.scenesRev).toBe(at.scenesRev + 2);

    // Возврат в главу убирает сцену из расстановки локации.
    const back = await place(scene.id, {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    expect(back.scene).toMatchObject({ chapterId: chapter.id, rev: 4 });
    expect((await fresh()).locations[0].scenes).toEqual([]);

    const none = await place(scene.id, { kind: 'none' });
    expect(none.scene.rev).toBe(5);
    expect(none.scene.chapterId).toBeUndefined();
    expect(none.scene.locationId).toBeUndefined();
    expect(readJson(scenePath(t.party.id, scene.id))).toEqual(none.scene);
  });

  it('меняет только позицию без записи сцены; no-op не двигает scenesRev', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена', { grid: GRID4 });
    await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    const before = await fresh();
    const raw = readJson(scenePath(t.party.id, scene.id));

    const moved = await place(
      scene.id,
      { kind: 'location', locationId: location.id, x: 4, y: 0 },
      { nowMs: NOW + 30 },
    );
    // Позиция — правка расстановки в `party.json`; файл сцены и её `rev` целы.
    expect(moved.scene).toEqual(raw);
    expect(moved.scenesRev).toBe(before.scenesRev + 1);
    const afterMove = await fresh();
    expect(afterMove.locations[0].scenes).toEqual([
      { sceneId: scene.id, x: 4, y: 0 },
    ]);
    expect(afterMove.locations[0].updatedAt).toBe(
      new Date(NOW + 30).toISOString(),
    );
    expect(readJson(scenePath(t.party.id, scene.id))).toEqual(raw);

    const samePlace = await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 4,
      y: 0,
    });
    expect(samePlace.scenesRev).toBe(afterMove.scenesRev);

    await place(scene.id, { kind: 'chapter', chapterId: chapter.id });
    const inChapter = await fresh();
    const sameChapter = await place(scene.id, {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    expect(sameChapter.scenesRev).toBe(inChapter.scenesRev);
    await place(scene.id, { kind: 'none' });
    const alone = await fresh();
    const sameNone = await place(scene.id, { kind: 'none' });
    expect([sameNone.scenesRev, (await fresh()).scenesRev]).toEqual([
      alone.scenesRev,
      alone.scenesRev,
    ]);
  });

  it('отклоняет чужую сетку/фон, пересечение и лимит 20 сцен', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const a = await addScene('A', { grid: GRID4 });
    const b = await addScene('B', { grid: GRID4 });
    const c = await addScene('C', { grid: GRID4 });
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
    const at = await fresh();

    await fails(
      place(c.id, { kind: 'location', locationId: location.id, x: 0, y: 0 }),
      409,
      'layout_conflict',
      { code: 'placement_overlap', locationId: location.id, sceneId: c.id },
    );
    // Вплотную (край к краю) — не пересечение.
    // Выход за холст 48×32: x=48 → 52 > 48, y=32 → 36 > 32.
    await fails(
      place(c.id, { kind: 'location', locationId: location.id, x: 48, y: 0 }),
      409,
      'layout_conflict',
      { code: 'scene_out_of_canvas', locationId: location.id, sceneId: c.id },
    );
    await fails(
      place(c.id, { kind: 'location', locationId: location.id, x: 0, y: 32 }),
      409,
      'layout_conflict',
      { code: 'scene_out_of_canvas', locationId: location.id, sceneId: c.id },
    );
    await place(c.id, {
      kind: 'location',
      locationId: location.id,
      x: 8,
      y: 0,
    });
    expect((await fresh()).locations[0].scenes).toHaveLength(3);

    const ft = await addScene('Футы', {
      grid: { cols: 4, rows: 4, unit: 'ft', size: 5 },
    });
    await fails(
      place(ft.id, { kind: 'location', locationId: location.id, x: 0, y: 4 }),
      409,
      'layout_conflict',
      { code: 'grid_mismatch', sceneId: ft.id, locationId: location.id },
    );
    const paper = await addScene('Бумага', {
      grid: GRID4,
      background: 'paper',
    });
    await fails(
      place(paper.id, {
        kind: 'location',
        locationId: location.id,
        x: 0,
        y: 4,
      }),
      409,
      'layout_conflict',
      {
        code: 'background_mismatch',
        sceneId: paper.id,
        locationId: location.id,
      },
    );

    const many = await addLoc(chapter.id, 'Большой зал');
    for (let index = 0; index < 20; index += 1) {
      const scene = await addScene(`S${index}`, { grid: GRID4 });
      await place(scene.id, {
        kind: 'location',
        locationId: many.id,
        x: (index % 5) * 4,
        y: Math.floor(index / 5) * 4,
      });
    }
    const extra = await addScene('Лишняя', { grid: GRID4 });
    await fails(
      place(extra.id, {
        kind: 'location',
        locationId: many.id,
        x: 0,
        y: 20,
      }),
      409,
      'layout_conflict',
      { code: 'too_many_scenes_in_location', locationId: many.id },
    );
    const after = await fresh();
    expect(
      after.locations.find((item) => item.id === many.id)?.scenes,
    ).toHaveLength(20);
    expect(after.scenesRev).toBeGreaterThan(at.scenesRev);
  });

  it('проверяет target, чужие id и expectedScenesRev', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена', { grid: GRID4 });
    const at = await fresh();

    await fails(
      place(scene.id, { kind: 'chapter', chapterId: 'ch_0000000000' }),
      404,
      'not_found',
    );
    await fails(
      place(scene.id, {
        kind: 'location',
        locationId: 'loc_0000000000',
        x: 0,
        y: 0,
      }),
      404,
      'not_found',
    );
    await fails(place('sc_0000000000', { kind: 'none' }), 404, 'not_found');
    await fails(place('sc_bad', { kind: 'none' }), 400, 'invalid_id');
    const badTargets: unknown[] = [
      null,
      {},
      { kind: 'room' },
      { kind: 'chapter', chapterId: 'ch_bad' },
      { kind: 'location', locationId: location.id, x: -1, y: 0 },
      { kind: 'location', locationId: location.id, x: 0, y: 1.5 },
      { kind: 'location', locationId: 'loc_bad', x: 0, y: 0 },
      { kind: 'location', locationId: location.id },
    ];
    for (const target of badTargets) {
      await fails(place(scene.id, target), 400, 'invalid_payload');
    }
    await fails(
      place(
        scene.id,
        { kind: 'chapter', chapterId: chapter.id },
        { expectedScenesRev: at.scenesRev + 1 },
      ),
      409,
      'rev_mismatch',
      { scenesRev: at.scenesRev },
    );
    expect((await fresh()).scenesRev).toBe(at.scenesRev);
  });
});

describe('fail-closed чтение', () => {
  it('пропавший файл сцены: getPartyLayout и удаление локации fail closed', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена', { grid: GRID4 });
    await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    fs.rmSync(scenePath(t.party.id, scene.id));
    const broken = await fresh();
    await fails(getPartyLayout(broken, t.gmUid), 409, 'broken_reference', {
      code: 'unknown_scene',
      sceneId: scene.id,
      locationId: location.id,
    });
    // Удаление локации не должно молча выбросить висячую расстановку.
    await fails(
      deleteLocation(broken, t.gmUid, location.id),
      409,
      'broken_reference',
      { code: 'unknown_scene' },
    );
    expect((await fresh()).locations).toHaveLength(1);
  });

  it('grid_mismatch: чтение fail closed, applyToScenes — явное исправление', async () => {
    const chapter = await addChapter();
    const location = await addLoc(chapter.id);
    const scene = await addScene('Сцена', { grid: GRID4 });
    await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    // Сцену поправили мимо сервиса раскладки (как будто файл отредактировали
    // вручную): сетка разошлась с локацией. PATCH сцены такой разрыв уже не
    // пропускает, поэтому пишем файл напрямую, чтобы проверить fail-closed.
    const file = scenePath(t.party.id, scene.id);
    const stored = readJson<Record<string, unknown>>(file);
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...stored,
        grid: { cols: 4, rows: 4, unit: 'ft', size: 5 },
      }),
    );
    const broken = await fresh();
    await fails(getPartyLayout(broken, t.gmUid), 409, 'broken_reference', {
      code: 'grid_mismatch',
      sceneId: scene.id,
      locationId: location.id,
    });
    // Переименование главы не чинит конфликт и не проходит молча.
    await fails(
      updateChapter(broken, t.gmUid, chapter.id, { name: 'И' }),
      409,
      'layout_conflict',
      { code: 'grid_mismatch' },
    );
    // Явное преобразование: сцена и локация получают общую сетку.
    const repaired = await updateLocation(
      broken,
      t.gmUid,
      location.id,
      { grid: { unit: 'ft', size: 5 }, applyToScenes: true },
      { nowMs: NOW + 70 },
    );
    expect(repaired.location.grid).toEqual({ unit: 'ft', size: 5 });
    expect(repaired.scenes?.[0]).toMatchObject({
      grid: { cols: 4, rows: 4, unit: 'ft', size: 5 },
      rev: 3,
    });
    const layout = await getPartyLayout(await fresh(), t.gmUid);
    expect(layout.scenes[0].grid).toEqual({
      cols: 4,
      rows: 4,
      unit: 'ft',
      size: 5,
    });
  });
});
