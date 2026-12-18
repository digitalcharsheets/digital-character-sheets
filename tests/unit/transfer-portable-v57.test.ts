import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildBackupExport,
  buildTableExport,
  EXPORT_FORMAT_VERSION,
  parseExportPayload,
} from '@/lib/export-utils';
import { newUid } from '@/lib/ids';
import {
  parsePortableTable,
  toPortableTable,
  type PortableScene,
  type PortableTable,
} from '@/lib/portable-table';
import { SCENE_SCHEMA_VERSION } from '@/lib/scene';

import { removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import {
  importedScenes,
  importLegacyTable,
} from '@tests/support/import-layout-fixtures';
import {
  makeTwoSceneLocationTable,
  SCENE_MATRIX_ROTATION,
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Portable 5.7: экспорт пишет 5.7 и сцены schema v9 (`texture` off|soft|strong
 * обязательна, `matrix`/`arc`/`path`/порталы сохраняются); 5.7 без `texture`
 * или с чужим значением — `invalid_table`; импорт 5.7 переносит `texture` как
 * есть, а 5.6 (v8) поднимается до v9 с `texture: 'off'` и без потери `matrix`.
 * Чтение 5.0–5.6 и проверка старых форм — в `transfer-portable-v56.test.ts`.
 */

const DATE = new Date('2026-12-10T00:00:00.000Z');
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function matrixSceneWith(
  name: string,
  texture: 'off' | 'soft' | 'strong' = 'soft',
  overrides: Record<string, unknown> = {},
): PortableScene {
  return {
    ...makeLayoutScene(name, { texture }),
    primitives: v8MatrixScenePrimitives(),
    ...overrides,
  };
}

function parseTable(
  table: unknown,
  version: string,
): ReturnType<typeof parseExportPayload> {
  return parseExportPayload(
    {
      metadata: meta('table', { version }),
      table: JSON.parse(JSON.stringify(table)),
    },
    DATE,
  );
}

describe('portable 5.7: формат, texture и round-trip v9', () => {
  it('экспорт пишет 5.7 в table/backup и сохраняет texture, matrix и порталы', async () => {
    expect(EXPORT_FORMAT_VERSION).toBe('5.7');
    expect(SCENE_SCHEMA_VERSION).toBe(9);
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Кривые',
      texture: 'strong',
      primitives: v8MatrixScenePrimitives(),
      visibleToPlayers: true,
    });
    const table = toPortableTable({
      party: { ...party, sceneOrder: [scene.id], activeSceneId: scene.id },
      ownerUid: party.ownerUid,
      notes: [],
      shared: [],
      journal: [],
      scenes: [scene],
    });
    const portable = table.scenes?.[0];
    expect(portable).toMatchObject({ texture: 'strong' });
    expect(portable!.primitives).toEqual(v8MatrixScenePrimitives());
    expect(portable).not.toHaveProperty('v');
    expect(portable).not.toHaveProperty('rev');
    expect(JSON.stringify(portable)).toContain(
      `"matrix":[${SCENE_MATRIX_ROTATION.join(',')}]`,
    );
    expect(JSON.stringify(portable)).toContain('"texture":"strong"');

    const envelope = buildTableExport(table, DATE);
    expect(envelope.metadata.version).toBe('5.7');
    const parsedTable = parseExportPayload(
      JSON.parse(JSON.stringify(envelope)),
      DATE,
    );
    expect(parsedTable.ok).toBe(true);
    if (!parsedTable.ok) return;
    expect(parsedTable.metadata.version).toBe('5.7');
    expect(parsedTable.tables[0].scenes?.[0]).toEqual(portable);

    const backup = buildBackupExport([], { tables: [table], now: DATE });
    expect(backup.metadata.version).toBe('5.7');
    const parsedBackup = parseExportPayload(
      JSON.parse(JSON.stringify(backup)),
      DATE,
    );
    expect(parsedBackup.ok).toBe(true);
    if (!parsedBackup.ok) return;
    expect(parsedBackup.tables[0].scenes?.[0].texture).toBe('strong');
    // Старый конверт 5.6 с тем же столом читается, версия остаётся как пришла.
    const oldBackup = parseExportPayload(
      { ...backup, metadata: { ...backup.metadata, version: '5.6' } },
      DATE,
    );
    expect(oldBackup.ok).toBe(true);
    if (!oldBackup.ok) return;
    expect(oldBackup.metadata.version).toBe('5.6');
    // 5.6: texture не читается — сцена получает off.
    expect(oldBackup.tables[0].scenes?.[0].texture).toBe('off');
  });

  it('toPortableTable → parsePortableTable: texture off/soft/strong и matrix без потерь', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scenes = (['off', 'soft', 'strong'] as const).map((texture, index) =>
      makeTestScene({
        id: `sc_000000000${index + 1}`,
        name: `Сцена ${texture}`,
        texture,
        primitives: index === 2 ? v8MatrixScenePrimitives() : [],
      }),
    );
    const table = toPortableTable({
      party: {
        ...party,
        sceneOrder: scenes.map((scene) => scene.id),
        activeSceneId: scenes[0].id,
      },
      ownerUid: party.ownerUid,
      notes: [],
      shared: [],
      journal: [],
      scenes,
    });
    expect(table.scenes?.map((scene) => scene.texture)).toEqual([
      'off',
      'soft',
      'strong',
    ]);
    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
    expect(parsed.table!.scenes?.[2].primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
  });

  it('5.7-таблица с texture soft/strong, matrix и порталом проходит parseExportPayload', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...matrixSceneWith('Зал', 'soft'),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        matrixSceneWith('Соседний зал', 'strong'),
      ],
    });
    const parsed = parseTable(portalTable, '5.7');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.7');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes.map((scene) => scene.texture)).toEqual(['soft', 'strong']);
    expect(scenes[0].primitives).toEqual(v8MatrixScenePrimitives());
    expect(scenes[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.7' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].texture).toBe('soft');
  });

  it('5.7 без texture и с чужим texture — invalid_table, без разбора сцены', () => {
    const { texture: _off, ...withoutTexture } = matrixSceneWith('Зал');
    const noTexture = parseTable(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [
          withoutTexture as PortableScene,
          makeLayoutScene('Соседний зал'),
        ],
      }),
      '5.7',
    );
    expect(noTexture.ok).toBe(false);
    if (noTexture.ok) return;
    expect(noTexture.reason).toBe('invalid_table');
    expect(noTexture.error).toContain('texture');
    expect(noTexture.error).toContain('обязательна');

    for (const bad of ['hard', '', 'OFF', null, 42]) {
      const withBad = parseTable(
        makeTwoSceneLocationTable({
          systemId: 'test-system',
          scenes: [
            matrixSceneWith('Зал', 'soft', { texture: bad }),
            makeLayoutScene('Соседний зал'),
          ],
        }),
        '5.7',
      );
      expect(withBad.ok, String(bad)).toBe(false);
      if (withBad.ok) continue;
      expect(withBad.reason, String(bad)).toBe('invalid_table');
      expect(withBad.error, String(bad)).toContain('texture');
    }
  });

  it('5.7-бэкап с texture читается; 5.8+/6.0/4.1 отклоняются по версии', () => {
    const table = makeLayoutTable({
      chapters: [],
      locations: [],
      scenes: [matrixSceneWith('Зал', 'strong')],
      activeSceneIndex: 0,
    }) as unknown as PortableTable;
    const backup = buildBackupExport([], {
      tables: [table],
      now: DATE,
    });
    backup.metadata.version = '5.7';
    const parsed = parseExportPayload(JSON.parse(JSON.stringify(backup)), DATE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.tables[0].scenes?.[0].texture).toBe('strong');

    for (const version of ['5.8', '6.0', '4.1']) {
      const rejected = parseTable(table, version);
      expect(rejected.ok, version).toBe(false);
      if (rejected.ok) continue;
      expect(rejected.reason, version).toBe('unsupported_version');
      expect(rejected.error, version).toContain('5.x');
    }
  });
});

