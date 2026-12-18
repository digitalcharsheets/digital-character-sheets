import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV9,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  TOKEN_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  expectSceneNoops,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectSceneRefused,
  sceneRectWith as rectWith,
  scenePortal,
  sceneWithV9Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v9 — целевая: no-op с валидацией `texture` (`off|soft|strong`),
 * v8-геометрии, `matrix`/мировых границ холста и порталов; v9 не
 * переписывается (`.bak`/`rev`/`matrix` не трогаются), битые значения и
 * v10+ — ошибка без записи. Шаг 8→9 — в `data-upgrade-scenes-v8.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const NO_PARENT = { locationId: undefined, portals: undefined };

function v9Scene(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return makeSceneV9({ ...NO_PARENT, ...overrides });
}

describe('сцена v9 — целевая: no-op с texture и проверкой v8-полей', () => {
  it.each(['off', 'soft', 'strong'])(
    'texture: %s — v9 no-op без записи и без .bak',
    (texture) => {
      const file = seedScene(v9Scene({ texture }), BASELINE_SCENE_ID);
      const original = readJsonFile<Record<string, any>>(file);
      const before = snapshotTree(workspace.root);
      expectNoopDryRun(args('--dry-run'), workspace.root, before, {
        scenes: { scanned: 1, changed: 0, unchanged: 1 },
      });
      const dry = runUpgradeJson(args('--dry-run'));
      expectSceneNoops(dry.json.noops, [BASELINE_SCENE_ID]);
      expectNoopApply(args('--apply'), workspace.root, before);
      expect(readJsonFile(file)).toEqual(original);
      expect(fs.existsSync(`${file}.bak`)).toBe(false);
      expect(parseSceneValue(original, null, false).texture).toBe(texture);
      expect(parseSceneValue(original, null, false).v).toBe(9);
    },
  );

  it('v9 с matrix, identity и label: no-op, файл и матрицы как есть', () => {
    const primitives = [
      rectWith([0, 1, -1, 0, 15, 1]),
      rectWith([1, 0, 0, 1, 0, 0], { id: 'sp_0000000012' }),
      {
        id: 'sp_0000000013',
        kind: 'ellipse',
        role: 'water',
        opacity: 0.75,
        cx: 10,
        cy: 8,
        rx: 2,
        ry: 1,
        matrix: [1.5, 0, 0, 0.75, 2, -1],
      },
      {
        id: 'sp_0000000014',
        kind: 'label',
        opacity: 1,
        x: 4,
        y: 4,
        text: 'Метка',
        matrix: [0, 1, -1, 0, 8, 8],
      },
    ];
    const file = seedScene(
      sceneWithV9Primitives(primitives, { texture: 'strong' }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const before = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(file)).toEqual(original);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    // v9 no-op не нормализует запись: identity-матрица остаётся в файле.
    expect(original.primitives[1].matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(original.texture).toBe('strong');
  });

  it('v9 в локации с порталами: no-op, порталы и локация проверяются кросс-файлово', () => {
    seedLocatedSceneParty(seedParty);
    const sourceFile = seedScene(
      makeSceneV9({ id: PARTY_SCENE_ID, texture: 'soft' }),
      PARTY_SCENE_ID,
    );
    const targetFile = seedScene(
      makeSceneV9({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000001',
        portals: undefined,
        texture: 'strong',
      }),
      SECOND_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(0);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toEqual([]);
    expectSceneNoops(dry.json.noops, [PARTY_SCENE_ID, SECOND_SCENE_ID]);
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(sourceFile).portals).toEqual([scenePortal()]);
    expect(readJsonFile(targetFile).v).toBe(9);
    expect(fs.existsSync(`${sourceFile}.bak`)).toBe(false);
    expect(fs.existsSync(`${targetFile}.bak`)).toBe(false);
  });

  it.each([
    ['отсутствует', undefined],
    ['чужое значение', 'hard'],
    ['пустая строка', ''],
    ['null', null],
    ['число', 42],
    ['булево', true],
    ['пробел', ' off'],
    ['хвостовой пробел', 'off '],
    ['регистр', 'OFF'],
  ] as Array<[string, unknown]>)(
    'битая texture (%s) — ошибка «сцена v9 невалидна», без записи и .bak',
    (_label, texture) => {
      const scene = v9Scene({ texture });
      if (texture === undefined) delete scene.texture;
      expectSceneRefused(
        harness,
        scene,
        'texture должен быть off | soft | strong',
      );
    },
  );

  it('texture у примитива, токена и портала — ошибка, а не тихий drop', () => {
    expectSceneRefused(
      harness,
      sceneWithV9Primitives([rectWith(undefined, { texture: 'soft' })]),
      'texture допустима только у сцены',
    );
    const base = v9Scene();
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    expectSceneRefused(
      harness,
      {
        ...base,
        tokens: [{ ...token, id: TOKEN_ID, texture: 'off' }],
      },
      'texture допустима только у сцены',
    );
    expectSceneRefused(
      harness,
      makeSceneV9({
        portals: [{ ...scenePortal(), texture: 'off' }],
      }),
      'texture допустима только у сцены',
    );
  });

  it('v10 и v11 — «новее поддерживаемой 9», файл не перезаписывается', () => {
    for (const version of [10, 11]) {
      const file = seedScene(v9Scene({ v: version }), BASELINE_SCENE_ID);
      const original = readJsonFile<Record<string, any>>(file);
      const before = snapshotTree(workspace.root);
      const applied = runUpgradeJson(args('--apply'));
      expect(applied.status).toBe(1);
      expect(applied.json.errors[0].message).toContain(
        'новее поддерживаемой 9',
      );
      expect(applied.json.counts.applied).toBe(0);
      expect(snapshotTree(workspace.root)).toEqual(before);
      expect(readJsonFile(file)).toEqual(original);
    }
  });

  it.each([
    ['битая matrix', [0, 0, 0, 0, 0, 0], 'вырождена'],
    ['σ1 > 100', [101, 0, 0, 1, 0, 0], 'вне диапазона масштаба'],
    ['matrix на сцене', null, 'matrix допустима только у примитивов'],
  ] as Array<[string, unknown, string]>)(
    'v9: %s — ошибка «сцена v9 невалидна»',
    (_label, matrix, expected) => {
      const scene =
        matrix === null
          ? { ...v9Scene(), matrix: [1, 0, 0, 1, 0, 0] }
          : sceneWithV9Primitives([rectWith(matrix)]);
      expectSceneRefused(harness, scene, expected);
    },
  );

  it('v9: мировой образ вне холста — ошибка «сцена v9 невалидна»', () => {
    expectSceneRefused(
      harness,
      sceneWithV9Primitives([rectWith([1, 0, 0, 1, 21, 0])]),
      'мировой образ выходит за холст',
    );
  });

  it('v9: порталы без локации и с несуществующей целью — ошибка', () => {
    expectSceneRefused(
      harness,
      makeSceneV9({
        locationId: undefined,
        portals: [scenePortal()],
      }),
      'portals допустимы только у сцены с locationId',
    );
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV9({
        id: PARTY_SCENE_ID,
        locationId: 'loc_0000000001',
        portals: [scenePortal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV9({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000001',
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(1);
    expect(applied.json.errors[0].message).toContain(
      'сцена v9 невалидна: portals[0]: цель sc_0000000009 не найдена',
    );
  });
});
