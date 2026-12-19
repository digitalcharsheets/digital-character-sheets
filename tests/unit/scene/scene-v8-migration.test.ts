import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  type SceneMatrix,
} from '@/lib/scene';

import {
  GROUP_ID,
  LOCATION_ID,
  PATH_ID,
  pt,
  rawV6,
  testArc,
  testInitiative,
  testLabel,
  testPath,
  testPortal,
  testToken,
  v6Path,
  withPrimitives,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Ленивое чтение старых записей в v11 (`upgrade.ts` + `normalizeSceneRecord`):
 * v7 → v11 без `matrix`, v6/v5 → v11, `matrix` в старом входе запрещена,
 * `texture` получает `off`, `lenientGeometry` действует только по опции и
 * матрицу не ослабляет. Сцена v8→v11, v9→v11, v10→v11 и строгий разбор v11 —
 * в `scene-v9-migration.test.ts`, `scene-v10-migration.test.ts`,
 * `scene-v11-migration.test.ts` и `scene-v9-validation.test.ts`; матрица и
 * мировые границы — в
 * `scene-v8-validation.test.ts` и `scene-affine-world-bounds.test.ts`.
 * `lenientGeometry` ослабляет только шаг 0.5, но не мировой AABB.
 */

const IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];
// Поворот rect 6×3 вокруг центра (7, 5.5) на 90° — пример из контракта.
const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];

/**
 * Сырая запись v7: поля те же, что у v11, но версия прежняя. Фактуры в v7 не
 * было, поэтому `texture` из текущей фикстуры очищаем; тест на отказ v7 с
 * `texture` передаёт его в `overrides`.
 */
function rawV7(
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  const { texture: _texture, ...base } = makeTestScene();
  return { ...base, v: 7, primitives, ...overrides };
}

function rectWith(matrix: unknown) {
  return {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    matrix,
  };
}

