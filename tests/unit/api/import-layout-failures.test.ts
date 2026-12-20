/**
 * POST /api/import: fail-soft раскладки. Сбой главы/локации/размещения даёт
 * warning и не роняет остальные сущности; сцена остаётся сохранённой, а
 * активная выбирается по исходному индексу в файле, а не по числу успешно
 * созданных сцен.
 */

import { describe, expect, it, vi } from 'vitest';

import {
  createChapter,
  createLocation,
  placeScene,
  setPartyActiveScene,
} from '@/lib/parties';

import { registerAs } from '@tests/support/api-auth';
import {
  createChapterLocation,
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importPortableTable,
  newParty,
  sceneByName,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';

vi.mock('@/lib/parties', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties')>();
  return {
    ...actual,
    createChapter: vi.fn(actual.createChapter),
    createLocation: vi.fn(actual.createLocation),
    placeScene: vi.fn(actual.placeScene),
  };
});

// Сбои здесь ожидаемы: импорт логирует их JSON-событием в console.error.
setupImportLayoutEnv({ muteImportErrors: true });

describe('POST /api/import: сбои раскладки', () => {
  it('сбой главы: локация и сцены сохранены без родителя, активная не потеряна', async () => {
    const owner = await registerAs('imp-fail-chapter');
    const party = await newParty(owner.uid);
    const { chapter, location } = await createChapterLocation(party, owner.uid);
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    const prologue = await createPlacedScene(party, owner.uid, 'Пролог', {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    await setPartyActiveScene(party, owner.uid, prologue.id);
    const table = await exportPartyTable(owner.cookie, party.id);

    // Первая (и единственная) глава не создаётся: локация без главы тоже.
    vi.mocked(createChapter).mockRejectedValueOnce(new Error('boom'));

    const second = await registerAs('imp-fail-chapter-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'chapter_restore_failed',
      params: { table: 'Стол мастера', title: 'Акт I' },
    });
    expect(body.warnings).toContainEqual({
      code: 'location_restore_failed',
      params: { table: 'Стол мастера', title: 'Замок' },
    });
    expect(body.warnings).toContainEqual({ code: 'copy_on_repeat' });
    expect(imported.chapters).toEqual([]);
    expect(imported.locations).toEqual([]);
    const { list } = await importedScenes(imported, second.uid);
    expect(list.scenes).toHaveLength(2);
    const bridgeDetail = await sceneByName(imported, second.uid, 'Мост');
    expect(bridgeDetail.chapterId).toBeUndefined();
    expect(bridgeDetail.locationId).toBeUndefined();
    // Активная — «Пролог» (индекс 1 в файле), хотя глав/локаций нет.
    expect(imported.activeSceneId).toBe(
      (await sceneByName(imported, second.uid, 'Пролог')).id,
    );
  });

  it('сбой локации: глава и сцена сохранены, сцена становится одиночной в главе', async () => {
    const owner = await registerAs('imp-fail-location');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid);
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    const table = await exportPartyTable(owner.cookie, party.id);

    vi.mocked(createLocation).mockRejectedValueOnce(new Error('boom'));

    const second = await registerAs('imp-fail-location-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'location_restore_failed',
      params: { table: 'Стол мастера', title: 'Замок' },
    });
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_place_failed' }),
    );
    expect(imported.chapters).toHaveLength(1);
    expect(imported.locations).toEqual([]);
    const detail = await sceneByName(imported, second.uid, 'Мост');
    expect(detail.chapterId).toBe(imported.chapters[0].id);
    expect(detail.locationId).toBeUndefined();
    expect(imported.activeSceneId).toBe(detail.id);
  });

  it('сбой размещения в главе: сцена сохранена без родителя с warning', async () => {
    const owner = await registerAs('imp-fail-place');
    const party = await newParty(owner.uid);
    const chapter = await createChapter(party, owner.uid, { name: 'Акт I' });
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'chapter',
      chapterId: chapter.chapter.id,
    });
    const table = await exportPartyTable(owner.cookie, party.id);

    vi.mocked(placeScene).mockRejectedValueOnce(new Error('boom'));

    const second = await registerAs('imp-fail-place-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'scene_place_failed',
      params: { table: 'Стол мастера', scene: 'Мост' },
    });
    expect(imported.chapters).toHaveLength(1);
    const detail = await sceneByName(imported, second.uid, 'Мост');
    expect(detail.chapterId).toBeUndefined();
    expect(imported.activeSceneId).toBe(detail.id);
  });

  it('сбой сцены: warning, остальные сцены и активная по исходному индексу', async () => {
    const owner = await registerAs('imp-fail-scene');
    const party = await newParty(owner.uid);
    await createPlacedScene(party, owner.uid, 'Плохая', { kind: 'none' });
    const good = await createPlacedScene(party, owner.uid, 'Хорошая', {
      kind: 'none',
    });
    await setPartyActiveScene(party, owner.uid, good.id);
    const table = await exportPartyTable(owner.cookie, party.id);
    // Парсер проверяет только форму сетки; сервис сцен отвергнет cols=2.
    table.scenes![0].grid.cols = 2;

    const second = await registerAs('imp-fail-scene-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'scene_restore_failed',
      params: { table: 'Стол мастера', scene: 'Плохая' },
    });
    const { list } = await importedScenes(imported, second.uid);
    expect(list.scenes.map((scene) => scene.name)).toEqual(['Хорошая']);
    expect(imported.activeSceneId).toBe(
      (await sceneByName(imported, second.uid, 'Хорошая')).id,
    );
  });
});
