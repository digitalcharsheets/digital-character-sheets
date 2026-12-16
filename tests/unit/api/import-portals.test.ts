import { describe, expect, it } from 'vitest';

import { getPartyScene, updatePartyScene } from '@/lib/parties';
import type { PortableTable } from '@/lib/portable-table';

import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import { importAs } from '@tests/support/export-import-api';
import {
  createChapterLocation,
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importLegacyTable,
  importPortableTable,
  newParty,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';

/**
 * Импорт порталов 5.2: цель-индекс мапится на новые `sc_…`, `po_` генерируется
 * заново; конфликт размещения не теряет сцены, а даёт
 * `location_scene_skipped` + `portal_restore_failed`. Легаси 5.1 без порталов
 * продолжает импортироваться.
 */

// Конфликт размещения ожидаем: импорт логирует отказ.
setupImportLayoutEnv({ muteImportErrors: true });

const PORTAL_ID = 'po_0000000001';

async function seedTableWithPortal() {
  const owner = await registerAs('imp-portal-owner');
  const party = await newParty(owner.uid);
  const { location } = await createChapterLocation(party, owner.uid, {
    chapterName: 'Акт I',
    locationName: 'Замок',
  });
  const entry = await createPlacedScene(party, owner.uid, 'Вход', {
    kind: 'location',
    locationId: location.id,
    x: 0,
    y: 0,
  });
  const exit = await createPlacedScene(party, owner.uid, 'Выход', {
    kind: 'location',
    locationId: location.id,
    x: 24,
    y: 0,
  });
  const current = await getPartyScene(party, owner.uid, entry.id);
  await updatePartyScene(
    party,
    owner.uid,
    entry.id,
    {
      portals: [
        {
          id: PORTAL_ID,
          targetSceneId: exit.id,
          x: 2,
          y: 3,
          label: 'Выход',
        },
      ],
    },
    current.rev,
  );
  const table = await exportPartyTable(owner.cookie, party.id);
  return { owner, party, table, entry, exit };
}

describe('POST /api/import: порталы 5.2', () => {
  it('восстанавливает портал на новые сцены: индекс → новый sc_…, новый po_…', async () => {
    const { table, entry, exit } = await seedTableWithPortal();
    expect(table.scenes?.[0].portals).toEqual([
      { targetSceneIndex: 1, x: 2, y: 3, label: 'Выход' },
    ]);
    expect(JSON.stringify(table)).not.toContain(PORTAL_ID);

    const second = await registerAs('imp-portal-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);

    const { byName } = await importedScenes(imported, second.uid);
    const importedEntry = byName.get('Вход')!;
    const importedExit = byName.get('Выход')!;
    expect(importedEntry.portals).toHaveLength(1);
    const restored = importedEntry.portals![0];
    expect(restored.id).toMatch(/^po_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(restored.id).not.toBe(PORTAL_ID);
    expect(restored.targetSceneId).toBe(importedExit.id);
    expect(restored.targetSceneId).not.toBe(exit.id);
    expect(restored).toMatchObject({ x: 2, y: 3, label: 'Выход' });
    // Сцена-источник получила новый id — портал не остался на старом.
    expect(importedEntry.id).not.toBe(entry.id);
    expect(importedEntry.locationId).toBe(importedExit.locationId);
    expect(importedExit.portals).toBeUndefined();
  });

  it('конфликт размещения цели: сцены остаются, портал не восстановлен, warning', async () => {
    const { table } = await seedTableWithPortal();
    // Цель не встанет в локацию: её позиция пересекается со сценой-источником.
    const raw = JSON.parse(JSON.stringify(table)) as PortableTable;
    raw.locations[0].scenes[1] = { sceneIndex: 1, x: 0, y: 0 };

    const second = await registerAs('imp-portal-conflict');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      raw,
    );
    const codes = body.warnings.map(
      (warning: { code: string }) => warning.code,
    );
    expect(codes).toContain('location_scene_skipped');
    expect(codes).toContain('portal_restore_failed');

    const { list, byName } = await importedScenes(imported, second.uid);
    // Обе сцены сохранены: содержимое важнее места.
    expect(list.scenes).toHaveLength(2);
    const entry = byName.get('Вход')!;
    const exit = byName.get('Выход')!;
    expect(entry.locationId).toBeDefined();
    expect(entry.portals).toBeUndefined();
    // Цель осталась созданной, но ушла в главу fallback.
    expect(exit.locationId).toBeUndefined();
    expect(exit.chapterId).toBe(imported.chapters[0].id);
  });
});

describe('POST /api/import: легаси 5.1 без порталов', () => {
  it('принимает 5.1-файл: сцены и расстановка как раньше, порталов нет', async () => {
    const { table } = await seedTableWithPortal();
    const legacy = JSON.parse(JSON.stringify(table)) as PortableTable;
    for (const scene of legacy.scenes ?? []) delete scene.portals;

    const second = await registerAs('imp-portal-legacy');
    const { body, party: imported } = await importLegacyTable(
      second.cookie,
      legacy,
      '5.1',
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    const { list, byName } = await importedScenes(imported, second.uid);
    expect(list.scenes).toHaveLength(2);
    expect(byName.get('Вход')!.portals).toBeUndefined();
    expect(byName.get('Выход')!.portals).toBeUndefined();
    expect(imported.locations[0].scenes).toHaveLength(2);
  });
});

describe('POST /api/import: портал на сцену в главе отклоняется разбором', () => {
  it('5.2-файл с порталом у сцены вне локации — invalid_table, ничего не создано', async () => {
    const { table } = await seedTableWithPortal();
    const raw = JSON.parse(JSON.stringify(table)) as PortableTable;
    // Переносим сцену-источник из локации в главу, оставив портал.
    raw.locations[0].scenes = raw.locations[0].scenes.filter(
      (placement) => placement.sceneIndex !== 0,
    );
    raw.scenes![0].chapterRef = raw.locations[0].chapterRef;

    const second = await registerAs('imp-portal-invalid');
    const res = await importAs(second.cookie, {
      metadata: meta('table', { version: '5.2' }),
      table: raw,
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.reason).toBe('invalid_table');
    expect(body.error).toContain('переходы допустимы только у сцены');
  });
});
