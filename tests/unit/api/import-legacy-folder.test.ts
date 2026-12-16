/**
 * POST /api/import: legacy 5.0 без `chapters`/`locations`. Папки сцен
 * (`folder`) конвертируются в главы без потерь; файл без папок даёт пустую
 * структуру и сцены без родителя.
 */

import { describe, expect, it } from 'vitest';

import { createChapter } from '@/lib/parties';
import type { PortableTable } from '@/lib/portable-table';

import { registerAs } from '@tests/support/api-auth';
import {
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importLegacyTable,
  newParty,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';

setupImportLayoutEnv();

/** Превратить 5.2-стол (с layout) в legacy 5.0: без структуры, с папками у сцен. */
function toLegacyTable(
  table: PortableTable,
  folders: Record<number, string | undefined>,
) {
  const {
    chapters: _chapters,
    locations: _locations,
    ...rest
  } = structuredClone(table);
  return {
    ...rest,
    scenes: (table.scenes ?? []).map((scene, index) => {
      const { chapterRef: _chapterRef, ...withoutParent } = scene;
      const folder = folders[index];
      return folder === undefined
        ? withoutParent
        : { ...withoutParent, folder };
    }),
  };
}

describe('POST /api/import: legacy 5.0 с folder', () => {
  it('folder сцен превращается в главы; сцены без папки остаются без родителя', async () => {
    const owner = await registerAs('imp-layout-legacy');
    const party = await newParty(owner.uid);
    const act1 = await createChapter(party, owner.uid, { name: 'Акт I' });
    const act2 = await createChapter(party, owner.uid, { name: 'Акт II' });
    await createPlacedScene(party, owner.uid, 'Мост', {
      kind: 'chapter',
      chapterId: act1.chapter.id,
    });
    await createPlacedScene(party, owner.uid, 'Зал', {
      kind: 'chapter',
      chapterId: act2.chapter.id,
    });
    await createPlacedScene(party, owner.uid, 'Поле', { kind: 'none' });
    await createPlacedScene(party, owner.uid, 'Двор', {
      kind: 'chapter',
      chapterId: act1.chapter.id,
    });

    const table = await exportPartyTable(owner.cookie, party.id);
    const legacy = toLegacyTable(table, {
      0: ' Акт I ',
      1: 'Акт II',
      3: 'Акт I',
    });
    expect(JSON.stringify(legacy)).not.toContain('chapterRef');

    const second = await registerAs('imp-layout-legacy-second');
    const { body, party: imported } = await importLegacyTable(
      second.cookie,
      legacy,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(imported.locations).toEqual([]);
    expect(imported.chapters.map((c) => [c.name, c.order])).toEqual([
      ['Акт I', 0],
      ['Акт II', 1],
    ]);
    const [firstId, secondId] = imported.chapters.map((c) => c.id);
    const { byName } = await importedScenes(imported, second.uid);
    expect(byName.get('Мост')!.chapterId).toBe(firstId);
    expect(byName.get('Зал')!.chapterId).toBe(secondId);
    expect(byName.get('Поле')!.chapterId).toBeUndefined();
    expect(byName.get('Двор')!.chapterId).toBe(firstId);
    expect(imported.activeSceneId).toBe(byName.get('Мост')!.id);
  });

  it('5.0 без папок даёт пустые chapters/locations и сцены без родителя', async () => {
    const owner = await registerAs('imp-layout-flat');
    const party = await newParty(owner.uid);
    await createPlacedScene(party, owner.uid, 'Мост', { kind: 'none' });
    await createPlacedScene(party, owner.uid, 'Зал', { kind: 'none' });
    const table = await exportPartyTable(owner.cookie, party.id);
    const legacy = toLegacyTable(table, {});

    const second = await registerAs('imp-layout-flat-second');
    const { body, party: imported } = await importLegacyTable(
      second.cookie,
      legacy,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(imported.chapters).toEqual([]);
    expect(imported.locations).toEqual([]);
    const { list, byName } = await importedScenes(imported, second.uid);
    expect(list.scenes).toHaveLength(2);
    for (const scene of byName.values()) {
      expect(scene.chapterId).toBeUndefined();
      expect(scene.locationId).toBeUndefined();
    }
    expect(imported.activeSceneId).toBe(byName.get('Мост')!.id);
  });
});
