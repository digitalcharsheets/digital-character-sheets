import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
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
  expectSceneMigrationDryRun,
  LOCATED_SCENE_LOCATION_ID,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectLocatedScenesApplied,
  expectLocatedScenesDryRun,
  expectSceneMigratedHeader,
  scenePortal,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v6 → v9: `path` (`points`/`closed`/`width`) становится одним контуром
 * C-сегментов по Catmull-Rom 1/6 (как `path-geometry.ts`), `fillRule` —
 * `evenodd`, `width` открытой кривой сохраняется; остальные примитивы и поля
 * сцены не меняются. `rev+1`, свежий `updatedAt`, `.bak`; порталы и группа
 * сохраняются; повторный запуск — no-op v9 (шаги 6→7→8→9 не добавляют полей,
 * кроме `texture: 'off'`).
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;
const GROUP_ID = 'grp_0000000001';

function pathPrimitive(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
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
    label: 'Тропа',
    groupId: GROUP_ID,
    ...overrides,
  };
}

function sceneWith(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...makeSceneV6(), primitives, ...overrides };
}

describe('сцена v6 → v9: path → C-контур', () => {
  it('открытый path: один контур C, Catmull-Rom 1/6, fillRule и width; .bak и идемпотентность', () => {
    const primitive = pathPrimitive();
    const file = seedScene(sceneWith([primitive]), BASELINE_SCENE_ID);
    const original = readJsonFile<Record<string, any>>(file);

    const before = snapshotTree(workspace.root);
    const dry = expectSceneMigrationDryRun(
      args('--dry-run'),
      workspace.root,
      BASELINE_SCENE_ID,
      6,
    );
    expect(dry.json.changes[0].details).toMatchObject({
      fromVersion: 6,
      primitivesConverted: 0,
      pathsConverted: 1,
      segmentsConverted: 2,
      folderConverted: false,
      revFrom: original.rev,
      revTo: original.rev + 1,
    });
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    expect(applied.json.counts).toMatchObject({
      scenes: { scanned: 1, changed: 1, unchanged: 0 },
      scenesMigrated: 1,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expectSceneMigratedHeader(stored, original);
    expect(stored.name).toBe(original.name);
    expect(stored.grid).toEqual(original.grid);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.chapterId).toBeUndefined();
    expect(stored.folder).toBeUndefined();

    const [converted] = stored.primitives as Array<Record<string, any>>;
    expect(converted).toMatchObject({
      id: 'sp_0000000011',
      kind: 'path',
      role: 'decor',
      opacity: 1,
      label: 'Тропа',
      groupId: GROUP_ID,
      fillRule: 'evenodd',
      width: 0.4,
    });
    expect(converted.points).toBeUndefined();
    expect(converted.closed).toBeUndefined();
    expect(converted.contours).toHaveLength(1);
    expect(converted.contours[0].closed).toBe(false);
    expect(converted.contours[0].start).toEqual({ x: 1, y: 1 });
    const segments = converted.contours[0].segments as Array<
      Record<string, number | string>
    >;
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({ type: 'C', x: 3, y: 2 });
    expect(segments[0].c1x).toBeCloseTo(1.3333333333333333, 12);
    expect(segments[0].c1y).toBeCloseTo(1.1666666666666667, 12);
    expect(segments[0].c2x).toBeCloseTo(2.3333333333333335, 12);
    expect(segments[0].c2y).toBeCloseTo(2, 12);
    expect(segments[1]).toMatchObject({ type: 'C', x: 5, y: 1 });
    expect(segments[1].c1x).toBeCloseTo(3.6666666666666665, 12);
    expect(segments[1].c1y).toBeCloseTo(2, 12);
    expect(segments[1].c2x).toBeCloseTo(4.666666666666667, 12);
    expect(segments[1].c2y).toBeCloseTo(1.1666666666666667, 12);
    expect(JSON.stringify(converted)).not.toContain('points');

    // Результат проходит strict-парсер v9 и сохраняет форму.
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(10);
    const parsedPath = parsed.primitives[0];
    expect(parsedPath.kind).toBe('path');
    if (parsedPath.kind === 'path') {
      expect(parsedPath.fillRule).toBe('evenodd');
      expect(parsedPath.width).toBe(0.4);
      expect(parsedPath.contours[0].segments).toHaveLength(2);
      expect(parsedPath.groupId).toBe(GROUP_ID);
    }

    expect(readJsonFile(`${file}.bak`)).toEqual(original);

    // Повторный запуск: уже v9 — no-op без записи и без нового .bak.
    const afterApply = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, afterApply, {
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, afterApply);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    const again = runUpgradeJson(args('--dry-run'));
    expect(again.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
          version: 10,
        }),
      ]),
    );
  });

  it('замкнутый path: n C-сегментов, последний конец равен start, width не хранится', () => {
    const closedPath = pathPrimitive({
      points: [
        { x: 2, y: 2 },
        { x: 8, y: 2 },
        { x: 8, y: 8 },
        { x: 2, y: 8 },
      ],
      closed: true,
      width: undefined,
    });
    delete closedPath.width;
    const file = seedScene(sceneWith([closedPath]), BASELINE_SCENE_ID);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(10);
    const [converted] = stored.primitives as Array<Record<string, any>>;
    expect(converted.fillRule).toBe('evenodd');
    expect(converted.width).toBeUndefined();
    expect(converted.contours).toHaveLength(1);
    expect(converted.contours[0].closed).toBe(true);
    expect(converted.contours[0].start).toEqual({ x: 2, y: 2 });
    const segments = converted.contours[0].segments as Array<
      Record<string, number | string>
    >;
    expect(segments).toHaveLength(4);
    expect(segments.every((segment) => segment.type === 'C')).toBe(true);
    expect(segments[0]).toMatchObject({ x: 8, y: 2 });
    expect(segments[0].c1x).toBeCloseTo(3, 12);
    expect(segments[0].c1y).toBeCloseTo(1, 12);
    expect(segments[0].c2x).toBeCloseTo(7, 12);
    expect(segments[0].c2y).toBeCloseTo(1, 12);
    // Последний сегмент возвращается точно в стартовую точку.
    expect(segments[3]).toMatchObject({ x: 2, y: 2 });
    expect(segments[3].c1x).toBeCloseTo(1, 12);
    expect(segments[3].c1y).toBeCloseTo(7, 12);
    expect(segments[3].c2x).toBeCloseTo(1, 12);
    expect(segments[3].c2y).toBeCloseTo(3, 12);

    const parsed = parseSceneValue(stored, null, false);
    const parsedPath = parsed.primitives[0];
    expect(parsedPath.kind).toBe('path');
    if (parsedPath.kind === 'path') {
      expect(parsedPath.contours[0].closed).toBe(true);
      expect(parsedPath.contours[0].segments).toHaveLength(4);
    }
  });

  it('граничные path: 2 опорные точки открытой и 64 замкнутой; дублированные концы Catmull-Rom', () => {
    const twoPoints = pathPrimitive({
      id: 'sp_0000000011',
      points: [
        { x: 4, y: 4 },
        { x: 6, y: 4 },
      ],
      closed: false,
      width: 0.24,
    });
    const many = Array.from({ length: 64 }, (_, index) => ({
      x: 1 + (index % 16) * 0.5,
      y: 1 + Math.floor(index / 16),
    }));
    const maxClosed = pathPrimitive({
      id: 'sp_0000000012',
      points: many,
      closed: true,
      width: undefined,
    });
    delete maxClosed.width;
    const file = seedScene(
      sceneWith([twoPoints, maxClosed]),
      BASELINE_SCENE_ID,
    );

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(10);
    const [shortPath, longPath] = stored.primitives as Array<
      Record<string, any>
    >;

    const shortSegments = shortPath.contours[0].segments as Array<
      Record<string, number | string>
    >;
    expect(shortSegments).toHaveLength(1);
    expect(shortSegments[0]).toMatchObject({ type: 'C', x: 6, y: 4 });
    // У открытой кривой концы дублируются: c1 = p1 + (p2−p1)/6, c2 = p2 − (p2−p1)/6.
    expect(shortSegments[0].c1x).toBeCloseTo(4.333333333333333, 12);
    expect(shortSegments[0].c2x).toBeCloseTo(5.666666666666667, 12);
    expect(shortSegments[0].c1y).toBeCloseTo(4, 12);
    expect(shortSegments[0].c2y).toBeCloseTo(4, 12);

    const longSegments = longPath.contours[0].segments as Array<
      Record<string, number | string>
    >;
    expect(longSegments).toHaveLength(64);
    expect(longSegments[63]).toMatchObject({ x: many[0].x, y: many[0].y });
  });

  it('v6 с path, группой и порталом в локации: v9, порталы/родитель/initiative сохранены', () => {
    seedLocatedSceneParty(seedParty);
    const source = seedScene(
      sceneWith([pathPrimitive()], {
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    const target = seedScene(
      makeSceneV6({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );

    const { dry } = expectLocatedScenesDryRun(harness, [
      { sceneId: PARTY_SCENE_ID, fromVersion: 6 },
      { sceneId: SECOND_SCENE_ID, fromVersion: 6 },
    ]);
    const sourceChange = (dry.json.changes as Array<Record<string, any>>).find(
      (change) => change.path.endsWith(`${PARTY_SCENE_ID}.json`),
    );
    expect(sourceChange!.details).toMatchObject({
      pathsConverted: 1,
      segmentsConverted: 2,
    });

    expectLocatedScenesApplied(harness, 2);

    const sourceStored = readJsonFile<Record<string, any>>(source);
    expect(sourceStored.v).toBe(10);
    expect(sourceStored.locationId).toBe(LOCATION_ID);
    expect(sourceStored.chapterId).toBeUndefined();
    expect(sourceStored.portals).toEqual([scenePortal()]);
    expect(sourceStored.initiative).toBeTruthy();
    expect(sourceStored.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      groupId: GROUP_ID,
      width: 0.4,
    });
    const parsed = parseSceneValue(sourceStored, null, false);
    expect(parsed.v).toBe(10);
    expect(parsed.portals).toEqual([scenePortal()]);

    const targetStored = readJsonFile<Record<string, any>>(target);
    expect(targetStored.v).toBe(10);
    expect(targetStored.locationId).toBe(LOCATION_ID);
    expect(targetStored.portals).toBeUndefined();

    const afterApply = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterApply);
  });
});
