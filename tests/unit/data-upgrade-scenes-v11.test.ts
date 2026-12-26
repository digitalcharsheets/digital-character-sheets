import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV12,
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
  sceneWithV12Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v11 — целевая: no-op с валидацией `texture`, `matrix`/мира,
 * порталов, однородных групп и `width` 0.1…2 у всех фигур (rect/ellipse/
 * polygon/замкнутой arc в том числе). v11 не переписывается (`.bak`/`rev`/
 * поля не трогаются); битые значения, смешение групп и v12+ — ошибка без
 * записи. Шаг 10→11 — в `data-upgrade-scenes-v10.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { workspace, args, seedParty, seedScene } = harness;

const NO_PARENT = { locationId: undefined, portals: undefined };

function v11Scene(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return makeSceneV12({ ...NO_PARENT, ...overrides });
}

const WIDE_PRIMITIVES = [
  rectWith(undefined, { width: 0.5, role: 'wall' }),
  {
    id: 'sp_0000000012',
    kind: 'ellipse',
    role: 'door',
    opacity: 1,
    cx: 10,
    cy: 8,
    rx: 2,
    ry: 1,
    width: 0.75,
  },
  {
    id: 'sp_0000000013',
    kind: 'polygon',
    role: 'hazard',
    opacity: 1,
    points: [
      { x: 2, y: 10 },
      { x: 6, y: 10 },
      { x: 4, y: 14 },
    ],
    width: 1,
  },
  {
    id: 'sp_0000000014',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 2,
    start: 180,
    end: 360,
    closed: true,
    width: 1.5,
  },
];

describe('сцена v12 — целевая: no-op с width, wallMode и группами', () => {
  it.each(['off', 'soft', 'strong'])(
    'texture: %s, width у всех фигур и токен-группа — no-op без записи и .bak',
    (texture) => {
      const file = seedScene(
        v11Scene({
          texture,
          primitives: WIDE_PRIMITIVES,
        }),
        BASELINE_SCENE_ID,
      );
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
      expect(parsed.v).toBe(12);
      expect(
        parsed.primitives.map((item) => 'width' in item && item.width),
      ).toEqual([0.5, 0.75, 1, 1.5]);
      const grouped = parsed.tokens.filter(
        (token) => token.groupId === V10_TOKEN_GROUP_ID,
      );
      expect(grouped).toHaveLength(2);
    },
  );

  it('v11 с matrix, группами, порталом, width и токен-группой — no-op, файл как есть', () => {
    seedLocatedSceneParty(seedParty);
    const primitives = [
      rectWith([0, 1, -1, 0, 15, 1], {
        groupId: 'grp_0000000001',
        width: 0.5,
      }),
      rectWith([1, 0, 0, 1, 0, 0], {
        id: 'sp_0000000012',
        groupId: 'grp_0000000001',
      }),
      ...WIDE_PRIMITIVES.slice(1).map((item, index) => ({
        ...item,
        id: `sp_00000000${20 + index}`,
      })),
    ];
    const base = makeSceneV12({
      id: PARTY_SCENE_ID,
      texture: 'strong',
      primitives,
      portals: [scenePortal()],
    });
    const other = makeSceneV12({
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
    expect(sourceBefore.primitives[0].width).toBe(0.5);
    expect(sourceBefore.primitives[1].groupId).toBe('grp_0000000001');
    expect(sourceBefore.tokens[0].groupId).toBe(V10_TOKEN_GROUP_ID);
  });

  it('v11 с width только у polyline/открытой arc/path — тоже no-op', () => {
    const file = seedScene(
      v11Scene({
        primitives: [
          {
            id: 'sp_0000000031',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 2, y: 2 },
              { x: 8, y: 2 },
            ],
            width: 0.45,
          },
          {
            id: 'sp_0000000032',
            kind: 'arc',
            role: 'wall',
            opacity: 1,
            cx: 8,
            cy: 8,
            rx: 3,
            ry: 2,
            start: 0,
            end: 180,
            closed: false,
            width: 0.35,
          },
          {
            id: 'sp_0000000033',
            kind: 'path',
            role: 'wall',
            opacity: 1,
            fillRule: 'evenodd',
            width: 0.4,
            contours: [
              {
                closed: true,
                start: { x: 2, y: 4 },
                segments: [
                  { type: 'L', x: 6, y: 4 },
                  { type: 'L', x: 6, y: 8 },
                ],
              },
            ],
          },
        ],
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const before = snapshotTree(workspace.root);
    expectNoopApply(args('--apply'), workspace.root, before);
    expect(readJsonFile(file)).toEqual(original);
    expect(
      parseSceneValue(original, null, false).primitives.map(
        (item) => 'width' in item && item.width,
      ),
    ).toEqual([0.45, 0.35, 0.4]);
  });
});

describe('сцена v12: невалидные width, wallMode, группы, texture и matrix', () => {
  it.each([
    [
      'rect 0.05',
      rectWith(undefined, { width: 0.05 }),
      'rect.width вне диапазона',
    ],
    [
      'rect 2.5',
      rectWith(undefined, { width: 2.5 }),
      'rect.width вне диапазона',
    ],
    [
      'ellipse 0',
      {
        id: 'sp_0000000041',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 8,
        cy: 8,
        rx: 2,
        ry: 1,
        width: 0,
      },
      'ellipse.width вне диапазона',
    ],
    [
      'polygon 3',
      {
        id: 'sp_0000000042',
        kind: 'polygon',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 6, y: 2 },
          { x: 4, y: 5 },
        ],
        width: 3,
      },
      'polygon.width вне диапазона',
    ],
    [
      'closed arc 0.05',
      {
        id: 'sp_0000000043',
        kind: 'arc',
        role: 'wall',
        opacity: 1,
        cx: 8,
        cy: 8,
        rx: 3,
        ry: 2,
        start: 180,
        end: 360,
        closed: true,
        width: 0.05,
      },
      'arc.width вне диапазона',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'v11: width %s — ошибка «сцена v12 невалидна», без записи',
    (_label, primitive, expected) => {
      expectSceneRefused(
        harness,
        sceneWithV12Primitives([primitive]),
        expected,
      );
    },
  );

  it('смешение и битый groupId — ошибка «сцена v12 невалидна», без записи', () => {
    const base = v11Scene();
    const tokens = base.tokens as Array<Record<string, unknown>>;
    expectSceneRefused(
      harness,
      sceneWithV12Primitives(
        [rectWith([1, 0, 0, 1, 1, 1], { groupId: 'grp_0000000001' })],
        {
          tokens: tokens.map((token, index) =>
            index < 2 ? { ...token, groupId: 'grp_0000000001' } : token,
          ),
        },
      ),
      'сцена v12 невалидна: token #1: groupId не может быть общим у примитивов и токенов',
    );
    expectSceneRefused(
      harness,
      {
        ...base,
        tokens: [{ ...tokens[0], id: TOKEN_ID, groupId: 'grp_bad' }],
      },
      'сцена v12 невалидна: token #1: groupId невалиден',
    );
  });

  it.each([
    ['отсутствует', undefined],
    ['чужое значение', 'hard'],
    ['null', null],
    ['пробел', ' off'],
  ] as Array<[string, unknown]>)(
    'битая texture (%s) — ошибка «сцена v12 невалидна»',
    (_label, texture) => {
      const scene = v11Scene({ texture });
      if (texture === undefined) delete scene.texture;
      expectSceneRefused(
        harness,
        scene,
        'texture должен быть off | soft | strong',
      );
    },
  );

  it.each(BAD_MATRIX_CASES)(
    'v11: %s — ошибка «сцена v12 невалидна»',
    (_label, matrix, expected) => {
      const scene =
        matrix === null
          ? { ...v11Scene(), matrix: [1, 0, 0, 1, 0, 0] }
          : sceneWithV12Primitives([rectWith(matrix)]);
      expectSceneRefused(harness, scene, expected);
    },
  );

  it('v11: мировой образ вне холста и порталы без локации — ошибка', () => {
    expectSceneRefused(
      harness,
      sceneWithV12Primitives([rectWith([1, 0, 0, 1, 21, 0])]),
      'мировой образ выходит за холст',
    );
    expectSceneRefused(
      harness,
      makeSceneV12({
        locationId: undefined,
        portals: [scenePortal()],
      }),
      'portals допустимы только у сцены с locationId',
    );
  });

  it('v13 и v14 — «новее поддерживаемой 12», файл не перезаписывается', () => {
    for (const version of [13, 14]) {
      const file = seedScene(v11Scene({ v: version }), BASELINE_SCENE_ID);
      const original = readJsonFile<Record<string, any>>(file);
      const before = snapshotTree(workspace.root);
      const applied = runUpgradeJson(args('--apply'));
      expect(applied.status).toBe(1);
      expect(applied.json.errors[0].message).toContain(
        'новее поддерживаемой 12',
      );
      expect(applied.json.counts.applied).toBe(0);
      expect(snapshotTree(workspace.root)).toEqual(before);
      expect(readJsonFile(file)).toEqual(original);
    }
  });
});
