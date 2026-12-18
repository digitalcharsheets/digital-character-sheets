import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV8,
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
  scenePortal,
  sceneWithV8Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v8 — целевая: no-op с валидацией v7-геометрии и `matrix` по §5.8
 * (6 конечных чисел, |det| >= 1e-6, σ 0.01…100, |e|,|f| <= 10000, округление
 * 1e-6, identity принимается, det < 0 допустим). Мировые границы — этап 2,
 * здесь не проверяются. `matrix` на сцене/токенах/порталах — ошибка.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

function rectWith(
  matrix: unknown,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 1,
    w: 4,
    h: 4,
    matrix,
    ...overrides,
  };
}

function matrixScene(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...sceneWithV8Primitives(primitives), ...overrides };
}

const ALL_KINDS_WITH_MATRIX: Array<Record<string, unknown>> = [
  rectWith([0, 1, -1, 0, 12.5, -1.5], { id: 'sp_0000000011' }),
  rectWith([1, 0, 0, 1, 0, 0], { id: 'sp_0000000012' }),
  rectWith([6e-17, 1, -1, 6e-17, 12.5, -1.5], { id: 'sp_0000000013' }),
  rectWith([0.01, 0, 0, 1, 0, 0], { id: 'sp_0000000014' }),
  rectWith([100, 0, 0, 1, 0, 0], { id: 'sp_0000000015' }),
  rectWith([-1, 0, 0, 1, 0, 0], { id: 'sp_0000000016' }),
  rectWith([1.0000004, 0, 0, 1, 0, 0], { id: 'sp_0000000017' }),
  rectWith([1, 0, 0, 1, 10000, -10000], { id: 'sp_0000000018' }),
  {
    id: 'sp_0000000019',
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
    id: 'sp_0000000020',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 12,
    cy: 8,
    rx: 4,
    ry: 3,
    start: 20,
    end: 200,
    closed: false,
    width: 0.5,
    matrix: [-1, 0, 0, 1, 20, 0],
  },
  {
    id: 'sp_0000000021',
    kind: 'path',
    role: 'decor',
    opacity: 1,
    fillRule: 'evenodd',
    width: 0.4,
    matrix: [1, 0.5, 0, 1, 0, 0],
    contours: [
      {
        closed: false,
        start: { x: 1, y: 1 },
        segments: [{ type: 'L', x: 3, y: 2 }],
      },
    ],
  },
  {
    id: 'sp_0000000022',
    kind: 'polygon',
    role: 'hazard',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ],
    matrix: [1, 0, 0, 1, 3, 2],
  },
  {
    id: 'sp_0000000023',
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 1, y: 6 },
      { x: 6, y: 6 },
    ],
    matrix: [2, 0, 0, 1, 1, 1],
  },
  {
    id: 'sp_0000000024',
    kind: 'label',
    opacity: 1,
    x: 4,
    y: 4,
    text: 'Метка',
    matrix: [0, 1, -1, 0, 8, 8],
  },
];

