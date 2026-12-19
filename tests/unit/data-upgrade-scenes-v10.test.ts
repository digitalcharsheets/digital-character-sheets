import { describe, expect, it } from 'vitest';

import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV10,
  readJsonFile,
  runUpgradeJson,
  TOKEN_ID,
} from '@tests/support/data-upgrade-fixtures';
import { setupSceneMigrationHarness } from '@tests/support/data-upgrade-harness';
import {
  applySceneUpgrade,
  expectIdempotentScenesApply,
  expectLocatedPairUpgrade,
  expectSceneRefused,
  sceneRectWith as rectWith,
  scenePortal,
  sceneWithV10Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцена v10 → v11: тождественное преобразование (`v: 11`, поля как есть) с
 * `rev+1`, свежим `updatedAt` и `.bak`; группы примитивов и токенов,
 * `texture`, `matrix`, порталы, `rev` и даты сохраняются. Вход v10
 * валидируется строго: `width` у rect/ellipse/polygon/замкнутой arc в v10 не
 * существовал и отвергается; `width` у polyline/открытой arc/path
 * переносится. Целевая v11 — no-op в `data-upgrade-scenes-v11.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { args, seedScene } = harness;

const NO_PARENT = { locationId: undefined, portals: undefined };

function v10Scene(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return makeSceneV10({ ...NO_PARENT, ...overrides });
}

describe('сцена v10 → v11: тождественный шаг', () => {
  it.each(['off', 'soft', 'strong'])(
    'texture: %s — 10→11, texture и группы сохраняются, rev+1, updatedAt, .bak',
    (texture) => {
      const file = seedScene(v10Scene({ texture }), BASELINE_SCENE_ID);
      const { original, stored } = applySceneUpgrade(harness, file);
      expect(stored.v).toBe(11);
      expect(stored.texture).toBe(texture);
      expect(stored.rev).toBe(original.rev + 1);
      expect(readJsonFile(`${file}.bak`)).toEqual(original);
      const parsed = parseSceneValue(stored, null, false);
      expect(parsed.texture).toBe(texture);
      expect(parsed.v).toBe(11);
      const grouped = parsed.tokens.filter((token) => token.groupId);
      expect(grouped).toHaveLength(2);
      expect(grouped[0].groupId).toBe(grouped[1].groupId);
      // Повторный запуск — no-op v11.
      expectIdempotentScenesApply(harness, [BASELINE_SCENE_ID]);
      expect(readJsonFile(`${file}.bak`)).toEqual(original);
    },
  );

  it('v10 с matrix, группами, порталом и токен-группой: 10→11 без переписывания полей', () => {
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
      {
        id: 'sp_0000000014',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 12 },
          { x: 8, y: 12 },
        ],
        width: 0.5,
      },
      {
        id: 'sp_0000000015',
        kind: 'arc',
        role: 'wall',
        opacity: 1,
        cx: 16,
        cy: 8,
        rx: 4,
        ry: 3,
        start: 20,
        end: 200,
        closed: false,
        width: 0.35,
      },
    ];
    const file = seedScene(
      sceneWithV10Primitives(primitives, {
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
            groupId: 'grp_0000000002',
          },
          {
            id: 'tk_0000000002',
            kind: 'enemy',
            label: 'Второй',
            x: 3,
            y: 1,
            size: 1,
            visible: true,
            showHp: false,
            groupId: 'grp_0000000002',
          },
        ],
      }),
      BASELINE_SCENE_ID,
    );
    const original = readJsonFile<Record<string, any>>(file);
    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    const change = applied.json.changes.find(
      (item: { kind: string }) => item.kind === 'scene',
    ) as Record<string, any>;
    expect(change).toMatchObject({ fromVersion: 10, toVersion: 11 });
    expect(change.details).toMatchObject({
      fromVersion: 10,
      texture: 'strong',
      tokenGroups: 1,
      strokeWidths: 2,
    });
    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(11);
    // Шаг 10→11 тождественный: поля, включая identity-матрицу, как есть.
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.rev).toBe(original.rev + 1);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(11);
    expect(parsed.primitives[0].groupId).toBe('grp_0000000001');
    expect(parsed.primitives[1].groupId).toBe('grp_0000000001');
    expect(parsed.primitives[3]).toMatchObject({ width: 0.5 });
    expect(parsed.primitives[4]).toMatchObject({ width: 0.35 });
    expect(parsed.tokens.map((token) => token.groupId)).toEqual([
      'grp_0000000002',
      'grp_0000000002',
    ]);
  });

  it('v10 в локации с порталами: обе сцены 10→11, порталы и локация сохраняются', () => {
    const { source, target } = expectLocatedPairUpgrade(
      harness,
      makeSceneV10,
      10,
    );
    expect(source.v).toBe(11);
    expect(source.portals).toEqual([scenePortal()]);
    expect(target.v).toBe(11);
    expect(target.locationId).toBe('loc_0000000001');
  });
});

describe('сцена v10: невалидный width, группы, texture и matrix', () => {
  it.each([
    [
      'rect',
      rectWith(undefined, { width: 0.5 }),
      'width у rect допустим только с v11',
    ],
    [
      'ellipse',
      {
        id: 'sp_0000000021',
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: 8,
        cy: 8,
        rx: 2,
        ry: 1,
        width: 0.5,
      },
      'width у ellipse допустим только с v11',
    ],
    [
      'polygon',
      {
        id: 'sp_0000000022',
        kind: 'polygon',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 2, y: 2 },
          { x: 6, y: 2 },
          { x: 4, y: 5 },
        ],
        width: 0.5,
      },
      'width у polygon допустим только с v11',
    ],
    [
      'closed arc',
      {
        id: 'sp_0000000023',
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
        width: 0.5,
      },
      'width недопустим у closed arc',
    ],
  ] as Array<[string, Record<string, unknown>, string]>)(
    'v10: width у %s — ошибка «сцена v10 невалидна», без записи и .bak',
    (_label, primitive, expected) => {
      expectSceneRefused(
        harness,
        sceneWithV10Primitives([primitive]),
        expected,
      );
    },
  );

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

  it('v10: битая texture и matrix вне холста — ошибка «сцена v10 невалидна»', () => {
    expectSceneRefused(
      harness,
      v10Scene({ texture: 'hard' }),
      'texture должен быть off | soft | strong',
    );
    expectSceneRefused(
      harness,
      sceneWithV10Primitives([rectWith([1, 0, 0, 1, 21, 0])]),
      'мировой образ выходит за холст',
    );
  });
});
