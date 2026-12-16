import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  FIXED_CREATED,
  makeSceneV1,
  makeSceneV2,
  makeSceneV3,
  makeSceneV4,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import { setupSceneMigrationHarness } from '@tests/support/data-upgrade-harness';

/**
 * Сцены: v1 — замороженный migratePrimitiveV1 (floor/water/hazard → polygon,
 * wall/door → polyline, label → label), v2/v3 → 4 (папка → глава, `folder`
 * удаляется), v4 — no-op. Ошибки версий, структуры и родителей — в
 * `data-upgrade-scenes-errors.test.ts`.
 */

const { workspace, args, seedScene, chapterForDungeon } =
  setupSceneMigrationHarness();

describe('сцена v1 → v4', () => {
  it('замороженный конвертер: polygon/polyline/label, rev+1, updatedAt, .bak', () => {
    const file = seedScene(makeSceneV1(), PARTY_SCENE_ID);
    const original = readJsonFile(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'scene',
    );
    expect(change).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`,
      fromVersion: 1,
      toVersion: 4,
      applied: true,
    });
    expect(change.details).toMatchObject({
      fromVersion: 1,
      primitivesConverted: 6,
      folderConverted: false,
      revFrom: 3,
      revTo: 4,
    });
    expect(change.details.chapterId).toBeUndefined();

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(4);
    expect(stored.rev).toBe(4);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt as string),
    );
    expect(stored.createdAt).toBe(FIXED_CREATED);
    expect(stored.name).toBe('Сцена');
    expect(stored.visibleToPlayers).toBe(true);
    expect(stored.folder).toBeUndefined();
    expect(stored.chapterId).toBeUndefined();

    const primitives = stored.primitives as Array<Record<string, any>>;
    expect(
      primitives.map((primitive) => [
        primitive.id,
        primitive.kind,
        primitive.role ?? null,
      ]),
    ).toEqual([
      ['sp_0000000001', 'polygon', 'floor'],
      ['sp_0000000002', 'polyline', 'wall'],
      ['sp_0000000003', 'polyline', 'door'],
      ['sp_0000000004', 'polygon', 'water'],
      ['sp_0000000005', 'polygon', 'hazard'],
      ['sp_0000000006', 'label', null],
    ]);
    for (const shape of primitives.slice(0, 5)) {
      expect(shape.opacity).toBe(1);
      expect(shape.points.length).toBeGreaterThanOrEqual(2);
      expect(shape.type).toBeUndefined();
    }
    expect(primitives[0].label).toBe('Зал');
    expect(primitives[5]).toEqual({
      id: 'sp_0000000006',
      kind: 'label',
      x: 3,
      y: 3,
      text: 'Вход',
      opacity: 1,
    });
    expect(stored.tokens).toEqual(original.tokens);

    // Результат проходит текущий строгий парсер сцены v4.
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(4);
    expect(parsed.primitives).toHaveLength(6);
    expect(parsed.tokens).toHaveLength(1);
    expect(parsed.chapterId).toBeUndefined();

    // .bak — исходная v1.
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('неизвестный тип v1 — ошибка, файл не изменяется и не пишется частично', () => {
    const scene = makeSceneV1({
      primitives: [
        {
          id: 'sp_0000000001',
          type: 'floor',
          points: [
            { x: 1, y: 1 },
            { x: 5, y: 1 },
            { x: 5, y: 5 },
          ],
        },
        {
          id: 'sp_0000000002',
          type: 'mystery',
          points: [
            { x: 1, y: 2 },
            { x: 2, y: 2 },
          ],
        },
      ],
    });
    const file = seedScene(scene, PARTY_SCENE_ID);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(1);
    expect(dry.json.errors[0].message).toContain('примитив #2');
    expect(dry.json.errors[0].message).toContain('неизвестный тип');
    expect(dry.json.errors[0].path).toBe(
      `parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`,
    );

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(1);
    expect(applied.json.backup).toBeNull();
    expect(applied.json.counts.applied).toBe(0);
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(readJsonFile(file).v).toBe(1);
  });
});

describe('сцена v2/v3 → v4: папка → глава', () => {
  it.each([
    {
      label:
        'v2: папка становится chapterId, folder удалён; поля и initiative сохранены',
      scene: makeSceneV2(),
      id: SECOND_SCENE_ID,
      fromVersion: 2,
      revFrom: 3,
    },
    {
      label: 'v3: меняются только v, chapterId/folder, rev и updatedAt',
      scene: makeSceneV3(),
      id: BASELINE_SCENE_ID,
      fromVersion: 3,
      revFrom: 5,
    },
  ])('$label', ({ scene, id, fromVersion, revFrom }) => {
    const file = seedScene(scene, id);
    const original = readJsonFile<Record<string, any>>(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'scene',
    );
    expect(change).toMatchObject({
      fromVersion,
      toVersion: 4,
    });
    expect(change.details).toMatchObject({
      fromVersion,
      primitivesConverted: 0,
      folderConverted: true,
      chapterId: chapterForDungeon(),
      revFrom,
      revTo: revFrom + 1,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(4);
    expect(stored.rev).toBe(revFrom + 1);
    expect(stored.updatedAt).not.toBe(original.updatedAt);
    expect(stored.folder).toBeUndefined();
    expect(stored.chapterId).toBe(chapterForDungeon());
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.background).toBe(original.background);
    expect(stored.grid).toEqual(original.grid);

    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(4);
    expect(parsed.chapterId).toBe(chapterForDungeon());
    expect(parsed.initiative).toEqual(original.initiative);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('v4 уже целевая — no-op: файл и .bak не создаются, отчёт помечает no-op', () => {
    const file = seedScene(makeSceneV4(), BASELINE_SCENE_ID);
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
          version: 4,
        }),
      ]),
    );
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });
});
