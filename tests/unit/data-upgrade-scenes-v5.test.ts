import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV5,
  makeSceneV6,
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
 * Сцена v5 → v6: `v: 6`, `rev+1`, свежий `updatedAt`, `.bak`; родитель,
 * порталы, примитивы и инициатива сохраняются, `path`/`groupId` не
 * добавляются. Сцена v6 — целевая: no-op, в том числе с `path` и `groupId`.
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

describe('сцена v5 → v6', () => {
  it('поднимает версию, rev+1 и updatedAt; поля, инициатива и .bak сохраняются', () => {
    const file = seedScene(makeSceneV5(), BASELINE_SCENE_ID);
    const original = readJsonFile<Record<string, any>>(file);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
      fromVersion: 5,
      toVersion: 6,
    });
    expect(dry.json.changes[0].details).toMatchObject({
      fromVersion: 5,
      primitivesConverted: 0,
      folderConverted: false,
      revFrom: original.rev,
      revTo: original.rev + 1,
    });
    expect(dry.json.counts.scenes).toMatchObject({
      scanned: 1,
      changed: 1,
      unchanged: 0,
    });
    expect(dry.json.counts.scenesMigrated).toBe(1);
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.changes[0]).toMatchObject({ applied: true });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(6);
    expect(stored.rev).toBe(original.rev + 1);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt as string),
    );
    expect(stored.createdAt).toBe(original.createdAt);
    expect(stored.name).toBe(original.name);
    expect(stored.visibleToPlayers).toBe(original.visibleToPlayers);
    expect(stored.grid).toEqual(original.grid);
    expect(stored.background).toBe(original.background);
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.folder).toBeUndefined();
    expect(stored.chapterId).toBeUndefined();
    expect(stored.locationId).toBeUndefined();
    expect(stored.portals).toBeUndefined();
    // Шаг 5→6 новых полей не добавляет: набор ключей тот же.
    expect(Object.keys(stored).sort()).toEqual(Object.keys(original).sort());
    expect(JSON.stringify(stored)).not.toContain('groupId');
    expect(JSON.stringify(stored)).not.toContain('"path"');

    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(6);
    expect(parsed.primitives).toHaveLength(original.primitives.length);
    expect(parsed.tokens).toHaveLength(original.tokens.length);
    expect(parsed.initiative).toEqual(original.initiative);

    expect(readJsonFile(`${file}.bak`)).toEqual(original);

    // Повторный запуск: сцена уже v6 — no-op, файл не переписывается.
    const afterFirst = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, afterFirst, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, afterFirst);
  });

  it('сцена v5 с порталами в локации: v6, порталы и локация сохраняются', () => {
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

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(2);
    for (const change of dry.json.changes as Array<Record<string, any>>) {
      expect(change).toMatchObject({
        kind: 'scene',
        fromVersion: 5,
        toVersion: 6,
      });
    }
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 2, changed: 2, unchanged: 0 },
      scenesMigrated: 2,
    });
    const firstStored = readJsonFile<Record<string, any>>(first);
    const secondStored = readJsonFile<Record<string, any>>(second);
    expect(firstStored.v).toBe(6);
    expect(firstStored.locationId).toBe(LOCATION_ID);
    expect(firstStored.chapterId).toBeUndefined();
    expect(firstStored.portals).toEqual([portal()]);
    expect(secondStored.v).toBe(6);
    expect(secondStored.locationId).toBe(LOCATION_ID);
    expect(secondStored.portals).toBeUndefined();
    expect(parseSceneValue(firstStored, null, false).portals).toEqual([
      portal(),
    ]);

    const afterFirst = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterFirst);
  });
});

describe('сцена v6 — no-op', () => {
  it('v6 без порталов: файл и .bak не создаются, отчёт помечает no-op', () => {
    const file = seedScene(makeSceneV6(), BASELINE_SCENE_ID);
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
          version: 6,
        }),
      ]),
    );
    expect(snapshotTree(workspace.root)).toEqual(before);

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('v6 с валидными порталами в локации: no-op, файлы не переписываются', () => {
    seedLocatedSceneParty(seedParty);
    const first = seedScene(
      makeSceneV6({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [portal()],
      }),
      PARTY_SCENE_ID,
    );
    const second = seedScene(
      makeSceneV6({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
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

  it('v6 с path и groupId — валидная целевая сцена: no-op', () => {
    const base = makeSceneV6();
    const pathPrimitive = {
      id: 'sp_0000000016',
      kind: 'path',
      role: 'decor',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
        { x: 5, y: 1 },
      ],
      closed: false,
      width: 0.4,
      groupId: 'grp_0000000001',
    };
    const groupedRect = {
      ...(base.primitives as Array<Record<string, unknown>>)[0],
      groupId: 'grp_0000000001',
    };
    const file = seedScene(
      {
        ...base,
        primitives: [
          groupedRect,
          ...(base.primitives as Array<Record<string, unknown>>).slice(1),
          pathPrimitive,
        ],
      },
      BASELINE_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const run = runUpgradeJson(args('--dry-run'));
    expect(run.json.errors, JSON.stringify(run.json.errors)).toEqual([]);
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
          version: 6,
        }),
      ]),
    );
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    expect(readJsonFile(file)).toEqual({
      ...base,
      primitives: [
        groupedRect,
        ...(base.primitives as Array<Record<string, unknown>>).slice(1),
        pathPrimitive,
      ],
    });
  });
});
