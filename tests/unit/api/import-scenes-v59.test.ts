import { describe, expect, it } from 'vitest';

import type { PortableScene } from '@/lib/portable-table';

import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import { importAs } from '@tests/support/export-import-api';
import {
  importedScenes,
  importLegacyTable,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';
import { makeTwoSceneLocationTable } from '@tests/support/import-scenes-helpers';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makeLayoutScene } from '@tests/support/portable-layout-fixtures';
import {
  expectV58GroupedScene,
  groupedMatrixPrimitives,
  groupedScene,
  TOKEN_GROUP,
} from '@tests/support/portable-v58-fixtures';
import {
  V59_TOKEN_GROUP,
  widthScenePrimitives,
  widthSceneWith,
} from '@tests/support/portable-v59-fixtures';

/**
 * POST /api/import: portable 5.9 (v11 strict) и 5.8 → v11. 5.9 переносит
 * `width` новых фигур (rect/ellipse/polygon/замкнутая arc) как есть; 5.8 →
 * v11 тождественным `upgradeSceneV10` с группами токенов/примитивов и
 * `matrix`, но `width` новых фигур в 5.0–5.8 не существовал — это
 * `invalid_table`. Битый/смешанный `token.groupId` в portable 5.8
 * доходит до strict-разбора и даёт `scene_restore_failed`, а не тихую потерю.
 */

setupImportLayoutEnv();

function widthTable(overrides: Record<string, unknown> = {}, version = '5.9') {
  return {
    metadata: meta('table', { version }),
    table: makeTwoSceneLocationTable({
      systemId: PARTY_TEST_SYSTEM,
      scenes: [
        { ...widthSceneWith('Толстые стены', 'soft'), ...overrides },
        makeLayoutScene('Соседний зал'),
      ],
    }),
  };
}

/** 5.8-таблица с группами (без width новых фигур): v10-содержимое. */
function groupedTable58() {
  return makeTwoSceneLocationTable({
    systemId: PARTY_TEST_SYSTEM,
    scenes: [
      {
        ...groupedScene('Зал', 'soft'),
        primitives: groupedMatrixPrimitives(),
        portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
      },
      groupedScene('Соседний зал', 'strong'),
    ],
  });
}

describe('POST /api/import: portable 5.9 → v11 и 5.8 → v11', () => {
  it('5.9-таблица с width новых фигур импортируется как v11 без потерь', async () => {
    const owner = await registerAs('imp-v59-width');
    const { body, party } = await importLegacyTable(
      owner.cookie,
      widthTable().table,
      '5.9',
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    const { byName } = await importedScenes(party, owner.uid);
    const scene = byName.get('Толстые стены')!;
    expect(scene.v).toBe(12);
    expect(scene.texture).toBe('soft');
    expect(scene.primitives).toEqual(
      widthScenePrimitives().map((primitive) =>
        primitive.id === 'sp_0000000008'
          ? { ...primitive, wallMode: 'line' }
          : primitive,
      ),
    );
    expect(
      scene.primitives.map((item) =>
        'width' in item ? item.width : undefined,
      ),
    ).toEqual([0.3, 0.4, 0.5, 0.75, 1, undefined, undefined, 1.5]);
    expect(scene.tokens.map((token) => token.groupId)).toEqual([
      V59_TOKEN_GROUP,
      V59_TOKEN_GROUP,
      undefined,
    ]);
  });

  it('5.9 strict v11: невалидный width — scene_restore_failed, а не тихий пропуск', async () => {
    const owner = await registerAs('imp-v59-bad-width');
    const badRect = {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 1,
      y: 1,
      w: 4,
      h: 2,
      width: 0.05,
    };
    const { body, party } = await importLegacyTable(
      owner.cookie,
      widthTable({ primitives: [badRect] }).table,
      '5.9',
    );
    expect(body.warnings).toContainEqual(
      expect.objectContaining({
        code: 'scene_restore_failed',
        params: expect.objectContaining({ scene: 'Толстые стены' }),
      }),
    );
    const { byName } = await importedScenes(party, owner.uid);
    expect(byName.has('Соседний зал')).toBe(true);
  });

  it.each(['5.0', '5.6', '5.7', '5.8'])(
    '5.x с width у rect/ellipse/polygon/замкнутой arc — 400 invalid_table (%s)',
    async (version) => {
      const owner = await registerAs(`imp-v59-old-${version}`);
      const response = await importAs(owner.cookie, widthTable({}, version));
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body).toMatchObject({ reason: 'invalid_table' });
      expect(body.error).toContain('5.9');
      expect(body.error).toContain('width');
    },
  );

  it('5.8-таблица → v11: группы токенов/примитивов, matrix, texture и портал целы', async () => {
    const owner = await registerAs('imp-v58-to-v11');
    const { body, party } = await importLegacyTable(
      owner.cookie,
      groupedTable58(),
      '5.8',
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    const { byName } = await importedScenes(party, owner.uid);
    const scene = byName.get('Зал')!;
    expectV58GroupedScene(scene, byName);
    // width открытой arc/path существовал и в v10 — переносится как есть.
    expect(scene.primitives[0]).toMatchObject({ kind: 'arc', width: 0.3 });
    expect(scene.primitives[1]).toMatchObject({ kind: 'path', width: 0.4 });
    expect(JSON.stringify(scene)).toContain('"matrix"');
  });

  const badGroupTokens = [
    {
      id: 'tk_0000000001',
      kind: 'npc' as const,
      label: 'А',
      x: 1,
      y: 1,
      size: 1 as const,
      visible: true,
      showHp: false,
      groupId: 'grp_bad',
    },
  ] as PortableScene['tokens'];
  const mixedPrimitives = [
    { ...groupedMatrixPrimitives()[0], groupId: TOKEN_GROUP },
    groupedMatrixPrimitives()[1],
  ];
  const mixedTokens = [
    {
      id: 'tk_0000000001',
      kind: 'npc' as const,
      label: 'А',
      x: 1,
      y: 1,
      size: 1 as const,
      visible: true,
      showHp: false,
      groupId: TOKEN_GROUP,
    },
  ] as PortableScene['tokens'];

  it.each([
    ['битый token.groupId', { tokens: badGroupTokens }],
    [
      'смешанный groupId примитива и токена',
      { primitives: mixedPrimitives, tokens: mixedTokens },
    ],
  ] as Array<[string, Record<string, unknown>]>)(
    'долг D84: %s в portable 5.8 → scene_restore_failed, а не тихая потеря',
    async (label, override) => {
      const owner = await registerAs(`imp-v58-bad-${label.length}`);
      const table = makeTwoSceneLocationTable({
        systemId: PARTY_TEST_SYSTEM,
        scenes: [
          { ...groupedScene('Зал', 'soft'), ...override },
          makeLayoutScene('Соседний зал'),
        ],
      });
      const { body, party } = await importLegacyTable(
        owner.cookie,
        table,
        '5.8',
      );
      expect(body.warnings).toContainEqual(
        expect.objectContaining({
          code: 'scene_restore_failed',
          params: expect.objectContaining({ scene: 'Зал' }),
        }),
      );
      const { byName } = await importedScenes(party, owner.uid);
      expect(byName.has('Соседний зал')).toBe(true);
    },
  );
});
