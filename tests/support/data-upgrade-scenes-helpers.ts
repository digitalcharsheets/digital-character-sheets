/**
 * Общие хелперы сцен-тестов `data:upgrade`: портал, обёртки v6/v7-примитивов,
 * отказ apply, шапка мигрированной сцены и dry-run сцен в локации. Вынесено,
 * чтобы тесты не дублировали boilerplate и оставались в лимите 400 строк.
 */

import { expect } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV6,
  makeSceneV7,
  makeSceneV8,
  PARTY_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  type SnapshotEntry,
  type UpgradeJsonRun,
} from './data-upgrade-fixtures';
import {
  expectRejectedApply,
  type UpgradeTestHarness,
} from './data-upgrade-harness';

/** Портал по умолчанию: в `SECOND_SCENE_ID`, точка (2,2), подпись «Выход». */
export function scenePortal(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'po_0000000001',
    targetSceneId: SECOND_SCENE_ID,
    x: 2,
    y: 2,
    label: 'Выход',
    ...overrides,
  };
}

/** Сцена v6-формы (вход) с заданными примитивами. */
export function sceneWithV6Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return { ...makeSceneV6(), primitives };
}

/** Сцена v7-формы с заданными примитивами, без портала и локации. */
export function sceneWithV7Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...makeSceneV7({ locationId: undefined, portals: undefined }),
    primitives,
  };
}

/** Сцена v8-формы (целевая, с `matrix`) без портала и локации. */
export function sceneWithV8Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...makeSceneV8({ locationId: undefined, portals: undefined }),
    primitives,
  };
}

/** Apply отклонён (exit 1, без записи и `.bak`); проверить сообщение и путь. */
export function expectSceneApplyRejected(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
  expectedMessage: string,
  expectedPath?: string,
): UpgradeJsonRun {
  const before = snapshotTree(harness.workspace.root);
  const applied = expectRejectedApply(
    harness.args('--apply'),
    harness.workspace.root,
    before,
  );
  const error = applied.json.errors[0] as { path: string; message: string };
  expect(error.message).toContain(expectedMessage);
  if (expectedPath) expect(error.path).toBe(expectedPath);
  return applied;
}

/**
 * Сцена-фикстура не проходит проверку v6/v7: apply отклонён, сообщение
 * содержит `expected`, путь — файл сцены, версия файла не изменилась.
 */
export function expectSceneRefused(
  harness: Pick<UpgradeTestHarness, 'args' | 'seedScene' | 'workspace'>,
  scene: Record<string, unknown>,
  expected: string,
  sceneId: string = BASELINE_SCENE_ID,
): UpgradeJsonRun {
  const file = harness.seedScene(scene, sceneId);
  const before = snapshotTree(harness.workspace.root);
  const applied = expectRejectedApply(
    harness.args('--apply'),
    harness.workspace.root,
    before,
  );
  const error = applied.json.errors[0] as { path: string; message: string };
  expect(error.message).toContain(expected);
  expect(error.path).toBe(`parties/${PARTY_ID}/scenes/${sceneId}.json`);
  expect(readJsonFile(file).v).toBe(scene.v);
  return applied;
}

/** Шапка мигрированной сцены: `v: 8`, `rev+1`, свежий `updatedAt`, прежний `createdAt`. */
export function expectSceneMigratedHeader(
  stored: Record<string, any>,
  original: Record<string, any>,
): void {
  expect(stored.v).toBe(8);
  expect(stored.rev).toBe(original.rev + 1);
  expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
    Date.parse(original.updatedAt as string),
  );
  expect(stored.createdAt).toBe(original.createdAt);
}

/**
 * Dry-run миграции сцен в локации: exit 2, без ошибок, ровно `expected.length`
 * изменений сцен в порядке id (`fromVersion → toVersion`), снимок не изменён.
 */
export function expectLocatedScenesDryRun(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
  expected: ReadonlyArray<{ sceneId: string; fromVersion: number }>,
  toVersion = 8,
): { dry: UpgradeJsonRun; before: SnapshotEntry[] } {
  const before = snapshotTree(harness.workspace.root);
  const dry = runUpgradeJson(harness.args('--dry-run'));
  expect(dry.status).toBe(2);
  expect(dry.json.errors).toEqual([]);
  const changes = dry.json.changes as Array<Record<string, any>>;
  expect(changes).toHaveLength(expected.length);
  for (const [index, change] of changes.entries()) {
    expect(change).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${expected[index].sceneId}.json`,
      fromVersion: expected[index].fromVersion,
      toVersion,
    });
  }
  expect(snapshotTree(harness.workspace.root)).toEqual(before);
  return { dry, before };
}

/**
 * Apply миграции сцен в локации: exit 0, без ошибок, все `scenes` сцен
 * изменились и посчитаны в `scenesMigrated`; стол при этом не менялся.
 */
export function expectLocatedScenesApplied(
  harness: Pick<UpgradeTestHarness, 'args'>,
  scenes: number,
): UpgradeJsonRun {
  const applied = runUpgradeJson(harness.args('--apply'));
  expect(applied.status).toBe(0);
  expect(applied.json.errors).toEqual([]);
  expect(applied.json.counts).toMatchObject({
    parties: { scanned: 1, changed: 0, unchanged: 1 },
    scenes: { scanned: scenes, changed: scenes, unchanged: 0 },
    scenesMigrated: scenes,
  });
  return applied;
}
