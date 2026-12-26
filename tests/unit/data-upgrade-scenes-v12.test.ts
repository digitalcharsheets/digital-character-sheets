import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV11,
  readJsonFile,
  runUpgradeJson,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectSceneNoops,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

const harness = setupSceneMigrationHarness();
const { workspace, args, seedScene } = harness;

const WALLS = [
  {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 1,
    y: 1,
    w: 22,
    h: 0.5,
    width: 0.5,
  },
  {
    id: 'sp_0000000002',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 1,
    y: 4,
    w: 4,
    h: 4,
    width: 0.5,
  },
  {
    id: 'sp_0000000003',
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    cx: 7,
    cy: 7,
    rx: 1,
    ry: 1,
    width: 0.5,
  },
  {
    id: 'sp_0000000004',
    kind: 'ellipse',
    role: 'wall',
    opacity: 1,
    cx: 14,
    cy: 8,
    rx: 4,
    ry: 4,
    width: 0.5,
  },
];

describe('data:upgrade v11 → v12', () => {
  it('пишет wallMode по эвристике, rev/updatedAt, .bak и report area/line', () => {
    const file = seedScene(
      makeSceneV11({
        locationId: undefined,
        portals: undefined,
        texture: 'off',
        primitives: WALLS,
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'scene',
      fromVersion: 11,
      toVersion: 12,
    });
    expect(dry.json.changes[0].details).toMatchObject({
      wallAreas: 2,
      wallLines: 2,
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(12);
    expect(stored.rev).toBe(original.rev + 1);
    expect(stored.updatedAt).not.toBe(original.updatedAt);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
    expect(
      stored.primitives.map((primitive: any) => primitive.wallMode),
    ).toEqual(['area', 'line', 'area', 'line']);
    expect(parseSceneValue(stored, null, false).v).toBe(12);
    const again = runUpgradeJson(args('--dry-run'));
    expect(again.status).toBe(0);
    expectSceneNoops(again.json.noops, [BASELINE_SCENE_ID]);
    const before = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, before);
  });

  it('v11 с уже заданным wallMode отвергается без записи', () => {
    const file = seedScene(
      makeSceneV11({
        locationId: undefined,
        portals: undefined,
        primitives: [{ ...WALLS[0], wallMode: 'area' }],
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(1);
    expect(applied.json.errors[0].message).toContain('wallMode');
    expect(readJsonFile(file)).toEqual(original);
  });
});
