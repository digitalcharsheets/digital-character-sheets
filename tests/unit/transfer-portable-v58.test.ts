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
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Portable 5.8: экспорт пишет 5.8 и сцены schema v10 (`texture` off|soft|
 * strong, `matrix`/`arc`/`path`/порталы и `groupId` токенов сохраняются);
 * 5.8 без `texture` или с чужим значением — `invalid_table`; `groupId` токена
 * допустим только с 5.8 (в 5.0–5.7 — ошибка формата). Импорт 5.8/5.7/5.6 →
 * v10 — в `tests/unit/api/import-scenes-v58.test.ts`; чтение 5.0–5.6 — в
 * `transfer-portable-v56.test.ts`.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('portable 5.8: формат, texture, группы токенов и round-trip v10', () => {
  it('экспорт пишет 5.8 в table/backup и сохраняет texture, matrix, порталы и группы токенов', async () => {
    expect(EXPORT_FORMAT_VERSION).toBe('5.8');
    expect(SCENE_SCHEMA_VERSION).toBe(10);
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Кривые',
      texture: 'strong',
      primitives: v8MatrixScenePrimitives(),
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
    expect(portable!.primitives).toEqual(v8MatrixScenePrimitives());
    expect(portable).not.toHaveProperty('v');
    expect(portable).not.toHaveProperty('rev');
    expect(JSON.stringify(portable)).toContain(
      `"matrix":[${SCENE_MATRIX_ROTATION.join(',')}]`,
    );
    expect(JSON.stringify(portable)).toContain('"texture":"strong"');
    expect(JSON.stringify(portable)).toContain(`"groupId":"${TOKEN_GROUP}"`);

    const envelope = buildTableExport(table, PORTABLE_DATE);
    expect(envelope.metadata.version).toBe('5.8');
    const parsedTable = parseExportPayload(
      JSON.parse(JSON.stringify(envelope)),
      PORTABLE_DATE,
    );
    expect(parsedTable.ok).toBe(true);
    if (!parsedTable.ok) return;
    expect(parsedTable.metadata.version).toBe('5.8');
    expect(parsedTable.tables[0].scenes?.[0]).toEqual(portable);

    const backup = buildBackupExport([], {
      tables: [table],
      now: PORTABLE_DATE,
    });
    expect(backup.metadata.version).toBe('5.8');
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
  });

  it('toPortableTable → parsePortableTable: texture off/soft/strong, matrix и группы без потерь', async () => {
    const party = await createPartyWithPlayer({ playerUid: newUid() });
    const scenes = (['off', 'soft', 'strong'] as const).map((texture, index) =>
      makeTestScene({
        id: `sc_000000000${index + 1}`,
        name: `Сцена ${texture}`,
        texture,
        primitives: index === 2 ? v8MatrixScenePrimitives() : [],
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
      v8MatrixScenePrimitives(),
    );
    expect(parsed.table!.scenes?.[2].tokens.map((t) => t.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
      undefined,
    ]);
  });

  it('5.8-таблица с texture, matrix, порталом и группой токенов проходит parseExportPayload', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...groupedScene('Зал', 'soft'),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        matrixSceneWith('Соседний зал', 'strong'),
      ],
    });
    const parsed = parsePortableExport(portalTable, '5.8');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.8');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes.map((scene) => scene.texture)).toEqual(['soft', 'strong']);
    expect(scenes[0].primitives).toEqual(v8MatrixScenePrimitives());
    expect(scenes[0].tokens[0].groupId).toBe(TOKEN_GROUP);
    expect(scenes[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.8' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].tokens[0].groupId).toBe(
      TOKEN_GROUP,
    );
  });

  it('5.8 без texture и с чужим texture — invalid_table, без разбора сцены', () => {
    const { texture: _off, ...withoutTexture } = groupedScene('Зал');
    const noTexture = parsePortableExport(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [
          withoutTexture as PortableScene,
          makeLayoutScene('Соседний зал'),
        ],
      }),
      '5.8',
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
            matrixSceneWith('Зал', 'soft', {
              texture: bad,
              tokens: GROUPED_TOKENS,
            }),
            makeLayoutScene('Соседний зал'),
          ],
        }),
        '5.8',
      );
      expect(withBad.ok, String(bad)).toBe(false);
      if (withBad.ok) continue;
      expect(withBad.reason, String(bad)).toBe('invalid_table');
      expect(withBad.error, String(bad)).toContain('texture');
    }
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
    // 5.8 с группой — валидно.
    const ok = parsePortableExport(
      makeTwoSceneLocationTable({
        systemId: 'test-system',
        scenes: [groupedScene('Зал', 'soft'), makeLayoutScene('Соседний зал')],
      }),
      '5.8',
    );
    expect(ok.ok).toBe(true);
  });

  it('5.7-таблица с texture, matrix и порталом (без групп токенов) читается; 5.9+/6.0/4.1 — нет', () => {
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
    const parsed = parsePortableExport(portalTable, '5.7');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.7');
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
    backup.metadata.version = '5.7';
    const parsedBackup = parseExportPayload(
      JSON.parse(JSON.stringify(backup)),
      PORTABLE_DATE,
    );
    expect(parsedBackup.ok).toBe(true);
    if (!parsedBackup.ok) return;
    expect(parsedBackup.tables[0].scenes?.[0].texture).toBe('strong');

    for (const version of ['5.9', '6.0', '4.1']) {
      const rejected = parsePortableExport(table, version);
      expect(rejected.ok, version).toBe(false);
      if (rejected.ok) continue;
      expect(rejected.reason, version).toBe('unsupported_version');
      expect(rejected.error, version).toContain('5.x');
    }
  });
});
