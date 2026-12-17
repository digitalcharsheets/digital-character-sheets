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
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

/**
 * Portable 5.4: экспорт пишет 5.4 и сохраняет сцены schema v6 (`path`,
 * `groupId`), старые 5.3-конверты с v5-содержимым сцен принимаются, а 5.4
 * требует холст локации так же, как 5.3.
 */

const GROUP_ID = 'grp_0000000001';
const DATE = new Date('2026-12-10T00:00:00.000Z');

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

/** Сцена v6 с path/groupId: проверяет, что трансфер не теряет новые поля. */
function curveScenePrimitives(): PortableScene['primitives'] {
  return [
    {
      id: 'sp_0000000001',
      kind: 'path',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
        { x: 5, y: 1 },
      ],
      closed: false,
      width: 0.3,
      groupId: GROUP_ID,
      dash: true,
      dashSpacing: 2,
      label: 'Стена',
    },
    {
      id: 'sp_0000000002',
      kind: 'path',
      role: 'water',
      opacity: 0.8,
      points: [
        { x: 6, y: 6 },
        { x: 10, y: 6 },
        { x: 10, y: 9 },
      ],
      closed: true,
      groupId: GROUP_ID,
    },
    {
      id: 'sp_0000000003',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 12,
      y: 2,
      w: 3,
      h: 2,
      groupId: GROUP_ID,
    },
    {
      id: 'sp_0000000004',
      kind: 'label',
      x: 2,
      y: 3,
      text: 'Вход',
      opacity: 1,
      groupId: GROUP_ID,
    },
  ];
}

function portableCurveScene(): PortableScene {
  return {
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    primitives: curveScenePrimitives(),
    tokens: [],
    visibleToPlayers: true,
  };
}

describe('portable 5.4: формат и сцены v6', () => {
  it('экспорт пишет 5.4 в table/backup и принимает 5.3–5.4', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(6);
    const table = makePortableTable({ scenes: [portableCurveScene()] });
    const tableEnvelope = buildTableExport(table, DATE);
    expect(tableEnvelope.metadata.version).toBe('5.4');
    const parsedTable = parseExportPayload(tableEnvelope, DATE);
    expect(parsedTable.ok).toBe(true);
    if (!parsedTable.ok) return;
    expect(parsedTable.metadata.version).toBe('5.4');
    expect(parsedTable.tables[0].scenes?.[0].primitives).toEqual(
      curveScenePrimitives(),
    );

    const backup = buildBackupExport([], { tables: [table], now: DATE });
    expect(backup.metadata.version).toBe('5.4');
    const oldBackup = parseExportPayload(
      {
        ...backup,
        metadata: { ...backup.metadata, version: '5.3' },
      },
      DATE,
    );
    expect(oldBackup.ok).toBe(true);
    if (!oldBackup.ok) return;
    expect(oldBackup.metadata.version).toBe('5.3');
    expect(oldBackup.tables).toHaveLength(1);
  });

  it('toPortableTable и parsePortableTable сохраняют path и groupId без потерь', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Кривые',
      primitives: curveScenePrimitives(),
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
    expect(portable!.primitives).toEqual(curveScenePrimitives());
    // Версия/идентификаторы сцены в файл не пишутся: их выдаёт сервер.
    expect(portable).not.toHaveProperty('v');
    expect(portable).not.toHaveProperty('rev');
    expect(portable).not.toHaveProperty('id');
    expect(JSON.stringify(portable)).toContain(`"groupId":"${GROUP_ID}"`);
    expect(JSON.stringify(portable)).toContain('"kind":"path"');
    expect(JSON.stringify(portable)).toContain('"closed":true');

    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
    expect(parsed.table!.scenes?.[0].primitives).toEqual(
      curveScenePrimitives(),
    );
  });

  it('5.4-таблица с path/groupId проходит parseExportPayload', () => {
    const table = makePortableTable({
      scenes: [portableCurveScene()],
      activeSceneIndex: 0,
    });
    const parsed = parseExportPayload(
      {
        metadata: meta('table', { version: '5.4' }),
        table: JSON.parse(JSON.stringify(table)),
      },
      DATE,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.4');
    expect(parsed.tables[0].scenes?.[0].primitives).toEqual(
      curveScenePrimitives(),
    );
  });

  it('старый 5.3-стол с v5-сценами и холстом принимается, 5.4 требует холст', () => {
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
      {
        id: 'sp_0000000003',
        kind: 'label',
        x: 3,
        y: 3,
        text: 'Старый зал',
        opacity: 1,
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
    const old = parseExportPayload(
      {
        metadata: meta('table', { version: '5.3' }),
        table: JSON.parse(JSON.stringify(withCanvas)),
      },
      DATE,
    );
    expect(old.ok).toBe(true);
    if (!old.ok) return;
    expect(old.metadata.version).toBe('5.3');
    expect(old.tables[0].scenes?.[0].primitives).toEqual(v5Primitives);
    // В 5.3-файле не может быть path/groupId: это поля schema v6.
    expect(JSON.stringify(old.tables)).not.toContain('"groupId"');
    expect(JSON.stringify(old.tables)).not.toContain('"kind":"path"');

    // 5.4 — тот же контракт холста, что 5.3: локация без cols/rows отвергается.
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
    const modern = parseExportPayload(
      {
        metadata: meta('table', { version: '5.4' }),
        table: JSON.parse(JSON.stringify(withoutCanvas)),
      },
      DATE,
    );
    expect(modern.ok).toBe(false);
    if (modern.ok) return;
    expect(modern.reason).toBe('invalid_table');
    expect(modern.error).toContain('холст локации обязателен');
  });
});
