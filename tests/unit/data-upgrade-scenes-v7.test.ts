import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV7,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  V7_GROUP_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  applyAndGetSceneChange,
  expectNoopApply,
  expectSceneNoops,
  seedLocatedSceneParty,
  seedLocatedV7Pair,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectSceneMigratedHeader,
  expectSceneRefused,
  scenePortal,
  sceneWithV7Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v7 → v8: вход v7 (`arc`, `path` с контурами L/C/A и `fillRule`,
 * группа, портал) валидируется строго без `matrix`, затем поднимается к v8
 * без новых полей: `v: 8`, `rev+1`, свежий `updatedAt`, `.bak`; `matrix` не
 * появляется. Порталы (включая цикл A↔B) проходят кросс-файловую проверку.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

describe('сцена v7 → v8: шаг 7→8', () => {
  it('arc, v7-path, группа, портал: dry-run 7→8, apply — rev+1, .bak, matrix не добавляется', () => {
    const { sourceFile, targetFile } = seedLocatedV7Pair(harness);
    const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
    const targetBefore = readJsonFile<Record<string, any>>(targetFile);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toHaveLength(2);
    for (const change of dry.json.changes as Array<Record<string, any>>) {
      expect(change).toMatchObject({
        kind: 'scene',
        fromVersion: 7,
        toVersion: 8,
      });
    }
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 2, changed: 2, unchanged: 0 },
      scenesMigrated: 2,
    });

    const source = readJsonFile<Record<string, any>>(sourceFile);
    const target = readJsonFile<Record<string, any>>(targetFile);
    expectSceneMigratedHeader(source, sourceBefore);
    expectSceneMigratedHeader(target, targetBefore);
    // Шаг 7→8 не меняет контент: примитивы, группа и порталы байт-в-байт те же.
    expect(source.primitives).toEqual(sourceBefore.primitives);
    expect(target.primitives).toEqual(targetBefore.primitives);
    expect(source.portals).toEqual(sourceBefore.portals);
    expect(target.portals).toBeUndefined();
    expect(source.matrix).toBeUndefined();
    expect(JSON.stringify(source)).not.toContain('"matrix"');
    expect(JSON.stringify(target)).not.toContain('"matrix"');
    expect(readJsonFile(`${sourceFile}.bak`)).toEqual(sourceBefore);
    expect(readJsonFile(`${targetFile}.bak`)).toEqual(targetBefore);

    // Результат проходит strict-парсер v8 и сохраняет arc/path/группу/портал.
    const parsed = parseSceneValue(source, null, false);
    expect(parsed.v).toBe(8);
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

    // Повторный запуск: обе сцены уже v8 — no-op без записи и без нового .bak.
    const afterApply = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterApply);
    const again = runUpgradeJson(args('--dry-run'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
    expectSceneNoops(again.json.noops, [PARTY_SCENE_ID, SECOND_SCENE_ID]);
  });

  it('v7 без портала (глава): 7→8, locationId/portals/chapterId/matrix не появляются', () => {
    const file = seedScene(
      makeSceneV7({
        id: BASELINE_SCENE_ID,
        locationId: undefined,
        portals: undefined,
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);

    const { change } = applyAndGetSceneChange(
      args('--apply'),
      BASELINE_SCENE_ID,
    );
    expect(change).toMatchObject({
      fromVersion: 7,
      toVersion: 8,
      applied: true,
    });
    expect(change.details).toMatchObject({
      fromVersion: 7,
      primitivesConverted: 0,
      pathsConverted: 0,
      segmentsConverted: 0,
      revFrom: original.rev,
      revTo: original.rev + 1,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expectSceneMigratedHeader(stored, original);
    expect(stored.locationId).toBeUndefined();
    expect(stored.chapterId).toBeUndefined();
    expect(stored.portals).toBeUndefined();
    expect(stored.matrix).toBeUndefined();
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    expect(parseSceneValue(stored, null, false).v).toBe(8);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    const afterApply = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, afterApply);
  });

  it('закрытая arc и path с width/closed-контуром — валидная v7, мигрирует в v8', () => {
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
    const original = readJsonFile<Record<string, any>>(file);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(8);
    expect(stored.rev).toBe(original.rev + 1);
    expect(stored.primitives).toEqual(original.primitives);
    expect(parseSceneValue(stored, null, false).v).toBe(8);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
  });

  it('цикл порталов A↔B: обе сцены 7→8, порталы и локация сохраняются', () => {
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

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    expect(applied.json.counts.scenesMigrated).toBe(2);
    expect(readJsonFile(first).v).toBe(8);
    expect(readJsonFile(second).v).toBe(8);
    expect(readJsonFile(first).portals).toEqual([
      scenePortal({ targetSceneId: SECOND_SCENE_ID }),
    ]);
    expect(readJsonFile(second).portals).toEqual([
      scenePortal({ targetSceneId: PARTY_SCENE_ID }),
    ]);
  });

  it('v7 с matrix (фигура или label) — ошибка «сцена v7 невалидна», без записи', () => {
    expectSceneRefused(
      harness,
      sceneWithV7Primitives([
        {
          id: 'sp_0000000011',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 4,
          h: 3,
          matrix: [1, 0, 0, 1, 1, 1],
        },
      ]),
      'matrix не поддерживается',
    );
    expectSceneRefused(
      harness,
      sceneWithV7Primitives([
        {
          id: 'sp_0000000012',
          kind: 'label',
          x: 2,
          y: 2,
          text: 'Метка',
          matrix: [0, 1, -1, 0, 4, 4],
        },
      ]),
      'matrix не поддерживается',
    );
  });
});
