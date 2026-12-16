import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV5,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  LOCATED_SCENE_LOCATION_ID,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Сцена v5 — целевая: файл и `.bak` не создаются, отчёт помечает no-op.
 * Валидные порталы в локации тоже no-op: миграция не переписывает v5.
 * Ошибки формы/кросс-файловой целостности — в `data-upgrade-scenes-errors.test.ts`.
 */

const { workspace, args, seedParty, seedScene } = setupSceneMigrationHarness();

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

function portal(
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

describe('сцена v5 — no-op', () => {
  it('v5 без порталов: файл и .bak не создаются, отчёт помечает no-op', () => {
    const file = seedScene(makeSceneV5(), BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);

    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(0);
    expect(run.json.changes).toEqual([]);
    expect(run.json.counts.scenes).toMatchObject({
      scanned: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(run.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
          version: 5,
        }),
      ]),
    );
    expect(snapshotTree(workspace.root)).toEqual(before);

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('v5 с валидными порталами в локации: no-op, файлы не переписываются', () => {
    seedLocatedSceneParty(seedParty);
    const first = seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [portal()],
      }),
      PARTY_SCENE_ID,
    );
    const second = seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 2, changed: 0, unchanged: 2 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(first).portals).toEqual([portal()]);
    expect(readJsonFile(second).portals).toBeUndefined();
  });
});
