import { describe, expect, it } from 'vitest';

import {
  createChapter,
  createLocation,
  deleteChapter,
  deleteLocation,
  getPartyLayout,
  placeScene,
  reorderChapters,
  reorderLocations,
  updateChapter,
  updateLocation,
  updateParty,
  type PartyRecordV1,
} from '@/lib/parties';
import { SCENE_LIMITS } from '@/lib/scene';

import {
  installLayoutTest,
  LAYOUT_TEST_NOW,
} from '@tests/support/layout-service';

/** Главы, права, `If-Match` по `scenesRev` и чтение раскладки. */

const NOW = LAYOUT_TEST_NOW;

const t = installLayoutTest();
const { fresh, fails, addChapter, addScene, seedLayout } = t;
// Короткие имена: каждый тест по-прежнему идёт через публичный сервис.
const create = t.createChapter;
const rename = t.updateChapter;
const remove = t.deleteChapter;
const reorder = t.reorderChapters;
const addLocation = t.createLocation;
const patchLocation = t.updateLocation;
const removeLocation = t.deleteLocation;
const place = t.placeScene;

/** Все мутации с валидными аргументами — для проверок прав. */
function mutations(
  p: PartyRecordV1,
  actor: string,
  ids: { chapterId: string; locationId: string; sceneId: string },
): Array<() => Promise<unknown>> {
  const { chapterId, locationId, sceneId } = ids;
  return [
    () => createChapter(p, actor, { name: 'Новая' }),
    () => updateChapter(p, actor, chapterId, { name: 'И' }),
    () => reorderChapters(p, actor, [chapterId]),
    () => deleteChapter(p, actor, chapterId),
    () => createLocation(p, actor, { chapterId, name: 'Новая' }),
    () => updateLocation(p, actor, locationId, { name: 'И' }),
    () => reorderLocations(p, actor, [locationId]),
    () => deleteLocation(p, actor, locationId),
    () => placeScene(p, actor, sceneId, { kind: 'none' }),
  ];
}