describe('ленивое чтение v7 → v11', () => {
  /** Валидная v7-сцена: arc, path, группа, токены, порталы, инициатива. */
  function validV7() {
    return rawV7(
      [
        testArc(),
        testPath({ groupId: GROUP_ID }),
        rectWith(undefined),
        {
          id: 'sp_0000000002',
          kind: 'ellipse',
          role: 'water',
          opacity: 1,
          cx: 8,
          cy: 8,
          rx: 3,
          ry: 2,
        },
        {
          id: 'sp_0000000003',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [pt(1, 1), pt(4, 1), pt(4, 4)],
        },
        {
          id: 'sp_0000000004',
          kind: 'polyline',
          role: 'wall',
          opacity: 1,
          points: [pt(1, 1), pt(4, 4)],
        },
        testLabel({ id: 'sp_0000000005', groupId: GROUP_ID }),
      ],
      {
        rev: 5,
        locationId: LOCATION_ID,
        portals: [testPortal()],
        tokens: [testToken()],
        initiative: testInitiative(),
      },
    );
  }

  it('v7 читается как v11 без matrix; поля v7, rev, даты и порталы целы', () => {
    const raw = validV7();
    const parsed = normalizeSceneRecord(raw)!;
    expect(parsed).toMatchObject({
      v: 11,
      id: 'sc_AAAAAAAAAA',
      rev: 5,
      locationId: LOCATION_ID,
      tokens: [testToken()],
      portals: [testPortal()],
      initiative: testInitiative(),
    });
    expect(parsed).not.toHaveProperty('matrix');
    expect(parsed.primitives).toHaveLength(7);
    expect(parsed.primitives[0]).toMatchObject({
      kind: 'arc',
      cx: 8,
      cy: 8,
      start: 0,
      end: 180,
    });
    expect(parsed.primitives[1]).toMatchObject({
      id: PATH_ID,
      kind: 'path',
      groupId: GROUP_ID,
    });
    expect(parsed.primitives[6]).toMatchObject({
      kind: 'label',
      groupId: GROUP_ID,
    });
    for (const primitive of parsed.primitives) {
      expect(primitive).not.toHaveProperty('matrix');
    }
    // upgradeSceneV7 даёт ту же запись v11 с `texture: 'off'`.
    expect(parsed).toMatchObject({ texture: 'off' });
    expect(upgradeSceneV7(raw)).toEqual(parsed);
  });

  it('upgradeSceneV7 берёт только v7: v8/v6/null — null', () => {
    expect(upgradeSceneV7(rawV7())).toMatchObject({ v: 11 });
    expect(upgradeSceneV7(makeTestScene())).toBeNull();
    expect(upgradeSceneV7({ ...rawV7(), v: 6 })).toBeNull();
    expect(upgradeSceneV7({ ...rawV7(), v: 5 })).toBeNull();
    expect(upgradeSceneV7(null)).toBeNull();
    expect(upgradeSceneV7('oops')).toBeNull();
  });

  it('v7 с matrix в любом месте даёт null (включая identity)', () => {
    const matrix = ROTATE_90;
    const scenes = [
      rawV7([testLabel({ matrix })]),
      rawV7([testPath({ matrix })]),
      rawV7([testArc({ matrix })]),
      rawV7([rectWith(matrix)]),
      rawV7([], { tokens: [testToken({ matrix })] }),
      rawV7([], { locationId: LOCATION_ID, portals: [testPortal({ matrix })] }),
      rawV7([], { matrix }),
      rawV7([testLabel({ matrix: IDENTITY })]),
    ];
    for (const scene of scenes) {
      expect(upgradeSceneV7(scene)).toBeNull();
      expect(normalizeSceneRecord(scene)).toBeNull();
    }
  });

  it('валидирует v7-поля: битые arc/path/groupId отклоняются', () => {
    expect(upgradeSceneV7(rawV7([v6Path()]))).toBeNull();
    expect(
      upgradeSceneV7(rawV7([testPath({ fillRule: 'nonzero' })])),
    ).toBeNull();
    expect(upgradeSceneV7(rawV7([testArc({ end: 360 })]))).toBeNull();
    expect(
      upgradeSceneV7(rawV7([testLabel({ groupId: 'grp_bad' })])),
    ).toBeNull();
    expect(normalizeSceneRecord(rawV7([testArc({ start: -1 })]))).toBeNull();
  });

  it('lenientGeometry — только по опции: off-grid rect в v7', () => {
    const legacy = rawV7([
      {
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1.3,
        y: 1,
        w: 2,
        h: 2,
      },
    ]);
    expect(upgradeSceneV7(legacy)).toBeNull();
    expect(
      upgradeSceneV7(legacy, new Set(), { lenientGeometry: false }),
    ).toBeNull();
    const lenient = upgradeSceneV7(legacy, new Set(), {
      lenientGeometry: true,
    });
    expect(lenient).toMatchObject({ v: 11, texture: 'off' });
    expect(lenient?.primitives[0]).toMatchObject({ x: 1.3 });
    // normalizeSceneRecord читает с диска мягко.
    expect(normalizeSceneRecord(legacy)?.primitives[0]).toMatchObject({
      x: 1.3,
    });
  });
});

describe('ленивое чтение v6/v5 → v11', () => {
  it('v6 и v5 поднимаются до v11 без matrix', () => {
    const v6 = rawV6([v6Path({ groupId: GROUP_ID })], { rev: 3 });
    const fromV6 = normalizeSceneRecord(v6)!;
    expect(fromV6).toMatchObject({ v: 11, texture: 'off', rev: 3 });
    expect(fromV6.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      groupId: GROUP_ID,
    });
    expect(fromV6.primitives[0]).not.toHaveProperty('matrix');
    expect(upgradeSceneV6(v6)).toMatchObject({ v: 11 });
    expect(upgradeSceneV6(makeTestScene())).toBeNull();
    expect(upgradeSceneV6({ ...v6, v: 7 })).toBeNull();

    const v5 = {
      ...rawV6([v6Path()], { locationId: LOCATION_ID }),
      v: 5,
    };
    const fromV5 = normalizeSceneRecord(v5)!;
    expect(fromV5).toMatchObject({
      v: 11,
      texture: 'off',
      locationId: LOCATION_ID,
    });
    expect(fromV5).not.toHaveProperty('matrix');
    expect(upgradeSceneV5(v5)).toMatchObject({ v: 11 });
    expect(upgradeSceneV5(makeTestScene())).toBeNull();
  });

  it('v6/v5 с matrix в примитиве, токене или сцене дают null', () => {
    const matrix = ROTATE_90;
    expect(normalizeSceneRecord(rawV6([rectWith(matrix)]))).toBeNull();
    expect(
      normalizeSceneRecord(rawV6([], { tokens: [testToken({ matrix })] })),
    ).toBeNull();
    expect(normalizeSceneRecord(rawV6([], { matrix }))).toBeNull();
    expect(upgradeSceneV6(rawV6([rectWith(matrix)]))).toBeNull();
    const v5 = { ...rawV6([], { matrix }), v: 5 };
    expect(normalizeSceneRecord(v5)).toBeNull();
    expect(upgradeSceneV5(v5)).toBeNull();
  });
});

