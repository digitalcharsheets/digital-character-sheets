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
  makeLocation,
  makePartyV4,
  makePartyV5,
  makeSceneV7,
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

/** Локация «Зал» в целевом столе v4: база для сцен v4–v7 и порталов. */
export const LOCATED_SCENE_LOCATION_ID = 'loc_0000000001';

/**
 * Целевой стол v4 с главой и локацией 48×32, в которой стоят `sceneIds` (по
 * умолчанию две сцены миграционного харнесса 24×16). Сцены в локацию кладёт
 * сам тест; холст и расстановка валидны для v7-no-op и шагов 4/5/6→7.
 */
export function seedLocatedSceneParty(
  seedParty: UpgradeTestHarness['seedParty'],
  sceneIds: string[] = [PARTY_SCENE_ID, SECOND_SCENE_ID],
): void {
  const chapter = makeChapter('Подземелье', 0);
  seedParty(
    makePartyV5({
      ownerUid: newUid(),
      chapters: [chapter],
      locations: [
        makeLocation(chapter.id, {
          id: LOCATED_SCENE_LOCATION_ID,
          scenes: sceneIds.map((sceneId, index) => ({
            sceneId,
            x: index * 24,
            y: 0,
          })),
        }),
      ],
      sceneOrder: sceneIds,
      activeSceneId: sceneIds[0],
    }),
  );
}

function seedLocatedPair(
  harness: Pick<UpgradeTestHarness, 'seedParty' | 'seedScene'>,
  makeScene: typeof makeSceneV7,
  sourceId: string,
  targetId: string,
): { sourceFile: string; targetFile: string } {
  seedLocatedSceneParty(harness.seedParty, [sourceId, targetId]);
  const targetFile = harness.seedScene(
    makeScene({
      id: targetId,
      locationId: LOCATED_SCENE_LOCATION_ID,
      portals: undefined,
    }),
    targetId,
  );
  const sourceFile = harness.seedScene(
    makeScene({
      id: sourceId,
      locationId: LOCATED_SCENE_LOCATION_ID,
      portals: [
        {
          id: 'po_0000000001',
          targetSceneId: targetId,
          x: 2,
          y: 2,
          label: 'Выход',
        },
      ],
    }),
    sourceId,
  );
  return { sourceFile, targetFile };
}

/**
 * Пара валидных v7-сцен (вход шага 7→8) в локации: источник с порталом на
 * цель и цель без портала. Портал источника проходит кросс-файловую
 * проверку. Id можно переопределить, если тесту нужен другой набор сцен.
 */
export function seedLocatedV7Pair(
  harness: Pick<UpgradeTestHarness, 'seedParty' | 'seedScene'>,
  sourceId: string = PARTY_SCENE_ID,
  targetId: string = SECOND_SCENE_ID,
): { sourceFile: string; targetFile: string } {
  return seedLocatedPair(harness, makeSceneV7, sourceId, targetId);
}

/** Сцены миграционных тестов: в каждом тесте уже есть целевой стол v5 с главой. */
export function setupSceneMigrationHarness(): SceneMigrationHarness {
  const harness = setupUpgradeHarness();
  beforeEach(() => {
    harness.seedParty(
      makePartyV5({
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

/** Apply прошёл (exit 0) и вернул единственное изменение сцены с нужным путём. */
export function applyAndGetSceneChange(
  args: string[],
  sceneId: string,
): { run: UpgradeJsonRun; change: Record<string, any> } {
  const run = runUpgradeJson(args);
  expect(run.status).toBe(0);
  const change = run.json.changes.find(
    (item: { kind: string }) => item.kind === 'scene',
  ) as Record<string, any> | undefined;
  expect(change).toMatchObject({
    kind: 'scene',
    path: `parties/${PARTY_ID}/scenes/${sceneId}.json`,
  });
  return { run, change: change! };
}

/**
 * Dry-run нашёл ровно одно изменение сцены: exit 2, снимок не изменился.
 * Возвращает отчёт для проверки `details`/`toVersion`.
 */
export function expectSceneMigrationDryRun(
  args: string[],
  root: string,
  sceneId: string,
  fromVersion: number,
  toVersion = 11,
): UpgradeJsonRun {
  const before = snapshotTree(root);
  const dry = runUpgradeJson(args);
  expect(dry.status).toBe(2);
  expect(dry.json.changes).toHaveLength(1);
  expect(dry.json.changes[0]).toMatchObject({
    kind: 'scene',
    path: `parties/${PARTY_ID}/scenes/${sceneId}.json`,
    fromVersion,
    toVersion,
  });
  expect(snapshotTree(root)).toEqual(before);
  return dry;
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

/** No-op-записи сцен: `kind: 'scene'`, путь сцены и целевая версия. */
export function expectSceneNoops(
  noops: unknown,
  sceneIds: readonly string[],
  version = 11,
): void {
  expect(noops).toEqual(
    expect.arrayContaining(
      sceneIds.map((sceneId) =>
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${sceneId}.json`,
          version,
        }),
      ),
    ),
  );
}

/** Apply на цели: exit 0, изменений и бэкапа нет, снимок цел. */
export function expectNoopApply(
  args: string[],
  root: string,
  before: SnapshotEntry[],
): UpgradeJsonRun {
  const applied = runUpgradeJson(args);
  expect(
    applied.status,
    JSON.stringify(applied.json.errors ?? applied.stderr),
  ).toBe(0);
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