describe('POST /api/import: portable 5.7 и 5.6 → v9', () => {
  it('5.6-таблица с matrix импортируется как v9 с texture off и без потери matrix', async () => {
    const owner = await registerAs('imp-v56-to-v9');
    const { texture: _stray, ...withoutTexture } = matrixSceneWith(
      'Матрицы',
      'soft',
    );
    const table = makeTwoSceneLocationTable({
      systemId: PARTY_TEST_SYSTEM,
      scenes: [
        withoutTexture as PortableScene,
        makeLayoutScene('Соседний зал'),
      ],
    });
    const { body, party } = await importLegacyTable(owner.cookie, table, '5.6');
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    const { byName } = await importedScenes(party, owner.uid);
    const scene = byName.get('Матрицы')!;
    expect(scene.v).toBe(9);
    expect(scene.texture).toBe('off');
    expect(scene.primitives).toEqual(v8MatrixScenePrimitives());
    expect(JSON.stringify(scene)).toContain('"matrix"');
  });

  it('5.7-таблица импортируется с texture soft/strong как есть', async () => {
    const owner = await registerAs('imp-v57-texture');
    const table = makeTwoSceneLocationTable({
      systemId: PARTY_TEST_SYSTEM,
      scenes: [
        {
          ...matrixSceneWith('Зал', 'soft'),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        matrixSceneWith('Соседний зал', 'strong'),
      ],
    });
    const { body, party } = await importLegacyTable(owner.cookie, table, '5.7');
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    const { byName } = await importedScenes(party, owner.uid);
    const scene = byName.get('Зал')!;
    expect(scene.v).toBe(9);
    expect(scene.texture).toBe('soft');
    expect(scene.primitives).toEqual(v8MatrixScenePrimitives());
    expect(byName.get('Соседний зал')!.texture).toBe('strong');
    expect(scene.portals).toHaveLength(1);
  });
});
