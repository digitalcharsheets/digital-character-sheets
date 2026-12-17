import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV7,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  V7_GROUP_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  seedLocatedSceneParty,
  seedLocatedV7Pair,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import { scenePortal } from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Целевая сцена v7: `arc`, `path` с контурами L/C/A и `fillRule`, группа,
 * портал, токены и инициатива. Валидная v7 — no-op без записи, `rev`/
 * `updatedAt` и `.bak` не появляются; порталы (включая цикл A↔B) проходят
 * кросс-файловую проверку.
 */

const { workspace, args, seedParty, seedScene } = setupSceneMigrationHarness();

describe('сцена v7 — целевая: no-op с валидацией', () => {
  it('arc, v7-path, группа, портал, токены и инициатива: dry-run и apply — no-op', () => {
    const { sourceFile, targetFile } = seedLocatedV7Pair({
      seedParty,
      seedScene,
    });
    const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
    const targetBefore = readJsonFile<Record<string, any>>(targetFile);
    const before = snapshotTree(workspace.root);

    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 2, changed: 0, unchanged: 2 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${sourceFile}.bak`)).toBe(false);
    expect(fs.existsSync(`${targetFile}.bak`)).toBe(false);
    expect(readJsonFile(sourceFile)).toEqual(sourceBefore);
    expect(readJsonFile(targetFile)).toEqual(targetBefore);

    const run = runUpgradeJson(args('--dry-run'));
    expect(run.json.errors).toEqual([]);
    expect(run.json.counts.scenesMigrated).toBe(0);
    expect(run.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`,
          version: 7,
        }),
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${SECOND_SCENE_ID}.json`,
          version: 7,
        }),
      ]),
    );
  });

  it('валидная v7 проходит strict-парсер: arc, контуры L/C/A, fillRule, группа, портал', () => {
    const scene = makeSceneV7({ id: PARTY_SCENE_ID });
    const source = readJsonFile<Record<string, any>>(
      seedScene(scene, PARTY_SCENE_ID),
    );
    // Строгий парсер проверяет локальную форму портала; существование цели —
    // забота раскладки и кросс-файловой проверки data:upgrade.
    const parsed = parseSceneValue(source, null, false);
    expect(parsed.v).toBe(7);
    expect(parsed.portals).toEqual([
      scenePortal({ targetSceneId: SECOND_SCENE_ID }),
    ]);
    expect(parsed.initiative).toBeTruthy();
    const arc = parsed.primitives.find((item) => item.kind === 'arc');
    expect(arc).toMatchObject({
      kind: 'arc',
      role: 'wall',
      cx: 12,
      cy: 8,
      rx: 4,
      ry: 3,
      start: 20,
      end: 200,
      closed: false,
      width: 0.5,
      groupId: V7_GROUP_ID,
    });
    const path = parsed.primitives.find((item) => item.kind === 'path');
    expect(path?.kind).toBe('path');
    if (path?.kind === 'path') {
      expect(path.fillRule).toBe('evenodd');
      expect(path.width).toBe(0.4);
      expect(path.groupId).toBe(V7_GROUP_ID);
      expect(path.contours.map((contour) => contour.closed)).toEqual([
        false,
        true,
      ]);
      expect(
        path.contours.flatMap((contour) =>
          contour.segments.map((segment) => segment.type),
        ),
      ).toEqual(['C', 'L', 'A', 'L', 'L']);
    }
  });

  it('сцена без портала (глава): v7 no-op, файл и rev/updatedAt не меняются', () => {
    const file = seedScene(
      makeSceneV7({
        id: BASELINE_SCENE_ID,
        locationId: undefined,
        portals: undefined,
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const before = snapshotTree(workspace.root);

    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(7);
    expect(stored.rev).toBe(original.rev);
    expect(stored.updatedAt).toBe(original.updatedAt);
    expect(stored.locationId).toBeUndefined();
    expect(stored.portals).toBeUndefined();
    expect(stored.chapterId).toBeUndefined();
  });

  it('закрытая arc и path с width/closed-контуром — валидная v7, no-op', () => {
    const file = seedScene(
      makeSceneV7({
        id: BASELINE_SCENE_ID,
        locationId: undefined,
        portals: undefined,
        primitives: [
          {
            id: 'sp_0000000011',
            kind: 'arc',
            role: 'floor',
            opacity: 1,
            cx: 10,
            cy: 8,
            rx: 5,
            ry: 4,
            start: 10,
            end: 300,
            closed: true,
          },
          {
            id: 'sp_0000000012',
            kind: 'path',
            role: 'wall',
            opacity: 1,
            fillRule: 'evenodd',
            width: 0.6,
            contours: [
              {
                closed: true,
                start: { x: 2, y: 2 },
                segments: [
                  { type: 'L', x: 6, y: 2 },
                  { type: 'L', x: 4, y: 5 },
                ],
              },
            ],
          },
        ],
      }),
      BASELINE_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(0);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toEqual([]);
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(file).v).toBe(7);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('цикл порталов A↔B в локации — валидная v7, no-op', () => {
    seedLocatedSceneParty(seedParty);
    const first = seedScene(
      makeSceneV7({
        id: PARTY_SCENE_ID,
        portals: [scenePortal({ targetSceneId: SECOND_SCENE_ID })],
      }),
      PARTY_SCENE_ID,
    );
    const second = seedScene(
      makeSceneV7({
        id: SECOND_SCENE_ID,
        portals: [scenePortal({ targetSceneId: PARTY_SCENE_ID })],
      }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(0);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toEqual([]);
    expect(dry.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'scene', version: 7 }),
      ]),
    );
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(first).portals).toEqual([
      scenePortal({ targetSceneId: SECOND_SCENE_ID }),
    ]);
    expect(readJsonFile(second).portals).toEqual([
      scenePortal({ targetSceneId: PARTY_SCENE_ID }),
    ]);
  });
});
