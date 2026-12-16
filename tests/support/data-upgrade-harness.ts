/**
 * Общая обвязка тестов `data:upgrade`: временный data-dir, пути, сид стола и
 * сцен, типовые проверки no-op/отказа apply. Вынесена из тест-файлов, чтобы
 * одинаковый setup не дублировался и не разрастался за лимит клонов.
 */

import { beforeEach, expect } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  BASELINE_SCENE_ID,
  chapterIdForFolder,
  makeChapter,
  makePartyV3,
  PARTY_ID,
  PARTY_SCENE_ID,
  partyPath,
  runUpgradeJson,
  scenePath,
  SECOND_SCENE_ID,
  setupUpgradeWorkspace,
  snapshotTree,
  upgradeArgs,
  writeJsonFile,
  type SnapshotEntry,
  type UpgradeJsonRun,
  type UpgradeWorkspace,
} from './data-upgrade-fixtures';

export interface UpgradeTestHarness {
  readonly workspace: UpgradeWorkspace;
  args(mode: '--apply' | '--dry-run', key?: boolean): string[];
  partyFile(partyId?: string): string;
  sceneFile(sceneId: string, partyId?: string): string;
  seedParty(party: Record<string, unknown>, partyId?: string): string;
  seedScene(
    scene: Record<string, unknown>,
    sceneId: string,
    partyId?: string,
  ): string;
}

export function setupUpgradeHarness(): UpgradeTestHarness {
  const { workspace } = setupUpgradeWorkspace();
  const partyFile = (partyId = PARTY_ID) =>
    partyPath(workspace.dataDir, partyId);
  const sceneFile = (sceneId: string, partyId = PARTY_ID) =>
    scenePath(workspace.dataDir, partyId, sceneId);
  const seedParty = (
    party: Record<string, unknown>,
    partyId = party.id as string,
  ) => writeJsonFile(partyFile(partyId), party);
  const seedScene = (
    scene: Record<string, unknown>,
    sceneId: string,
    partyId = PARTY_ID,
  ) => writeJsonFile(sceneFile(sceneId, partyId), scene);
  return {
    workspace,
    args: (mode, key = true) => upgradeArgs(workspace.dataDir, mode, { key }),
    partyFile,
    sceneFile,
    seedParty,
    seedScene,
  };
}

export interface SceneMigrationHarness extends UpgradeTestHarness {
  chapterForDungeon(): string;
}

/** Сцены миграционных тестов: в каждом тесте уже есть стол v3 с главой. */
export function setupSceneMigrationHarness(): SceneMigrationHarness {
  const harness = setupUpgradeHarness();
  beforeEach(() => {
    harness.seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [makeChapter('Подземелье', 0)],
        sceneOrder: [PARTY_SCENE_ID, SECOND_SCENE_ID, BASELINE_SCENE_ID],
      }),
    );
  });
  return {
    ...harness,
    chapterForDungeon: () => chapterIdForFolder(PARTY_ID, 'Подземелье'),
  };
}

/** Dry-run не нашёл изменений: exit 0, пустой changes, снимок цел. */
export function expectNoopDryRun(
  args: string[],
  root: string,
  before: SnapshotEntry[],
  counts: {
    parties?: Record<string, unknown>;
    scenes?: Record<string, unknown>;
  } = {},
): UpgradeJsonRun {
  const dry = runUpgradeJson(args);
  expect(dry.status).toBe(0);
  expect(dry.json.changes).toEqual([]);
  if (counts.parties) {
    expect(dry.json.counts.parties).toMatchObject(counts.parties);
  }
  if (counts.scenes) {
    expect(dry.json.counts.scenes).toMatchObject(counts.scenes);
  }
  expect(snapshotTree(root)).toEqual(before);
  return dry;
}

/** Apply на цели: exit 0, изменений и бэкапа нет, снимок цел. */
export function expectNoopApply(
  args: string[],
  root: string,
  before: SnapshotEntry[],
): UpgradeJsonRun {
  const applied = runUpgradeJson(args);
  expect(applied.status).toBe(0);
  expect(applied.json.changes).toEqual([]);
  expect(applied.json.backup).toBeNull();
  expect(snapshotTree(root)).toEqual(before);
  return applied;
}

/** Apply отклонён: exit 1, бэкапа/записи нет, снимок цел. */
export function expectRejectedApply(
  args: string[],
  root: string,
  before: SnapshotEntry[],
): UpgradeJsonRun {
  const applied = runUpgradeJson(args);
  expect(applied.status).toBe(1);
  expect(applied.json.backup).toBeNull();
  expect(applied.json.counts.applied).toBe(0);
  expect(snapshotTree(root)).toEqual(before);
  return applied;
}
