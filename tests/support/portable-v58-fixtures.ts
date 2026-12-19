import { expect } from 'vitest';

import { parseExportPayload } from '@/lib/export-utils';
import type { PortableScene } from '@/lib/portable-table';
import type { SceneRecord } from '@/lib/scene';

import { meta } from './export-fixtures';
import { v8MatrixScenePrimitives } from './import-scenes-helpers';
import { makeLayoutScene } from './portable-layout-fixtures';

/**
 * Общие фикстуры portable 5.8 (сцена v10): токен-группа, отдельная от групп
 * примитивов, сцена с matrix/texture/группами и разбор таблицы с заданной
 * версией формата. Вынесено в support, чтобы тесты формата и импорта не
 * дублировали литералы (`dedupe:check`, лимит 400 строк).
 */

export const PORTABLE_DATE = new Date('2026-12-10T00:00:00.000Z');

// Отдельный от групп примитивов (`SCENE_GROUP_ID`): группы однородны.
export const TOKEN_GROUP = 'grp_0000000009';
export const PRIMITIVE_GROUP = 'grp_0000000002';

export const TOKEN_A = {
  id: 'tk_0000000001',
  kind: 'npc' as const,
  label: 'А',
  x: 1,
  y: 1,
  size: 1 as const,
  visible: true,
  showHp: false,
  groupId: TOKEN_GROUP,
};
export const TOKEN_B = { ...TOKEN_A, id: 'tk_0000000002', x: 3, label: 'Б' };
export const TOKEN_C = { ...TOKEN_A, id: 'tk_0000000003', x: 5, label: 'В' };
delete (TOKEN_C as { groupId?: string }).groupId;
export const GROUPED_TOKENS = [TOKEN_A, TOKEN_B, TOKEN_C];

export function matrixSceneWith(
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

export function groupedScene(
  name: string,
  texture: 'soft' | 'strong' = 'soft',
) {
  return matrixSceneWith(name, texture, { tokens: GROUPED_TOKENS });
}

export function parsePortableExport(
  table: unknown,
  version: string,
): ReturnType<typeof parseExportPayload> {
  return parseExportPayload(
    {
      metadata: meta('table', { version }),
      table: JSON.parse(JSON.stringify(table)),
    },
    PORTABLE_DATE,
  );
}

/**
 * Общие проверки импорта 5.8-сцены с группами (5.8 → v11): версия, texture,
 * группы токенов и примитивов, портал и группа соседней сцены. Используется
 * в `api/import-scenes-v58.test.ts` и `import-scenes-v59.test.ts`, чтобы
 * одинаковые ассерты не дублировались (`dedupe:check`).
 */
export function expectV58GroupedScene(
  scene: SceneRecord,
  byName: ReadonlyMap<string, SceneRecord>,
): void {
  expect(scene.v).toBe(11);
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
}

/** Примитивы с группой `PRIMITIVE_GROUP` (первые два) для 5.8-импорта. */
export function groupedMatrixPrimitives() {
  return v8MatrixScenePrimitives().map((primitive, index) => ({
    ...primitive,
    groupId: index < 2 ? PRIMITIVE_GROUP : undefined,
  }));
}
