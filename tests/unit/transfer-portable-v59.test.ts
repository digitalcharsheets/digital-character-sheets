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
import {
  makeTwoSceneLocationTable,
  SCENE_MATRIX_ROTATION,
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';
import {
  GROUPED_TOKENS,
  groupedScene,
  matrixSceneWith,
  parsePortableExport,
  PORTABLE_DATE,
  TOKEN_GROUP,
} from '@tests/support/portable-v58-fixtures';
import {
  PRE_WIDTH_VERSIONS,
  V59_TOKEN_GROUP,
  WIDTH_VALUES,
  widthScenePrimitives,
  widthSceneWith,
} from '@tests/support/portable-v59-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Portable 5.9: экспорт пишет 5.9 и сцены schema v11 (`texture`, `matrix`/
 * `arc`/`path`/порталы, `groupId` токенов и `width` 0.1–2 у всех фигур,
 * включая rect/ellipse/polygon/замкнутую arc, сохраняются); 5.9 без
 * `texture` или с чужим значением — `invalid_table`; `groupId` токена
 * допустим с 5.8, а `width` новых фигур — только с 5.9 (в 5.0–5.8 —
 * `invalid_table`). Импорт 5.9/5.8/5.7 → v11 — в
 * `tests/unit/api/import-scenes-v59.test.ts` и `import-scenes-v58.test.ts`;
 * чтение 5.0–5.6 — в `transfer-portable-v56.test.ts`.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('portable 5.9: формат, width, texture, группы и round-trip v11', () => {
  it('экспорт пишет 5.10 в table/backup и сохраняет width, texture, matrix, порталы и группы', async () => {
    expect(EXPORT_FORMAT_VERSION).toBe('5.10');
    expect(SCENE_SCHEMA_VERSION).toBe(11);
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Толстые стены',
      texture: 'strong',
      primitives: widthScenePrimitives() as never,
      tokens: GROUPED_TOKENS as PortableScene['tokens'],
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
    expect(portable!.tokens.map((token) => token.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
      undefined,
    ]);
    expect(portable!.primitives).toEqual(widthScenePrimitives());
    expect(portable).not.toHaveProperty('v');
    expect(portable).not.toHaveProperty('rev');
    const raw = JSON.stringify(portable);
    expect(raw).toContain(`"matrix":[${SCENE_MATRIX_ROTATION.join(',')}]`);
    expect(raw).toContain('"texture":"strong"');
    expect(raw).toContain(`"groupId":"${TOKEN_GROUP}"`);
    expect(raw).toContain('"width":1.5');
    expect(raw).toContain('"width":0.75');

    const envelope = buildTableExport(table, PORTABLE_DATE);
    expect(envelope.metadata.version).toBe('5.10');
    const parsedTable = parseExportPayload(
      JSON.parse(JSON.stringify(envelope)),
      PORTABLE_DATE,
    );
    expect(parsedTable.ok).toBe(true);
    if (!parsedTable.ok) return;
    expect(parsedTable.metadata.version).toBe('5.10');
    expect(parsedTable.tables[0].scenes?.[0]).toEqual(portable);

    const backup = buildBackupExport([], {
      tables: [table],
      now: PORTABLE_DATE,
    });
    expect(backup.metadata.version).toBe('5.10');
    const parsedBackup = parseExportPayload(
      JSON.parse(JSON.stringify(backup)),
      PORTABLE_DATE,
    );
    expect(parsedBackup.ok).toBe(true);
    if (!parsedBackup.ok) return;
    expect(parsedBackup.tables[0].scenes?.[0].texture).toBe('strong');
    expect(parsedBackup.tables[0].scenes?.[0].tokens[0].groupId).toBe(
      TOKEN_GROUP,
    );
    expect(
      parsedBackup.tables[0].scenes?.[0].primitives.map((item) =>
        'width' in item ? item.width : undefined,
      ),
    ).toEqual(WIDTH_VALUES);
  });

  it('toPortableTable → parsePortableTable: texture, matrix, width и группы без потерь', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scenes = (['off', 'soft', 'strong'] as const).map((texture, index) =>
      makeTestScene({
        id: `sc_000000000${index + 1}`,
        name: `Сцена ${texture}`,
        texture,
        primitives:
          index === 2
            ? (widthScenePrimitives() as never)
            : ([v8MatrixScenePrimitives()[0]] as never),
        tokens: index === 2 ? (GROUPED_TOKENS as PortableScene['tokens']) : [],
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
      widthScenePrimitives(),
    );
    expect(parsed.table!.scenes?.[2].tokens.map((t) => t.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
      undefined,
    ]);
  });

  it('5.9-таблица с texture, width, matrix, порталом и группой проходит parseExportPayload', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...widthSceneWith('Зал', 'soft'),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        widthSceneWith('Соседний зал', 'strong'),
      ],
    });
    const parsed = parsePortableExport(portalTable, '5.9');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.9');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes.map((scene) => scene.texture)).toEqual(['soft', 'strong']);
    expect(scenes[0].primitives).toEqual(widthScenePrimitives());
    expect(scenes[0].tokens[0].groupId).toBe(V59_TOKEN_GROUP);
    expect(scenes[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.9' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].tokens[0].groupId).toBe(
      V59_TOKEN_GROUP,
    );
  });

  it('5.9 без texture и с чужим texture — invalid_table, без разбора сцены', () => {
    const { texture: _off, ...withoutTexture } = widthSceneWith('Зал');
    const noTexture = parsePortableExport(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [
          withoutTexture as PortableScene,
          makeLayoutScene('Соседний зал'),
        ],
      }),
      '5.9',
    );
    expect(noTexture.ok).toBe(false);
    if (noTexture.ok) return;
    expect(noTexture.reason).toBe('invalid_table');
    expect(noTexture.error).toContain('texture');
    expect(noTexture.error).toContain('обязательна');

    for (const bad of ['hard', '', 'OFF', null, 42]) {
      const withBad = parsePortableExport(
        makeTwoSceneLocationTable({
          systemId: 'test-system',
          scenes: [
            { ...widthSceneWith('Зал', 'soft'), texture: bad } as PortableScene,
            makeLayoutScene('Соседний зал'),
          ],
        }),
        '5.9',
      );
      expect(withBad.ok, String(bad)).toBe(false);
      if (withBad.ok) continue;
      expect(withBad.reason, String(bad)).toBe('invalid_table');
      expect(withBad.error, String(bad)).toContain('texture');
    }
  });

  it('width у rect/ellipse/polygon/замкнутой arc допустим только с 5.9', () => {
    for (const version of PRE_WIDTH_VERSIONS) {
      const parsed = parsePortableExport(
        makeTwoSceneLocationTable({
          systemId: 'test-system',
          scenes: [
            widthSceneWith('Зал', 'soft'),
            makeLayoutScene('Соседний зал'),
          ],
        }),
        version,
      );
      expect(parsed.ok, version).toBe(false);
      if (parsed.ok) return;
      expect(parsed.reason, version).toBe('invalid_table');
      expect(parsed.error, version).toContain('5.9');
      expect(parsed.error, version).toContain('width');
    }
    // 5.9 с width новых фигур — валидно.
    const ok = parsePortableExport(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [
          widthSceneWith('Зал', 'soft'),
          makeLayoutScene('Соседний зал'),
        ],
      }),
      '5.9',
    );
    expect(ok.ok).toBe(true);
    // В 5.8 width у polyline/открытой arc/path был и раньше — он не ошибка.
    const legacyWidth = parsePortableExport(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [
          matrixSceneWith('Зал', 'soft'),
          makeLayoutScene('Соседний зал'),
        ],
      }),
      '5.8',
    );
    expect(legacyWidth.ok).toBe(true);
  });

  it('groupId токена допустим только с 5.8: в 5.7/5.6/5.0 — invalid_table', () => {
    for (const version of ['5.0', '5.6', '5.7']) {
      const withGroup = parsePortableExport(
        makeTwoSceneLocationTable({
          systemId: 'test-system',
          scenes: [
            groupedScene('Зал', 'soft'),
            makeLayoutScene('Соседний зал'),
          ],
        }),
        version,
      );
      expect(withGroup.ok, version).toBe(false);
      if (withGroup.ok) continue;
      expect(withGroup.reason, version).toBe('invalid_table');
      expect(withGroup.error, version).toContain('5.8');
    }
    // 5.8 и 5.9 с группой — валидно.
    for (const version of ['5.8', '5.9']) {
      const ok = parsePortableExport(
        makeTwoSceneLocationTable({
          systemId: 'test-system',
          scenes: [
            groupedScene('Зал', 'soft'),
            makeLayoutScene('Соседний зал'),
          ],
        }),
        version,
      );
      expect(ok.ok, version).toBe(true);
    }
  });

  it('5.8-таблица с texture, matrix и порталом читается; 5.11+/6.0/4.1 — нет', () => {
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
    const parsed = parsePortableExport(portalTable, '5.8');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.8');
    expect(parsed.tables[0].scenes?.map((scene) => scene.texture)).toEqual([
      'soft',
      'strong',
    ]);

    const table = makeLayoutTable({
      chapters: [],
      locations: [],
      scenes: [matrixSceneWith('Зал', 'strong')],
      activeSceneIndex: 0,
    }) as unknown as PortableTable;
    const backup = buildBackupExport([], {
      tables: [table],
      now: PORTABLE_DATE,
    });
    backup.metadata.version = '5.8';
    const parsedBackup = parseExportPayload(
      JSON.parse(JSON.stringify(backup)),
      PORTABLE_DATE,
    );
    expect(parsedBackup.ok).toBe(true);
    if (!parsedBackup.ok) return;
    expect(parsedBackup.tables[0].scenes?.[0].texture).toBe('strong');

    for (const version of ['5.11', '6.0', '4.1']) {
      const rejected = parsePortableExport(table, version);
      expect(rejected.ok, version).toBe(false);
      if (rejected.ok) continue;
      expect(rejected.reason, version).toBe('unsupported_version');
      expect(rejected.error, version).toContain('5.x');
    }
  });
});
