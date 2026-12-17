/**
 * POST /api/import: холст локации. 5.3 переносит `cols`/`rows` как есть;
 * легаси 5.2 без холста получает `max(48,bbox)` × `max(32,bbox)` по
 * размещённым сценам; 5.3 без холста и сцена за холстом — `invalid_table`.
 */

import { describe, expect, it } from 'vitest';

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
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';

setupImportLayoutEnv();

function legacyLocation(overrides: Record<string, unknown> = {}) {
  return {
    ref: 'location1',
    chapterRef: 'chapter1',
    name: 'Замок',
    order: 0,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    scenes: [{ sceneIndex: 0, x: 30, y: 0 }],
    ...overrides,
  };
}

describe('POST /api/import: холст локации', () => {
  it('5.3: экспорт/импорт сохраняет cols/rows и расстановку', async () => {
    const owner = await registerAs('imp-canvas-roundtrip');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid, {
      chapterName: 'Акт I',
      locationName: 'Замок',
      cols: 72,
      rows: 48,
    });
    const scene = await createPlacedScene(
      party,
      owner.uid,
      'Мост',
      { kind: 'location', locationId: location.id, x: 24, y: 8 },
      { grid: { unit: 'ft', size: 5, cols: 24, rows: 24 } },
    );
    const table = await exportPartyTable(owner.cookie, party.id);
    expect(table.locations[0]).toMatchObject({ cols: 72, rows: 48 });

    const second = await registerAs('imp-canvas-roundtrip-second');
    const { party: imported } = await importPortableTable(second.cookie, table);
    expect(imported.locations).toHaveLength(1);
    expect(imported.locations[0]).toMatchObject({
      name: 'Замок',
      cols: 72,
      rows: 48,
      scenes: [{ x: 24, y: 8 }],
    });
    const { byName } = await importedScenes(imported, second.uid);
    expect(byName.get('Мост')?.locationId).toBe(imported.locations[0].id);
    expect(byName.get('Мост')?.grid).toEqual({
      cols: 24,
      rows: 24,
      unit: 'ft',
      size: 5,
    });
    expect(scene.grid.cols).toBe(24);
  });

  it('5.2 без холста: легаси-холст строится по bbox размещённых сцен', async () => {
    const owner = await registerAs('imp-canvas-legacy');
    const raw = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [legacyLocation()],
      scenes: [makeLayoutScene('Зал')],
      activeSceneIndex: 0,
      systemId: PARTY_TEST_SYSTEM,
    });
    const { party: imported } = await importLegacyTable(
      owner.cookie,
      raw,
      '5.2',
    );
    // Сцена 24×16 в (30,0): bbox 54×16 → cols=max(48,54)=54, rows=32.
    expect(imported.locations).toHaveLength(1);
    expect(imported.locations[0]).toMatchObject({
      cols: 54,
      rows: 32,
      scenes: [{ x: 30, y: 0 }],
    });
    const { byName } = await importedScenes(imported, owner.uid);
    expect(byName.get('Зал')?.locationId).toBe(imported.locations[0].id);
  });

  it('5.2 без холста и без сцен: локация получает 48×32', async () => {
    const owner = await registerAs('imp-canvas-legacy-empty');
    const raw = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [legacyLocation({ scenes: [] })],
      scenes: [],
      activeSceneIndex: undefined,
      systemId: PARTY_TEST_SYSTEM,
    });
    const { party: imported } = await importLegacyTable(
      owner.cookie,
      raw,
      '5.2',
    );
    expect(imported.locations[0]).toMatchObject({ cols: 48, rows: 32 });
  });

  it('5.3 без холста и сцена за холстом — 400 invalid_table', async () => {
    const owner = await registerAs('imp-canvas-invalid');
    const noCanvas = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [legacyLocation()],
      scenes: [makeLayoutScene('Зал')],
      activeSceneIndex: 0,
      systemId: PARTY_TEST_SYSTEM,
    });
    const missing = await importAs(owner.cookie, {
      metadata: meta('table', { version: '5.3' }),
      table: noCanvas,
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ reason: 'invalid_table' });

    const outside = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [legacyLocation({ cols: 48, rows: 32 })],
      scenes: [makeLayoutScene('Зал')],
      activeSceneIndex: 0,
      systemId: PARTY_TEST_SYSTEM,
    });
    const overflow = await importAs(owner.cookie, {
      metadata: meta('table', { version: '5.3' }),
      table: outside,
    });
    expect(overflow.status).toBe(400);
    const body = await overflow.json();
    expect(body).toMatchObject({ reason: 'invalid_table' });
    expect(body.error).toContain('не влезает в холст');
    expect(body.error).toContain('48×32');
  });
});
