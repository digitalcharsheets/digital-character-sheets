/**
 * POST /api/import: главы, локации и расстановка 5.2, конфликты сетки/фона и
 * пересечения. Успешный базовый round-trip — в `import.test.ts`, сбои
 * глав/локаций/сцен — в `import-layout-failures.test.ts`, legacy 5.0 с
 * `folder` — в `import-legacy-folder.test.ts`.
 */

import { describe, expect, it } from 'vitest';

import { setPartyActiveScene } from '@/lib/parties';

import { registerAs } from '@tests/support/api-auth';
import {
  createChapterLocation,
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importPortableTable,
  newParty,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';

// Конфликт фона и пересечение ожидаемы: импорт логирует отказ размещения.
setupImportLayoutEnv({ muteImportErrors: true });

describe('POST /api/import: главы и локации 5.2', () => {
  it('переносит порядок, плотные номера и расстановку всех сцен', async () => {
    const owner = await registerAs('imp-layout-order');
    const party = await newParty(owner.uid);
    const castle = await createChapterLocation(party, owner.uid, {
      chapterName: 'Акт I',
    });
    const forest = await createChapterLocation(party, owner.uid, {
      chapterName: 'Акт II',
      locationName: 'Лес',
      unit: 'm',
      size: 2,
      background: 'paper',
    });
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'location',
      locationId: castle.location.id,
      x: 2,
      y: 3,
    });
    const prologue = await createPlacedScene(party, owner.uid, 'Пролог', {
      kind: 'chapter',
      chapterId: forest.chapter.id,
    });
    await createPlacedScene(
      party,
      owner.uid,
      'Тропа',
      { kind: 'location', locationId: forest.location.id, x: 0, y: 0 },
      { grid: { unit: 'm', size: 2 }, background: 'paper' },
    );
    await createPlacedScene(party, owner.uid, 'Финал', {
      kind: 'chapter',
      chapterId: castle.chapter.id,
    });
    await setPartyActiveScene(party, owner.uid, prologue.id);

    const table = await exportPartyTable(owner.cookie, party.id);
    expect(table.scenes!.map((scene) => scene.name)).toEqual([
      'Мост',
      'Пролог',
      'Тропа',
      'Финал',
    ]);
    expect(table.activeSceneIndex).toBe(1);

    // Файл не обязан быть отсортирован: импорт сам раскладывает по `order`
    // и присваивает плотные номера 0..n-1.
    const chapters = [...table.chapters].reverse();
    chapters[0].order = 5;
    chapters[1].order = 0;
    const locations = [...table.locations].reverse();
    locations[0].order = 9;
    locations[1].order = 1;
    const raw = { ...table, chapters, locations };

    const second = await registerAs('imp-layout-order-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      raw,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);

    expect(imported.chapters.map((c) => [c.name, c.order])).toEqual([
      ['Акт I', 0],
      ['Акт II', 1],
    ]);
    expect(imported.locations.map((l) => [l.name, l.order])).toEqual([
      ['Замок', 0],
      ['Лес', 1],
    ]);
    const [act1Id, act2Id] = imported.chapters.map((c) => c.id);
    const [castleId, forestId] = imported.locations.map((l) => l.id);
    expect(imported.locations[0]).toMatchObject({
      chapterId: act1Id,
      grid: { unit: 'ft', size: 5 },
      background: 'stone-dark',
    });
    expect(imported.locations[1]).toMatchObject({
      chapterId: act2Id,
      grid: { unit: 'm', size: 2 },
      background: 'paper',
    });

    const { list, byName } = await importedScenes(imported, second.uid);
    expect(list.scenes).toHaveLength(4);
    expect(imported.activeSceneId).toBe(byName.get('Пролог')!.id);
    expect(imported.locations[0].scenes).toEqual([
      { sceneId: byName.get('Мост')!.id, x: 2, y: 3 },
    ]);
    expect(imported.locations[1].scenes).toEqual([
      { sceneId: byName.get('Тропа')!.id, x: 0, y: 0 },
    ]);
    expect(byName.get('Мост')!.locationId).toBe(castleId);
    expect(byName.get('Тропа')!.locationId).toBe(forestId);
    expect(byName.get('Пролог')!.chapterId).toBe(act2Id);
    expect(byName.get('Финал')!.chapterId).toBe(act1Id);
  });

  it('переносит главу и локацию без сцен', async () => {
    const owner = await registerAs('imp-layout-empty');
    const party = await newParty(owner.uid);
    await createChapterLocation(party, owner.uid, {
      locationName: 'Пустой замок',
    });
    const table = await exportPartyTable(owner.cookie, party.id);
    expect(table.scenes).toBeUndefined();

    const second = await registerAs('imp-layout-empty-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(imported.chapters).toMatchObject([{ name: 'Акт I', order: 0 }]);
    expect(imported.locations).toMatchObject([
      {
        name: 'Пустой замок',
        order: 0,
        chapterId: imported.chapters[0].id,
        scenes: [],
      },
    ]);
    expect((await importedScenes(imported, second.uid)).list.scenes).toEqual(
      [],
    );
  });

  it('конфликт фона: сцена остаётся одиночной в главе, локация пуста', async () => {
    const owner = await registerAs('imp-layout-bg');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid);
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'location',
      locationId: location.id,
      x: 1,
      y: 1,
    });
    const table = await exportPartyTable(owner.cookie, party.id);
    // В файле сцена локации с другим фоном: импорт не размещает её.
    table.scenes![0].background = 'paper';

    const second = await registerAs('imp-layout-bg-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'location_scene_skipped',
      params: { table: 'Стол мастера', scene: 'Мост', location: 'Замок' },
    });
    expect(imported.locations[0].scenes).toEqual([]);
    const { byName } = await importedScenes(imported, second.uid);
    const detail = byName.get('Мост')!;
    expect(detail.background).toBe('paper');
    expect(detail.chapterId).toBe(imported.chapters[0].id);
    expect(detail.locationId).toBeUndefined();
    expect(imported.activeSceneId).toBe(detail.id);
  });

  it('пересечение: вторая сцена не размещается, но сохраняется в главе', async () => {
    const owner = await registerAs('imp-layout-overlap');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid);
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    await createPlacedScene(party, owner.uid, 'Зал', {
      kind: 'location',
      locationId: location.id,
      x: 24,
      y: 0,
    });
    const table = await exportPartyTable(owner.cookie, party.id);
    // Обе сцены в одной точке: валидатор размещения пропустит только первую.
    table.locations[0].scenes[1].x = 0;

    const third = await registerAs('imp-layout-overlap-second');
    const { body, party: imported } = await importPortableTable(
      third.cookie,
      table,
    );
    expect(body.warnings).toContainEqual({
      code: 'location_scene_skipped',
      params: { table: 'Стол мастера', scene: 'Зал', location: 'Замок' },
    });
    const { byName } = await importedScenes(imported, third.uid);
    expect(byName.size).toBe(2);
    expect(imported.locations[0].scenes).toEqual([
      { sceneId: byName.get('Мост')!.id, x: 0, y: 0 },
    ]);
    const hall = byName.get('Зал')!;
    expect(hall.locationId).toBeUndefined();
    expect(hall.chapterId).toBe(imported.chapters[0].id);
  });
});
