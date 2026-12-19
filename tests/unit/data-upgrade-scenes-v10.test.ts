import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV10,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  TOKEN_ID,
  V10_TOKEN_GROUP_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopApply,
  expectNoopDryRun,
  expectSceneNoops,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  BAD_MATRIX_CASES,
  expectSceneRefused,
  sceneRectWith as rectWith,
  scenePortal,
  sceneWithV10Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v10 — целевая: no-op с валидацией `texture`, `matrix`/мира,
 * порталов и однородных групп (`groupId` у примитивов и токенов, но не один
 * и тот же). v10 не переписывается (`.bak`/`rev`/поля не трогаются); битые
 * значения, смешение групп и v11+ — ошибка без записи. Шаг 9→10 — в
 * `data-upgrade-scenes-v9.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const NO_PARENT = { locationId: undefined, portals: undefined };

function v10Scene(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return makeSceneV10({ ...NO_PARENT, ...overrides });
}

describe('сцена v10 — целевая: no-op с texture и группами', () => {
  it.each(['off', 'soft', 'strong'])(
    'texture: %s и токен-группа — v10 no-op без записи и без .bak',
    (texture) => {
      const file = seedScene(v10Scene({ texture }), BASELINE_SCENE_ID);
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
      const parsed = parseSceneValue(original, null, false);
      expect(parsed.texture).toBe(texture);
      expect(parsed.v).toBe(10);
      const grouped = parsed.tokens.filter(
        (token) => token.groupId === V10_TOKEN_GROUP_ID,
      );
      expect(grouped).toHaveLength(2);
    },
  );

  it('v10 с matrix, группой примитивов, порталом и токен-группой — no-op, файл как есть', () => {
    seedLocatedSceneParty(seedParty);
    const primitives = [
      rectWith([0, 1, -1, 0, 15, 1], { groupId: 'grp_0000000001' }),
      rectWith([1, 0, 0, 1, 0, 0], {
        id: 'sp_0000000012',
        groupId: 'grp_0000000001',
      }),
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
    ];
    const base = makeSceneV10({
      id: PARTY_SCENE_ID,
      texture: 'strong',
      primitives,
      portals: [scenePortal()],
    });
    const other = makeSceneV10({
      id: SECOND_SCENE_ID,
      locationId: 'loc_0000000001',
      portals: undefined,
      texture: 'soft',
    });
    const sourceFile = seedScene(base, PARTY_SCENE_ID);
    const targetFile = seedScene(other, SECOND_SCENE_ID);
    const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
    const targetBefore = readJsonFile<Record<string, any>>(targetFile);
    const before = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      scenes: { scanned: 2, changed: 0, unchanged: 2 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(sourceFile)).toEqual(sourceBefore);
    expect(readJsonFile(targetFile)).toEqual(targetBefore);
    expect(fs.existsSync(`${sourceFile}.bak`)).toBe(false);
    // no-op не нормализует запись: identity-матрица и группы остаются в файле.
    expect(sourceBefore.primitives[1].matrix).toEqual([1, 0, 0, 1, 0, 0]);
    expect(sourceBefore.primitives[0].groupId).toBe('grp_0000000001');
    expect(sourceBefore.tokens[0].groupId).toBe(V10_TOKEN_GROUP_ID);
  });

  it('v10 с одиночной токен-группой — синтаксически валиден и не переписывается', () => {
    const base = v10Scene();
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    const file = seedScene(
      {
        ...base,
        tokens: [
          { ...token, id: TOKEN_ID, groupId: 'grp_0000000013' },
          ...(base.tokens as Array<Record<string, unknown>>).slice(1),
        ],
      },
      BASELINE_SCENE_ID,
    );
    const raw = fs.readFileSync(file, 'utf8');
    const before = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.readFileSync(file, 'utf8')).toBe(raw);
  });
});

describe('сцена v10: невалидные группы, texture и matrix', () => {
  it('смешение: один groupId у примитива и токена — ошибка «сцена v10 невалидна»', () => {
    const base = v10Scene();
    const tokens = base.tokens as Array<Record<string, unknown>>;
    expectSceneRefused(
      harness,
      sceneWithV10Primitives(
        [rectWith([1, 0, 0, 1, 1, 1], { groupId: 'grp_0000000001' })],
        {
          tokens: tokens.map((token, index) =>
            index < 2 ? { ...token, groupId: 'grp_0000000001' } : token,
          ),
        },
      ),
      'сцена v10 невалидна: token #1: groupId не может быть общим у примитивов и токенов',
    );
  });

  it.each(['grp_bad', 'grp_012345678', '0123456789', 'sp_0123456789', 42])(
    'битый token.groupId (%s) — ошибка «сцена v10 невалидна»',
    (groupId) => {
      const base = v10Scene();
      const token = (base.tokens as Array<Record<string, unknown>>)[0];
      expectSceneRefused(
        harness,
        { ...base, tokens: [{ ...token, id: TOKEN_ID, groupId }] },
        'сцена v10 невалидна: token #1: groupId невалиден',
      );
    },
  );

  it.each([
    ['отсутствует', undefined],
    ['чужое значение', 'hard'],
    ['null', null],
    ['пробел', ' off'],
  ] as Array<[string, unknown]>)(
    'битая texture (%s) — ошибка «сцена v10 невалидна»',
    (_label, texture) => {
      const scene = v10Scene({ texture });
      if (texture === undefined) delete scene.texture;
      expectSceneRefused(
        harness,
        scene,
        'texture должен быть off | soft | strong',
      );
    },
  );

  it('texture у примитива и токена — ошибка, а не тихий drop', () => {
    expectSceneRefused(
      harness,
      sceneWithV10Primitives([rectWith(undefined, { texture: 'soft' })]),
      'texture допустима только у сцены',
    );
    const base = v10Scene();
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    expectSceneRefused(
      harness,
      { ...base, tokens: [{ ...token, id: TOKEN_ID, texture: 'off' }] },
      'texture допустима только у сцены',
    );
  });

  it.each(BAD_MATRIX_CASES)(
    'v10: %s — ошибка «сцена v10 невалидна»',
    (_label, matrix, expected) => {
      const scene =
        matrix === null
          ? { ...v10Scene(), matrix: [1, 0, 0, 1, 0, 0] }
          : sceneWithV10Primitives([rectWith(matrix)]);
      expectSceneRefused(harness, scene, expected);
    },
  );

  it('v10: мировой образ вне холста и порталы без локации — ошибка', () => {
    expectSceneRefused(
      harness,
      sceneWithV10Primitives([rectWith([1, 0, 0, 1, 21, 0])]),
      'мировой образ выходит за холст',
    );
    expectSceneRefused(
      harness,
      makeSceneV10({
        locationId: undefined,
        portals: [scenePortal()],
      }),
      'portals допустимы только у сцены с locationId',
    );
  });

  it('v11 и v12 — «новее поддерживаемой 10», файл не перезаписывается', () => {
    for (const version of [11, 12]) {
      const file = seedScene(v10Scene({ v: version }), BASELINE_SCENE_ID);
      const original = readJsonFile<Record<string, any>>(file);
      const before = snapshotTree(workspace.root);
      const applied = runUpgradeJson(args('--apply'));
      expect(applied.status).toBe(1);
      expect(applied.json.errors[0].message).toContain(
        'новее поддерживаемой 10',
      );
      expect(applied.json.counts.applied).toBe(0);
      expect(snapshotTree(workspace.root)).toEqual(before);
      expect(readJsonFile(file)).toEqual(original);
    }
  });
});
