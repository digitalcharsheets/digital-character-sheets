import { describe, expect, it } from 'vitest';

import type { PortableScene } from '@/lib/portable-table';

import { registerAs } from '@tests/support/api-auth';
import {
  importedScenes,
  importLegacyTable,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';
import {
  makeTwoSceneLocationTable,
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makeLayoutScene } from '@tests/support/portable-layout-fixtures';
import {
  groupedMatrixPrimitives,
  groupedScene,
  matrixSceneWith,
  PRIMITIVE_GROUP,
  TOKEN_GROUP,
} from '@tests/support/portable-v58-fixtures';

/**
 * POST /api/import: portable 5.8, 5.7 и 5.6 → сцена v10. 5.8 переносит
 * группы токенов и примитивов как есть, 5.7 (v9) поднимается тождественно
 * без групп токенов, 5.6 (v8) — с `texture: 'off'` и без потери `matrix`.
 * Формат/разбор 5.8 — в `tests/unit/transfer-portable-v58.test.ts`.
 */

setupImportLayoutEnv();

async function importTwoScenes(
  owner: Awaited<ReturnType<typeof registerAs>>,
  table: unknown,
  version: string,
) {
  const { body, party } = await importLegacyTable(owner.cookie, table, version);
  expect(body.warnings).not.toContainEqual(
    expect.objectContaining({ code: 'scene_restore_failed' }),
  );
  const { byName } = await importedScenes(party, owner.uid);
  return byName;
}

describe('POST /api/import: portable 5.8, 5.7 и 5.6 → v10', () => {
  it('5.6-таблица с matrix импортируется как v10 с texture off и без потери matrix', async () => {
    const owner = await registerAs('imp-v56-to-v10');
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
    const byName = await importTwoScenes(owner, table, '5.6');
    const scene = byName.get('Матрицы')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('off');
    expect(scene.primitives).toEqual(v8MatrixScenePrimitives());
    expect(JSON.stringify(scene)).toContain('"matrix"');
  });

  it('5.7-таблица импортируется как v10: texture как есть, группы токенов не появляются', async () => {
    const owner = await registerAs('imp-v57-to-v10');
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
    const byName = await importTwoScenes(owner, table, '5.7');
    const scene = byName.get('Зал')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('soft');
    expect(scene.primitives).toEqual(v8MatrixScenePrimitives());
    expect(byName.get('Соседний зал')!.texture).toBe('strong');
    expect(scene.portals).toHaveLength(1);
    expect(scene.tokens.every((token) => token.groupId === undefined)).toBe(
      true,
    );
  });

  it('5.8-таблица импортируется как v10 с группами токенов и примитивов как есть', async () => {
    const owner = await registerAs('imp-v58-groups');
    const table = makeTwoSceneLocationTable({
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
    const byName = await importTwoScenes(owner, table, '5.8');
    const scene = byName.get('Зал')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('soft');
    expect(scene.tokens.map((token) => token.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
      undefined,
    ]);
    expect(scene.primitives[0].groupId).toBe(PRIMITIVE_GROUP);
    expect(scene.primitives[1].groupId).toBe(PRIMITIVE_GROUP);
    expect(scene.primitives[2].groupId).not.toBe(PRIMITIVE_GROUP);
    expect(scene.portals).toHaveLength(1);
    expect(byName.get('Соседний зал')!.tokens[1].groupId).toBe(TOKEN_GROUP);
  });
});