describe('strict v11 и lenientGeometry', () => {
  it('strict-разбор только v11; normalize не читает v12+', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(11);
    expect(parseSceneValue(makeTestScene(), null, true)).toMatchObject({
      v: 11,
      texture: 'off',
    });
    for (const version of [5, 6, 7, 8, 9, 10]) {
      expect(() =>
        parseSceneValue({ ...makeTestScene(), v: version }, null, true),
      ).toThrow('scene version is not supported');
    }
    expect(normalizeSceneRecord({ ...makeTestScene(), v: 12 })).toBeNull();
    expect(normalizeSceneRecord({ ...makeTestScene(), v: 4 })).toBeNull();
  });

  it('matrix не ослабляет локальный шаг 0.5 и сам не ослабляется lenient', () => {
    const offGrid = {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 1.3,
      y: 1,
      w: 2,
      h: 2,
    };
    // Поворот на 90° вокруг (7, 8): образ off-grid rect (1.3, 1, 2, 2)
    // лежит в холсте 24×16, поэтому отказ идёт именно по локальной сетке.
    const validMatrix = [0, 1, -1, 0, 15, 1];
    // Strict: локальный rect вне сетки отклоняется даже с валидной матрицей.
    expect(() =>
      parseSceneValue(
        withPrimitives({ ...offGrid, matrix: validMatrix }),
        null,
        true,
      ),
    ).toThrow('rect.x must be snapped');
    // Чтение с диска мягко к локальной геометрии, но строго к матрице.
    const lenient = parseSceneValue(
      withPrimitives({ ...offGrid, matrix: validMatrix }),
      null,
      true,
      { lenientGeometry: true },
    );
    expect(lenient.primitives[0]).toMatchObject({
      x: 1.3,
      matrix: validMatrix,
    });
    expect(() =>
      parseSceneValue(
        withPrimitives({ ...offGrid, matrix: [200, 0, 0, 1, 0, 0] }),
        null,
        true,
        { lenientGeometry: true },
      ),
    ).toThrow('primitive.matrix scale must be 0.01…100');
    // normalizeSceneRecord: off-grid legacy читается, битая матрица — нет.
    expect(
      normalizeSceneRecord({
        ...makeTestScene(),
        primitives: [{ ...offGrid, matrix: validMatrix }],
      })?.primitives[0],
    ).toMatchObject({ x: 1.3, matrix: validMatrix });
    expect(
      normalizeSceneRecord({
        ...makeTestScene(),
        primitives: [{ ...offGrid, matrix: [200, 0, 0, 1, 0, 0] }],
      }),
    ).toBeNull();
    // Мировая граница холста не ослабляется lenient-режимом: локальный
    // off-grid rect читается, но матрица, выводящая образ за холст, — нет.
    expect(() =>
      parseSceneValue(
        withPrimitives({ ...offGrid, matrix: [1, 0, 0, 1, 25, 0] }),
        null,
        true,
        { lenientGeometry: true },
      ),
    ).toThrow('primitive is outside the scene canvas');
  });
});
