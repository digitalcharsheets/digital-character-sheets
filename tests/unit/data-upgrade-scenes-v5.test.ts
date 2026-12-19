import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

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
import {
  expectLocatedScenesApplied,
  expectLocatedScenesDryRun,
  expectSceneApplyRejected,
  expectSceneMigratedHeader,
  expectSceneRefused,
  scenePortal,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v5 → v9: цепочка 5→6→7→8→9. `path`/`groupId`/`matrix` в v5 не
 * существуют, поэтому меняются только `v: 9`, `texture: 'off'`, `rev+1` и
 * свежий `updatedAt`;
 * родитель, порталы, примитивы, токены и инициатива сохраняются, `.bak` —
 * исходная v5. Целевая v9 — no-op (в `data-upgrade-scenes-v9.test.ts`).
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

describe('сцена v5 → v9', () => {
  it('поднимает версию, rev+1 и updatedAt; поля, инициатива и .bak сохраняются', () => {
    const file = seedScene(makeSceneV5(), BASELINE_SCENE_ID);
    const original = readJsonFile<Record<string, any>>(file);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
      fromVersion: 5,
      toVersion: 10,
    });
    expect(dry.json.changes[0].details).toMatchObject({
      fromVersion: 5,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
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
    expect(applied.json.errors).toEqual([]);
    expect(applied.json.changes[0]).toMatchObject({ applied: true });
    expect(applied.json.counts.scenesMigrated).toBe(1);

    const stored = readJsonFile<Record<string, any>>(file);
    expectSceneMigratedHeader(stored, original);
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
    // Шаги 5→9 не добавляют path/groupId/matrix; новое поле только texture.
    expect(stored.texture).toBe('off');
    expect(Object.keys(stored).sort()).toEqual(
      [...Object.keys(original), 'texture'].sort(),
    );
    expect(JSON.stringify(stored)).not.toContain('groupId');
    expect(JSON.stringify(stored)).not.toContain('"path"');

    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(10);
    expect(parsed.primitives).toHaveLength(original.primitives.length);
    expect(parsed.tokens).toHaveLength(original.tokens.length);
    expect(parsed.initiative).toEqual(original.initiative);

    expect(readJsonFile(`${file}.bak`)).toEqual(original);

    // Повторный запуск: сцена уже v9 — no-op, файл не переписывается.
    const afterFirst = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, afterFirst, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, afterFirst);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
  });

  it('сцена v5 с порталами в локации: v9, порталы и локация сохраняются', () => {
    seedLocatedSceneParty(seedParty);
    const first = seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    const second = seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    expectLocatedScenesDryRun(harness, [
      { sceneId: PARTY_SCENE_ID, fromVersion: 5 },
      { sceneId: SECOND_SCENE_ID, fromVersion: 5 },
    ]);

    expectLocatedScenesApplied(harness, 2);
    const firstStored = readJsonFile<Record<string, any>>(first);
    const secondStored = readJsonFile<Record<string, any>>(second);
    expect(firstStored.v).toBe(10);
    expect(firstStored.locationId).toBe(LOCATION_ID);
    expect(firstStored.chapterId).toBeUndefined();
    expect(firstStored.portals).toEqual([scenePortal()]);
    expect(secondStored.v).toBe(10);
    expect(secondStored.locationId).toBe(LOCATION_ID);
    expect(secondStored.portals).toBeUndefined();
    expect(parseSceneValue(firstStored, null, false).portals).toEqual([
      scenePortal(),
    ]);

    const afterFirst = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterFirst);
  });
});

describe('сцена v5: локальные инварианты порталов', () => {
  it('v5 с лишним folder — ошибка fail-closed', () => {
    const file = seedScene(
      { ...makeSceneV5(), folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'folder не поддерживается в v5',
      `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
    );
    expect(readJsonFile(file).folder).toBe('Подземелье');
  });

  it('порталы у сцены без locationId — ошибка', () => {
    seedScene(
      makeSceneV5({ id: BASELINE_SCENE_ID, portals: [scenePortal()] }),
      BASELINE_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'portals допустимы только у сцены с locationId',
    );
  });

  const invalidPortals: Array<{
    name: string;
    portals: unknown;
    expected: string;
  }> = [
    { name: 'не массив', portals: 'oops', expected: 'portals не массив' },
    {
      name: 'больше лимита 20',
      portals: Array.from({ length: 21 }, (_, index) =>
        scenePortal({ id: `po_${String(index + 1).padStart(10, '0')}` }),
      ),
      expected: 'portals больше лимита 20',
    },
    {
      name: 'битый id',
      portals: [scenePortal({ id: 'po_bad' })],
      expected: 'portals[0].id невалиден',
    },
    {
      name: 'дублирующийся id',
      portals: [scenePortal(), scenePortal({ targetSceneId: PARTY_SCENE_ID })],
      expected: 'дублирующийся id портала',
    },
    {
      name: 'битая цель',
      portals: [scenePortal({ targetSceneId: 'bad' })],
      expected: 'portals[0].targetSceneId невалиден',
    },
    {
      name: 'цель — сама сцена',
      portals: [scenePortal({ targetSceneId: BASELINE_SCENE_ID })],
      expected: 'портал ведёт в саму сцену',
    },
    {
      name: 'x вне сетки',
      portals: [scenePortal({ x: 25 })],
      expected: 'portals[0].x вне сетки',
    },
    {
      name: 'x не по шагу 0.5',
      portals: [scenePortal({ x: 1.3 })],
      expected: 'portals[0].x вне сетки',
    },
    {
      name: 'y отрицательный',
      portals: [scenePortal({ y: -1 })],
      expected: 'portals[0].y вне сетки',
    },
    {
      name: 'пустая подпись',
      portals: [scenePortal({ label: '   ' })],
      expected: 'portals[0].label пуст',
    },
    {
      name: 'подпись длиннее 80',
      portals: [scenePortal({ label: 'x'.repeat(81) })],
      expected: 'portals[0].label пуст или длиннее лимита',
    },
    {
      name: 'подпись не строка',
      portals: [scenePortal({ label: 42 })],
      expected: 'portals[0].label не строка',
    },
  ];

  it.each(invalidPortals)(
    'невалидный портал ($name) — ошибка, файл не меняется',
    ({ portals, expected }) => {
      const applied = expectSceneRefused(
        harness,
        makeSceneV5({
          id: BASELINE_SCENE_ID,
          locationId: LOCATION_ID,
          portals,
        }),
        'сцена v5 невалидна',
      );
      expect(applied.json.errors[0].message).toContain(expected);
    },
  );
});