describe('главы', () => {
  it('создаёт, переименовывает и удаляет', async () => {
    const before = await fresh();
    const created = await create({ name: '  Глава 1  ' });
    expect(created.chapter.id).toMatch(/^ch_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(created.chapter).toMatchObject({
      name: 'Глава 1',
      order: 0,
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
    });
    expect(created.scenesRev).toBe(before.scenesRev + 1);

    // Явный order сохраняется; следующий по умолчанию — максимум плюс один.
    const explicit = await create({ name: 'Глава 2', order: 5 });
    const next = await create({ name: 'Глава 3' });
    expect([explicit.chapter.order, next.chapter.order]).toEqual([5, 6]);

    const renamed = await rename(
      created.chapter.id,
      { name: '  Глава 1 (утро)  ' },
      { nowMs: NOW + 10 },
    );
    expect(renamed.chapter).toEqual({
      ...created.chapter,
      name: 'Глава 1 (утро)',
      updatedAt: new Date(NOW + 10).toISOString(),
    });
    const afterRename = await fresh();
    expect(afterRename.chapters).toContainEqual(renamed.chapter);
    // Правка раскладки не двигает `rev` и `updatedAt` самого стола.
    expect([afterRename.rev, afterRename.updatedAt]).toEqual([
      before.rev,
      before.updatedAt,
    ]);

    const deleted = await remove(next.chapter.id, { nowMs: NOW + 20 });
    expect(deleted.scenesRev).toBe(afterRename.scenesRev + 1);
    const afterDelete = await fresh();
    expect(afterDelete.chapters.map((item) => item.id)).toEqual([
      created.chapter.id,
      explicit.chapter.id,
    ]);
    expect(afterDelete.rev).toBe(before.rev);
  });

  it('держит лимит 50 глав и проверяет ввод и чужие id', async () => {
    for (let index = 0; index < SCENE_LIMITS.chaptersPerParty; index += 1) {
      await create({ name: `Глава ${index}` }, { nowMs: NOW + index });
    }
    const full = await fresh();
    await fails(create({ name: 'Лишняя' }), 409, 'layout_conflict', {
      code: 'too_many_chapters',
    });
    expect((await fresh()).scenesRev).toBe(full.scenesRev);

    const badInputs: unknown[] = [
      null,
      { name: '   ' },
      { name: 'x'.repeat(SCENE_LIMITS.chapterNameChars + 1) },
      { name: 'Ок', order: -1 },
      { name: 'Ок', order: 1.5 },
      { name: 'Ок', order: '0' },
    ];
    for (const input of badInputs) {
      await fails(create(input), 400, 'invalid_payload');
    }
    await fails(rename('ch_bad', { name: 'И' }), 400, 'invalid_id');
    await fails(rename('ch_0000000000', { name: 'И' }), 404, 'not_found');
  });

  it('переставляет главы и отклоняет неполный или чужой список', async () => {
    const a = await addChapter('A');
    const b = await addChapter('B');
    const c = await addChapter('C');
    const before = await fresh();
    const reordered = await reorder([c.id, a.id, b.id], { nowMs: NOW + 30 });
    expect(reordered.chapters.map((item) => [item.id, item.order])).toEqual([
      [c.id, 0],
      [a.id, 1],
      [b.id, 2],
    ]);
    expect(reordered.chapters[0]).toMatchObject({
      createdAt: c.createdAt,
      updatedAt: new Date(NOW + 30).toISOString(),
    });
    expect(reordered.scenesRev).toBe(before.scenesRev + 1);

    await fails(reorder([a.id, b.id]), 409, 'layout_conflict', {
      code: 'invalid_order',
      missing: [c.id],
    });
    await fails(
      reorder([a.id, b.id, c.id, 'ch_0000000000']),
      409,
      'layout_conflict',
      { code: 'invalid_order', unknown: ['ch_0000000000'] },
    );
    for (const ids of [[a.id, a.id], [a.id, 'ch_bad'], 'nope', null]) {
      await fails(reorder(ids), 400, 'invalid_payload');
    }
    expect((await fresh()).scenesRev).toBe(reordered.scenesRev);
  });

  it('удаляет только пустую главу', async () => {
    const chapter = await addChapter('Глава');
    const other = await addChapter('Другая');
    const { location } = await addLocation({
      chapterId: chapter.id,
      name: 'Зал',
    });
    const scene = await addScene('Сцена');
    await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    await fails(remove(chapter.id), 409, 'chapter_not_empty', {
      locationIds: [location.id],
      sceneIds: [],
    });

    const lone = await addScene('Одиночная');
    await place(lone.id, { kind: 'chapter', chapterId: other.id });
    await fails(remove(other.id), 409, 'chapter_not_empty', {
      locationIds: [],
      sceneIds: [lone.id],
    });

    // Сцены удалённой локации остаются одиночными в её главе: глава всё ещё
    // занята, пока сцену не уберут из неё явно.
    const detached = await removeLocation(location.id, { nowMs: NOW + 1 });
    expect(detached.detachedSceneIds).toEqual([scene.id]);
    await fails(remove(chapter.id), 409, 'chapter_not_empty', {
      locationIds: [],
      sceneIds: [scene.id],
    });
    await place(scene.id, { kind: 'none' }, { nowMs: NOW + 2 });

    const before = await fresh();
    const deleted = await remove(chapter.id, { nowMs: NOW + 3 });
    expect(deleted.scenesRev).toBe(before.scenesRev + 1);
    expect((await fresh()).chapters.map((item) => item.id)).toEqual([other.id]);
    await fails(remove(chapter.id), 404, 'not_found');
    await fails(remove('ch_bad'), 400, 'invalid_id');
  });
});

describe('права, версия и чтение раскладки', () => {
  it('не пускает игрока и не даёт править архивный стол', async () => {
    const { chapter, location, scene } = await seedLayout();
    const ids = {
      chapterId: chapter.id,
      locationId: location.id,
      sceneId: scene.id,
    };
    const playerCalls = [
      () => getPartyLayout(t.party, t.playerUid),
      ...mutations(t.party, t.playerUid, ids),
    ];
    for (const action of playerCalls) await fails(action(), 403, 'gm_required');

    await updateParty(t.party.id, (current) => ({
      ...current,
      archivedAt: new Date(NOW).toISOString(),
    }));
    const archived = await fresh();
    // Архивный стол мастер читает, но не правит.
    expect((await getPartyLayout(archived, t.gmUid)).chapters).toHaveLength(1);
    for (const action of mutations(archived, t.gmUid, ids)) {
      await fails(action(), 403, 'party_archived');
    }
  });

  it('сверяет expectedScenesRev и отдаёт актуальную версию', async () => {
    const { chapter, location, scene, at } = await seedLayout();
    const stale = at.scenesRev + 10;
    const calls: Array<() => Promise<unknown>> = [
      () => rename(chapter.id, { name: 'И' }, { expectedScenesRev: stale }),
      () => reorder([chapter.id], { expectedScenesRev: stale }),
      () =>
        patchLocation(location.id, { name: 'И' }, { expectedScenesRev: stale }),
      () => removeLocation(location.id, { expectedScenesRev: stale }),
      () =>
        place(
          scene.id,
          { kind: 'chapter', chapterId: chapter.id },
          { expectedScenesRev: stale },
        ),
    ];
    for (const action of calls) {
      await fails(action(), 409, 'rev_mismatch', { scenesRev: at.scenesRev });
    }
    expect(await fresh()).toMatchObject({
      scenesRev: at.scenesRev,
      chapters: at.chapters,
      locations: at.locations,
    });

    const ok = await rename(
      chapter.id,
      { name: 'И' },
      { nowMs: NOW + 50, expectedScenesRev: at.scenesRev },
    );
    expect(ok.scenesRev).toBe(at.scenesRev + 1);
  });

  it('возвращает раскладку в ручном порядке и порядке сцен', async () => {
    const ch1 = await addChapter('Глава 1');
    const ch2 = await addChapter('Глава 2');
    await reorder([ch2.id, ch1.id]);
    const { location: locA } = await addLocation({
      chapterId: ch2.id,
      name: 'Зал A',
    });
    const { location: locB } = await addLocation({
      chapterId: ch1.id,
      name: 'Зал B',
    });
    const s1 = await addScene('Первая');
    const s2 = await addScene('Вторая');
    await place(s1.id, { kind: 'location', locationId: locA.id, x: 2, y: 3 });
    await place(s2.id, { kind: 'chapter', chapterId: ch1.id });

    const layout = await getPartyLayout(await fresh(), t.gmUid);
    expect(layout.chapters.map((item) => item.id)).toEqual([ch2.id, ch1.id]);
    expect(layout.locations.map((item) => item.id)).toEqual([locA.id, locB.id]);
    expect(layout.scenes.map((item) => item.id)).toEqual([s1.id, s2.id]);
    expect(layout.scenes[0]).toMatchObject({ locationId: locA.id, rev: 2 });
    expect(layout.scenes[0].chapterId).toBeUndefined();
    expect(layout.scenes[1]).toMatchObject({ chapterId: ch1.id, rev: 2 });
    expect(layout.scenes[1].locationId).toBeUndefined();
    expect(
      layout.locations.find((item) => item.id === locA.id)?.scenes,
    ).toEqual([{ sceneId: s1.id, x: 2, y: 3 }]);
  });

  it('fail closed: сцена ссылается на удалённую локацию', async () => {
    const { chapter, location, scene } = await seedLayout();
    await updateParty(t.party.id, (current) => ({ ...current, locations: [] }));
    const broken = await fresh();
    await fails(getPartyLayout(broken, t.gmUid), 409, 'broken_reference', {
      code: 'unknown_location',
      sceneId: scene.id,
      locationId: location.id,
    });
    // «Починить» ссылку переименованием главы нельзя: запись поверх
    // испорченной раскладки тоже fail closed.
    await fails(
      updateChapter(broken, t.gmUid, chapter.id, { name: 'И' }),
      409,
      'broken_reference',
      { code: 'unknown_location', sceneId: scene.id },
    );
  });
});
