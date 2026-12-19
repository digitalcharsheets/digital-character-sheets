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
  partyPath,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  applyAndGetSceneChange,
  expectNoopApply,
  LOCATED_SCENE_LOCATION_ID,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import { expectSceneMigratedHeader } from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцены: v1 — замороженный migratePrimitiveV1 (floor/water/hazard → polygon,
 * wall/door → polyline, label → label), v2/v3 → 9 (папка → глава, `folder`
 * удаляется), v4 → 9 (`rev+1`, `updatedAt`, родитель сохраняется, порталов
 * нет, `texture: 'off'`). Шаги v5 → 9 и v6 → 9 — в
 * `data-upgrade-scenes-v5.test.ts` и `data-upgrade-scenes-v6.test.ts`; v7 → 9
 * — в `data-upgrade-scenes-v7.test.ts`; v8 → 9 — в
 * `data-upgrade-scenes-v8.test.ts`; no-op v9 — в
 * `data-upgrade-scenes-v9.test.ts`; смешанные входы — в
 * `data-upgrade-mixed-v3-v5.test.ts`; ошибки версий, структуры, родителей и
 * порталов — в `data-upgrade-scenes-errors.test.ts`.
 */

const { workspace, args, seedScene, seedParty, chapterForDungeon } =
  setupSceneMigrationHarness();

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

describe('сцена v1 → v9', () => {
  it('замороженный конвертер: polygon/polyline/label, rev+1, updatedAt, .bak', () => {
    const file = seedScene(makeSceneV1(), PARTY_SCENE_ID);
    const original = readJsonFile(file);

    const { change } = applyAndGetSceneChange(args('--apply'), PARTY_SCENE_ID);
    expect(change).toMatchObject({
      fromVersion: 1,
      toVersion: 11,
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
    expect(stored.v).toBe(11);
    expect(stored.rev).toBe(4);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt as string),
    );
    expect(stored.createdAt).toBe(FIXED_CREATED);
    expect(stored.name).toBe('Сцена');
    expect(stored.visibleToPlayers).toBe(true);
    expect(stored.folder).toBeUndefined();
    expect(stored.chapterId).toBeUndefined();
    expect(stored.portals).toBeUndefined();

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

    // Результат проходит текущий строгий парсер сцены v9.
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(11);
    expect(parsed.primitives).toHaveLength(6);
    expect(parsed.tokens).toHaveLength(1);
    expect(parsed.chapterId).toBeUndefined();
    expect(parsed.portals).toBeUndefined();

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

describe('сцена v2/v3 → v9: папка → глава', () => {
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

    const { change } = applyAndGetSceneChange(args('--apply'), id);
    expect(change).toMatchObject({
      fromVersion,
      toVersion: 11,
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
    expect(stored.v).toBe(11);
    expect(stored.rev).toBe(revFrom + 1);
    expect(stored.updatedAt).not.toBe(original.updatedAt);
    expect(stored.folder).toBeUndefined();
    expect(stored.chapterId).toBe(chapterForDungeon());
    expect(stored.portals).toBeUndefined();
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.background).toBe(original.background);
    expect(stored.grid).toEqual(original.grid);

    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(11);
    expect(parsed.chapterId).toBe(chapterForDungeon());
    expect(parsed.initiative).toEqual(original.initiative);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });
});

describe('сцена v4 → v9 (0.52)', () => {
  it('одиночная сцена в главе: rev+1, updatedAt, .bak, порталов нет, стол не меняется', () => {
    const file = seedScene(
      makeSceneV4({ id: BASELINE_SCENE_ID, chapterId: chapterForDungeon() }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const partyBefore = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, PARTY_ID),
    );

    const { run, change } = applyAndGetSceneChange(
      args('--apply'),
      BASELINE_SCENE_ID,
    );
    expect(change).toMatchObject({
      fromVersion: 4,
      toVersion: 11,
      applied: true,
    });
    expect(change.details).toMatchObject({
      fromVersion: 4,
      primitivesConverted: 0,
      folderConverted: false,
      revFrom: original.rev,
      revTo: original.rev + 1,
    });
    expect(change.details.chapterId).toBeUndefined();
    expect(
      run.json.changes.some((item: { kind: string }) => item.kind === 'party'),
    ).toBe(false);

    const stored = readJsonFile<Record<string, any>>(file);
    expectSceneMigratedHeader(stored, original);
    expect(stored.chapterId).toBe(chapterForDungeon());
    expect(stored.locationId).toBeUndefined();
    expect(stored.folder).toBeUndefined();
    expect(stored.portals).toBeUndefined();
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    // party.json v3 — no-op: запись не изменилась и .bak у стола не появился.
    expect(
      readJsonFile<Record<string, any>>(partyPath(workspace.dataDir, PARTY_ID)),
    ).toEqual(partyBefore);
    expect(fs.existsSync(`${partyPath(workspace.dataDir, PARTY_ID)}.bak`)).toBe(
      false,
    );
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    // Повторный запуск — no-op.
    const before = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, before);
    const again = runUpgradeJson(args('--dry-run'));
    expect(again.status).toBe(0);
    expect(again.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
          version: 11,
        }),
      ]),
    );
  });

  it('сцены в локации: locationId сохраняется, порталы не появляются', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV4({ id: PARTY_SCENE_ID, locationId: LOCATION_ID }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV4({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    // Обе сцены локации мигрируют одним запуском.
    expect(dry.json.changes).toHaveLength(2);
    for (const change of dry.json.changes as Array<Record<string, any>>) {
      expect(change).toMatchObject({
        kind: 'scene',
        fromVersion: 4,
        toVersion: 11,
      });
    }
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 2, changed: 2, unchanged: 0 },
    });
    for (const id of [PARTY_SCENE_ID, SECOND_SCENE_ID]) {
      const stored = readJsonFile<Record<string, any>>(
        `${workspace.dataDir}/parties/${PARTY_ID}/scenes/${id}.json`,
      );
      expect(stored.v).toBe(11);
      expect(stored.locationId).toBe(LOCATION_ID);
      expect(stored.chapterId).toBeUndefined();
      expect(stored.portals).toBeUndefined();
      expect(parseSceneValue(stored, null, false).locationId).toBe(LOCATION_ID);
    }
  });
});
