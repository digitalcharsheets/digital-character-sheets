import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV7,
  makeSceneV8,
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
  ALL_KINDS_WITH_MATRIX,
  applySceneUpgrade,
  expectIdempotentScenesApply,
  expectPairScenesDryRun,
  expectSceneMigratedHeader,
  expectSceneRefused,
  sceneWithV8Matrix as matrixScene,
  sceneRectWith as rectWith,
  scenePortal,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v8 → v9: вход v8 (`matrix`/мир, v7-геометрия) валидируется строго по
 * v8-правилам (мировые границы холста, допуск 1e-4; у метки — якорь), затем
 * добавляется только `texture: 'off'`, `rev+1`, свежий `updatedAt`, `.bak`;
 * `matrix` сохраняется как есть (не нормализуется), `v8` с `texture` —
 * ошибка. v9 no-op и `texture` off|soft|strong — в `data-upgrade-scenes-v9.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

describe('сцена v8 → v11: texture off и строгая проверка matrix/мира', () => {
  it('matrix на всех видах фигур и label: 8→11, texture off, rev+1, .bak, matrix как есть', () => {
    seedLocatedSceneParty(seedParty);
    const sourceFile = seedScene(
      makeSceneV8({ id: PARTY_SCENE_ID, primitives: ALL_KINDS_WITH_MATRIX }),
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
    const { dry, before } = expectPairScenesDryRun(harness);
    expect(
      dry.json.changes.map((change: Record<string, any>) => [
        change.fromVersion,
        change.toVersion,
        change.details.texture,
      ]),
    ).toEqual([
      [8, 11, 'off'],
      [8, 11, 'off'],
    ]);
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    const source = readJsonFile<Record<string, any>>(sourceFile);
    const target = readJsonFile<Record<string, any>>(targetFile);
    expectSceneMigratedHeader(source, sourceBefore);
    expectSceneMigratedHeader(target, targetBefore);
    // Шаг 8→9 не нормализует запись: identity-матрица и шум остаются как есть.
    expect(source.primitives).toEqual(sourceBefore.primitives);
    expect(source.portals).toEqual(sourceBefore.portals);
    expect(fs.existsSync(`${sourceFile}.bak`)).toBe(true);
    expect(readJsonFile(`${sourceFile}.bak`)).toEqual(sourceBefore);
    expect(readJsonFile(`${targetFile}.bak`)).toEqual(targetBefore);

    // Strict-парсер v9 хранит не-identity матрицы и опускает identity.
    const parsed = parseSceneValue(source, null, false);
    expect(parsed.v).toBe(11);
    expect(parsed.texture).toBe('off');
    const byId = new Map(parsed.primitives.map((item) => [item.id, item]));
    expect(byId.get('sp_0000000011')).toMatchObject({
      matrix: [0, 1, -1, 0, 15, 1],
    });
    expect(byId.get('sp_0000000013')?.matrix).toEqual([0, 1, -1, 0, 15, 1]);
    expect(byId.get('sp_0000000012')?.matrix).toBeUndefined();
    expect(byId.get('sp_0000000017')?.matrix).toBeUndefined();
    expect(byId.get('sp_0000000024')).toMatchObject({
      matrix: [0, 1, -1, 0, 8, 8],
    });
    expect(byId.get('sp_0000000025')?.matrix).toEqual([100, 0, 0, 1, 0, 0]);

    // Повторный запуск: сцены уже v9 — no-op, .bak не переписывается.
    expectIdempotentScenesApply(harness);
  });

  it.each([
    ['минимальный масштаб σ2 = 0.01', [0.01, 0, 0, 1, 0, 0]],
    ['отражение по X в холсте', [-1, 0, 0, 1, 10, 0]],
    ['отражение относительно y = x', [0, 1, 1, 0, 0, 0]],
    ['неравномерный масштаб', [2, 0, 0, 0.5, 0, 2]],
    ['почти identity (округление 1e-6)', [1.0000004, 0, 0, 1, 0, 0]],
    ['поворот с шумом 6e-17', [6e-17, 1, -1, 6e-17, 15, 1]],
    ['перенос в холсте', [1, 0, 0, 1, 2, 2]],
  ] as Array<[string, number[]]>)(
    'валидная граничная matrix (%s) — 8→10 с сохранением matrix',
    (_label, matrix) => {
      const file = seedScene(
        matrixScene([rectWith(matrix)]),
        BASELINE_SCENE_ID,
      );
      const { stored } = applySceneUpgrade(harness, file);
      expect(stored.matrix).toBeUndefined();
      expect(stored.primitives[0].matrix).toEqual(matrix);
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

  it.each([
    ['rect выходит справа', rectWith([1, 0, 0, 1, 21, 0])],
    [
      'ellipse выходит за холст',
      {
        id: 'sp_0000000026',
        kind: 'ellipse',
        role: 'water',
        opacity: 1,
        cx: 10,
        cy: 8,
        rx: 2,
        ry: 1,
        matrix: [1, 0, 0, 1, 15, 0],
      },
    ],
    [
      'arc выходит за холст',
      {
        id: 'sp_0000000027',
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
        matrix: [1, 0, 0, 1, 15, 0],
      },
    ],
    [
      'path выходит за холст',
      {
        id: 'sp_0000000028',
        kind: 'path',
        role: 'decor',
        opacity: 1,
        fillRule: 'evenodd',
        width: 0.4,
        matrix: [1, 0, 0, 1, 22, 0],
        contours: [
          {
            closed: false,
            start: { x: 1, y: 1 },
            segments: [{ type: 'L', x: 3, y: 2 }],
          },
        ],
      },
    ],
    ['отражение выводит за левый край', rectWith([-1, 0, 0, 1, 3, 0])],
    [
      'skew выводит за правый край',
      rectWith([1, 0, 2, 1, 0, 0], { x: 1, y: 8 }),
    ],
    [
      'label-якорь вне холста',
      {
        id: 'sp_0000000029',
        kind: 'label',
        opacity: 1,
        x: 23,
        y: 8,
        text: 'Метка',
        matrix: [1, 0, 0, 1, 2, 0],
      },
    ],
    [
      '|e| = 10000: предел алгебры, мир — нет',
      rectWith([1, 0, 0, 1, 10000, 0]),
    ],
  ] as Array<[string, Record<string, unknown>]>)(
    'v8→10: мировой образ вне холста (%s) — отказ, без записи и .bak',
    (_label, primitive) => {
      expectSceneRefused(
        harness,
        matrixScene([primitive]),
        'мировой образ выходит за холст',
      );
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

  it('v8 с texture — ошибка (верхний уровень и примитив), а не тихая потеря', () => {
    expectSceneRefused(
      harness,
      { ...matrixScene([]), texture: 'off' },
      'texture не поддерживается в v8',
    );
    expectSceneRefused(
      harness,
      { ...matrixScene([]), texture: 'soft' },
      'texture не поддерживается в v8',
    );
    expectSceneRefused(
      harness,
      matrixScene([rectWith(undefined, { texture: 'strong' })]),
      'texture не поддерживается в v8',
    );
  });

  it('v8 без matrix: 8→10, texture off, rev+1, .bak; второй запуск — no-op', () => {
    const file = seedScene(
      makeSceneV8({
        id: BASELINE_SCENE_ID,
        locationId: undefined,
        portals: undefined,
      }),
      BASELINE_SCENE_ID,
    );
    const { original, stored } = applySceneUpgrade(harness, file);
    expect(stored.primitives[0].matrix).toBeUndefined();
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    expectIdempotentScenesApply(harness, [BASELINE_SCENE_ID]);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('v7 → v11 без matrix: мировые границы не применяются, texture off', () => {
    const file = seedScene(
      makeSceneV7({
        id: BASELINE_SCENE_ID,
        locationId: undefined,
        portals: undefined,
        primitives: [rectWith(undefined, { x: 20, y: 4, w: 4, h: 3 })],
      }),
      BASELINE_SCENE_ID,
    );
    const { stored } = applySceneUpgrade(harness, file);
    expect(stored.primitives[0].matrix).toBeUndefined();
    expect(stored.primitives[0].x).toBe(20);
  });
});
