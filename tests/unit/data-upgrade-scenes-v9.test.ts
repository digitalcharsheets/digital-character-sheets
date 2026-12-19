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
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  applySceneUpgrade,
  BAD_MATRIX_CASES,
  expectIdempotentScenesApply,
  expectSceneMigratedHeader,
  expectSceneRefused,
  sceneRectWith as rectWith,
  scenePortal,
  sceneWithV9Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v9 → v10: тождественное преобразование (`v: 10`, поля как есть) с
 * `rev+1`, свежим `updatedAt` и `.bak`. Вход v9 валидируется строго:
 * `texture` off|soft|strong обязательна, `matrix`/мир и порталы — по
 * правилам v8, `token.groupId` в v9 не существовал и отвергается. v10 —
 * целевая: no-op с проверкой групп в `data-upgrade-scenes-v10.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const NO_PARENT = { locationId: undefined, portals: undefined };

function v9Scene(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return makeSceneV9({ ...NO_PARENT, ...overrides });
}

describe('сцена v9 → v10: тождественный шаг', () => {
  it.each(['off', 'soft', 'strong'])(
    'texture: %s — 9→10, texture сохраняется, rev+1, updatedAt, .bak',
    (texture) => {
      const file = seedScene(v9Scene({ texture }), BASELINE_SCENE_ID);
      const { original, stored } = applySceneUpgrade(harness, file);
      expect(stored.v).toBe(10);
      expect(stored.texture).toBe(texture);
      expect(stored.rev).toBe(original.rev + 1);
      expect(readJsonFile(`${file}.bak`)).toEqual(original);
      expect(parseSceneValue(stored, null, false).texture).toBe(texture);
      // Повторный запуск — no-op v10.
      expectIdempotentScenesApply(harness, [BASELINE_SCENE_ID]);
      expect(readJsonFile(`${file}.bak`)).toEqual(original);
    },
  );

  it('v9 с matrix, identity, группой примитивов и label: 9→10 без переписывания полей', () => {
    const primitives = [
      rectWith([0, 1, -1, 0, 15, 1]),
      rectWith([1, 0, 0, 1, 0, 0], { id: 'sp_0000000012' }),
      rectWith([1, 0, 0, 1, 0, 0], {
        id: 'sp_0000000013',
        groupId: 'grp_0000000001',
      }),
      rectWith([1, 0, 0, 1, 0, 0], {
        id: 'sp_0000000014',
        groupId: 'grp_0000000001',
      }),
      {
        id: 'sp_0000000015',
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
        id: 'sp_0000000016',
        kind: 'label',
        opacity: 1,
        x: 4,
        y: 4,
        text: 'Метка',
        matrix: [0, 1, -1, 0, 8, 8],
      },
    ];
    const file = seedScene(
      sceneWithV9Primitives(primitives, {
        texture: 'strong',
        tokens: [
          {
            id: TOKEN_ID,
            kind: 'enemy',
            label: 'Гоблин',
            x: 1,
            y: 1,
            size: 1,
            visible: true,
            showHp: false,
          },
        ],
        initiative: {
          enabled: true,
          round: 1,
          turnTokenId: TOKEN_ID,
          entries: [{ tokenId: TOKEN_ID, value: 12 }],
        },
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(10);
    expect(stored.texture).toBe('strong');
    // Шаг 9→10 тождественный: поля, включая identity-матрицу, как есть.
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.rev).toBe(original.rev + 1);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(10);
    expect(parsed.primitives[2].groupId).toBe('grp_0000000001');
    expect(parsed.primitives[3].groupId).toBe('grp_0000000001');
  });

  it('v9 с token.groupId — ошибка «сцена v9 невалидна», без записи и .bak', () => {
    const base = v9Scene();
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    expectSceneRefused(
      harness,
      {
        ...base,
        tokens: [
          { ...token, id: TOKEN_ID, groupId: 'grp_0000000001' },
          { ...token, id: 'tk_0123456788', groupId: 'grp_0000000001' },
        ],
      },
      'сцена v9 невалидна: token #1: groupId допустим только у примитивов',
    );
  });

  it('v9 в локации с порталами: обе сцены 9→10, порталы и локация сохраняются', () => {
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
    const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
    const targetBefore = readJsonFile<Record<string, any>>(targetFile);
    const before = snapshotTree(workspace.root);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.errors).toEqual([]);
    expect(
      (dry.json.changes as Array<Record<string, any>>).map((change) => [
        change.kind,
        change.fromVersion,
        change.toVersion,
        change.details.texture,
      ]),
    ).toEqual([
      ['scene', 9, 10, 'soft'],
      ['scene', 9, 10, 'strong'],
    ]);
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect([applied.status, applied.json.errors]).toEqual([0, []]);
    const source = readJsonFile<Record<string, any>>(sourceFile);
    expectSceneMigratedHeader(source, sourceBefore);
    expectSceneMigratedHeader(
      readJsonFile<Record<string, any>>(targetFile),
      targetBefore,
    );
    expect(source.v).toBe(10);
    expect(source.portals).toEqual([scenePortal()]);
    expect(readJsonFile(targetFile).locationId).toBe('loc_0000000001');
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

  it.each(BAD_MATRIX_CASES)(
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