describe('сцена v8 — целевая: no-op с валидацией matrix', () => {
  it('matrix на всех видах фигур и label: dry-run и apply — no-op, файлы не меняются', () => {
    seedLocatedSceneParty(seedParty);
    const sourceFile = seedScene(
      makeSceneV8({
        id: PARTY_SCENE_ID,
        primitives: ALL_KINDS_WITH_MATRIX,
      }),
      PARTY_SCENE_ID,
    );
    const targetFile = seedScene(
      makeSceneV8({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000001',
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
    const targetBefore = readJsonFile<Record<string, any>>(targetFile);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(0);
    expect(dry.json.errors).toEqual([]);
    expect(dry.json.changes).toEqual([]);
    expectSceneNoops(dry.json.noops, [PARTY_SCENE_ID, SECOND_SCENE_ID]);
    expect(snapshotTree(workspace.root)).toEqual(before);

    expectNoopApply(args('--apply'), workspace.root, before);
    expect(fs.existsSync(`${sourceFile}.bak`)).toBe(false);
    expect(fs.existsSync(`${targetFile}.bak`)).toBe(false);
    // v8 no-op не нормализует запись: identity-матрица остаётся в файле как есть.
    expect(readJsonFile(sourceFile)).toEqual(sourceBefore);
    expect(readJsonFile(targetFile)).toEqual(targetBefore);

    // Strict-парсер v8 принимает сцену, сохраняет не-identity матрицы и
    // опускает identity (включая округлённую из 1.0000004 и 6e-17).
    const parsed = parseSceneValue(sourceBefore, null, false);
    expect(parsed.v).toBe(8);
    const byId = new Map(parsed.primitives.map((item) => [item.id, item]));
    expect(byId.get('sp_0000000011')).toMatchObject({
      matrix: [0, 1, -1, 0, 12.5, -1.5],
    });
    expect(byId.get('sp_0000000013')?.matrix).toEqual([
      0, 1, -1, 0, 12.5, -1.5,
    ]);
    expect(byId.get('sp_0000000012')?.matrix).toBeUndefined();
    expect(byId.get('sp_0000000017')?.matrix).toBeUndefined();
    expect(byId.get('sp_0000000024')).toMatchObject({
      matrix: [0, 1, -1, 0, 8, 8],
    });
  });

  it.each([
    ['минимальный масштаб σ2 = 0.01', [0.01, 0, 0, 1, 0, 0]],
    ['максимальный масштаб σ1 = 100', [100, 0, 0, 1, 0, 0]],
    ['отражение det < 0', [-1, 0, 0, 1, 0, 0]],
    ['предельный перенос ±10000', [1, 0, 0, 1, 10000, -10000]],
    ['почти identity (округление 1e-6)', [1.0000004, 0, 0, 1, 0, 0]],
    ['поворот с шумом 6e-17', [6e-17, 1, -1, 6e-17, 12.5, -1.5]],
  ] as Array<[string, number[]]>)(
    'валидная граничная matrix (%s) — v8 no-op без ошибок',
    (_label, matrix) => {
      const file = seedScene(
        matrixScene([rectWith(matrix)]),
        BASELINE_SCENE_ID,
      );
      const before = snapshotTree(workspace.root);
      const dry = runUpgradeJson(args('--dry-run'));
      expect(dry.status).toBe(0);
      expect(dry.json.errors).toEqual([]);
      expect(dry.json.changes).toEqual([]);
      expect(readJsonFile(file).matrix).toBeUndefined();
      expect(snapshotTree(workspace.root)).toEqual(before);
    },
  );

  it.each([
    ['не массив', 'oops', 'массивом из 6 чисел'],
    ['null', null, 'массивом из 6 чисел'],
    ['длина 5', [1, 0, 0, 1, 0], 'массивом из 6 чисел'],
    ['длина 7', [1, 0, 0, 1, 0, 0, 0], 'массивом из 6 чисел'],
    ['строка внутри', [1, 0, 0, 1, 0, 'x'], 'конечные числа'],
    ['NaN → null в JSON', [1, 0, 0, 1, 0, null], 'конечные числа'],
    ['нулевая матрица', [0, 0, 0, 0, 0, 0], 'вырождена'],
    ['|det| = 0', [1, 0, 0, 0, 0, 0], 'вырождена'],
    ['|det| < 1e-6', [0.001, 0, 0, 0.001, 0, 0], 'вне диапазона масштаба'],
    ['σ1 > 100', [101, 0, 0, 1, 0, 0], 'вне диапазона масштаба'],
    ['|e| > 10000', [1, 0, 0, 1, 10001, 0], 'переносит за предел'],
    ['|f| > 10000', [1, 0, 0, 1, 0, -10000.6], 'переносит за предел'],
  ] as Array<[string, unknown, string]>)(
    'битая matrix (%s) — ошибка «сцена v8 невалидна», без записи и .bak',
    (_label, matrix, expected) => {
      expectSceneRefused(harness, matrixScene([rectWith(matrix)]), expected);
    },
  );

  it('matrix на сцене, токене и портале — явная ошибка, а не тихий drop', () => {
    const base = matrixScene([]);
    expectSceneRefused(
      harness,
      { ...base, matrix: [1, 0, 0, 1, 0, 0] },
      'matrix допустима только у примитивов',
    );
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    expectSceneRefused(
      harness,
      {
        ...base,
        tokens: [{ ...token, id: TOKEN_ID, matrix: [1, 0, 0, 1, 0, 0] }],
      },
      'matrix допустима только у примитивов',
    );
    expectSceneRefused(
      harness,
      makeSceneV8({
        portals: [{ ...scenePortal(), matrix: [1, 0, 0, 1, 0, 0] }],
      }),
      'matrix допустима только у примитивов',
    );
  });

  it('v8 без matrix: no-op без записи и без .bak', () => {
    const file = seedScene(
      makeSceneV8({ locationId: undefined, portals: undefined }),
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
  });
});
