import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildBackupExport,
  buildTableExport,
  parseExportPayload,
} from '@/lib/export-utils';
import { newUid } from '@/lib/ids';
import {
  parsePortableTable,
  toPortableTable,
  type PortableScene,
} from '@/lib/portable-table';
import { SCENE_SCHEMA_VERSION } from '@/lib/scene';

import { removeDir, useTempDataDir } from '@tests/support';
import { meta } from '@tests/support/export-fixtures';
import {
  SCENE_GROUP_ID as GROUP_ID,
  makeTwoSceneLocationTable,
  SCENE_MATRIX_ROTATION,
  v6PathPrimitive,
  v7CurveScenePrimitives,
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

/**
 * Portable 5.6: экспорт пишет 5.6 и сохраняет сцены schema v8 (`arc`,
 * `path`-контуры L/C/A, `fillRule`, `groupId`, аффинная `matrix`, порталы);
 * импорт принимает 5.0–5.6: 5.6 переносится как есть (с `matrix`), 5.5 (v7)
 * поднимается до v8, 5.4 (v6) — `upgradeSceneV6`, 5.0–5.3 (v5) — цепочкой до
 * v8; минор новее текущего отклоняется.
 */

const DATE = new Date('2026-12-10T00:00:00.000Z');

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function portableMatrixScene(): PortableScene {
  return {
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    primitives: v8MatrixScenePrimitives(),
    tokens: [],
    visibleToPlayers: true,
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

describe('portable 5.6: формат и сцены v8', () => {
  it('экспорт пишет 5.6 в table/backup и сохраняет сцены v8 с matrix', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(8);
    const table = makePortableTable({ scenes: [portableMatrixScene()] });
    const tableEnvelope = buildTableExport(table, DATE);
    expect(tableEnvelope.metadata.version).toBe('5.6');
    const parsedTable = parseTable(table, '5.6');
    expect(parsedTable.ok).toBe(true);
    if (!parsedTable.ok) return;
    expect(parsedTable.metadata.version).toBe('5.6');
    expect(parsedTable.tables[0].scenes?.[0].primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
    expect(JSON.stringify(parsedTable.tables)).toContain('"matrix"');
    expect(JSON.stringify(parsedTable.tables)).toContain(
      `"matrix":[0,1,-1,0,12.5,-1.5]`,
    );

    const backup = buildBackupExport([], { tables: [table], now: DATE });
    expect(backup.metadata.version).toBe('5.6');
    // Старый 5.5-бэкап читается: версия конверта сохраняется как пришла.
    const oldBackup = parseExportPayload(
      { ...backup, metadata: { ...backup.metadata, version: '5.5' } },
      DATE,
    );
    expect(oldBackup.ok).toBe(true);
    if (!oldBackup.ok) return;
    expect(oldBackup.metadata.version).toBe('5.5');
    expect(oldBackup.tables).toHaveLength(1);
  });

  it('toPortableTable и parsePortableTable сохраняют v8-геометрию и matrix без потерь', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Кривые',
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
    expect(portable, 'сцена в переносимом столе').toBeDefined();
    expect(portable!.primitives).toEqual(v8MatrixScenePrimitives());
    // Версия/идентификаторы сцены в файл не пишутся: их выдаёт сервер.
    expect(portable).not.toHaveProperty('v');
    expect(portable).not.toHaveProperty('rev');
    expect(portable).not.toHaveProperty('id');
    const json = JSON.stringify(portable);
    expect(json).toContain(`"groupId":"${GROUP_ID}"`);
    expect(json).toContain('"kind":"arc"');
    expect(json).toContain('"fillRule":"evenodd"');
    expect(json).toContain(`"matrix":[${SCENE_MATRIX_ROTATION.join(',')}]`);

    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
    expect(parsed.table!.scenes?.[0].primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
  });

  it('5.6-таблица с arc/path/matrix и порталом проходит parseExportPayload', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...makeLayoutScene('Зал'),
          primitives: v8MatrixScenePrimitives(),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        makeLayoutScene('Соседний зал'),
      ],
    });
    const parsed = parseTable(portalTable, '5.6');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.6');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes[0].primitives).toEqual(v8MatrixScenePrimitives());
    expect(scenes[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);

    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.6' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
    expect(parsedPortable.table!.scenes?.[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
  });

  it('5.5-таблица с v7 arc/path читается как есть: апгрейд до v8 — на импорте', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...makeLayoutScene('Зал'),
          primitives: v7CurveScenePrimitives(),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        makeLayoutScene('Соседний зал'),
      ],
    });
    // 5.5 не знает matrix: v7-содержимое проходит разбор без изменений.
    const parsed = parseTable(portalTable, '5.5');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.5');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes[0].primitives).toEqual(v7CurveScenePrimitives());
    expect(JSON.stringify(scenes)).not.toContain('"matrix"');

    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.5' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].primitives).toEqual(
      v7CurveScenePrimitives(),
    );
  });

  it('5.4-таблица с v6-path читается как есть: апгрейд — на импорте', () => {
    const legacyPath = v6PathPrimitive({
      id: 'sp_0000000001',
      opacity: 1,
      width: 0.3,
      groupId: GROUP_ID,
    });
    const table = makePortableTable({
      scenes: [{ ...portableMatrixScene(), primitives: [legacyPath] }],
      activeSceneIndex: 0,
      chapters: [],
      locations: [],
    });
    const parsed = parseTable(table, '5.4');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.4');
    // Парсер файла не конвертирует сцены: v6-форма остаётся до import-layout.
    expect(parsed.tables[0].scenes?.[0].primitives).toEqual([legacyPath]);
    const json = JSON.stringify(parsed.tables);
    expect(json).toContain('"points"');
    expect(json).not.toContain('"contours"');
    expect(json).not.toContain('"fillRule"');
  });

  it('5.3-стол с v5-сценами и холстом принимается; 5.4/5.5/5.6 требуют холст', () => {
    const v5Primitives = [
      {
        id: 'sp_0000000001',
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 4, y: 3 },
        ],
      },
      {
        id: 'sp_0000000002',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
        ],
        width: 0.24,
      },
    ];
    const withCanvas = makeLayoutTable({
      scenes: [
        {
          ...makeLayoutScene('Старый зал', { chapterRef: 'chapter1' }),
          primitives: v5Primitives,
        },
        makeLayoutScene('Зал'),
      ],
    });
    const old = parseTable(withCanvas, '5.3');
    expect(old.ok).toBe(true);
    if (!old.ok) return;
    expect(old.metadata.version).toBe('5.3');
    expect(old.tables[0].scenes?.[0].primitives).toEqual(v5Primitives);

    // 5.4–5.6 — тот же контракт холста, что 5.3: без cols/rows — ошибка.
    const withoutCanvas = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [
        {
          ref: 'location1',
          chapterRef: 'chapter1',
          name: 'Замок',
          order: 0,
          grid: { unit: 'ft', size: 5 },
          background: 'stone-dark',
          scenes: [{ sceneIndex: 0, x: 0, y: 0 }],
        },
      ],
      scenes: [makeLayoutScene('Зал')],
      activeSceneIndex: 0,
    });
    for (const version of ['5.4', '5.5', '5.6']) {
      const modern = parseTable(withoutCanvas, version);
      expect(modern.ok, version).toBe(false);
      if (modern.ok) continue;
      expect(modern.reason, version).toBe('invalid_table');
      expect(modern.error, version).toContain('холст локации обязателен');
    }

    // 5.2 без холста получает легаси-холст по bbox (48×32 для сцены 24×16).
    const legacy = parseTable(withoutCanvas, '5.2');
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.tables[0].locations[0]).toMatchObject({
        cols: 48,
        rows: 32,
      });
    }
  });

  it('принимает 5.0–5.6, отклоняет минор новее текущего и чужие мажоры', () => {
    const table = makePortableTable();
    for (const version of ['5.0', '5.1', '5.2', '5.3', '5.4', '5.5', '5.6']) {
      const parsed = parseTable(table, version);
      expect(parsed.ok, version).toBe(true);
      if (parsed.ok) expect(parsed.metadata.version, version).toBe(version);
    }
    for (const version of ['5.7', '6.0', '4.1']) {
      const parsed = parseTable(table, version);
      expect(parsed.ok, version).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.reason, version).toBe('unsupported_version');
      expect(parsed.error, version).toContain('5.x');
    }
  });
});
