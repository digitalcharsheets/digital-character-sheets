import { describe, expect, it } from 'vitest';

import {
  asPayload,
  parseScenePatch,
  parseSceneValue,
  PartySceneError,
  primitiveWorldBounds,
  primitiveWorldCanvasBounds,
  primitiveWorldMoveBounds,
  type SceneMatrix,
} from '@/lib/scene';

import {
  testLabel,
  withPrimitives,
} from '@tests/support/curve-validation-shapes';
import {
  BASELINE_SCENE_ID,
  readJsonFile,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectNoopDryRun,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectSceneRefused,
  sceneWithV8Primitives,
  sceneWithV10Primitives,
} from '@tests/support/data-upgrade-scenes-helpers';
import { measureDenseAffineScene } from '@tests/support/scene-affine-dense';
import {
  allAffineKinds,
  arcActualInsideFullOutside,
  arcPrimitive,
  ellipsePrimitive,
  labelPrimitive,
  pathArcActualInsideFullOutside,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  REFLECT_X,
  ROTATE_30,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Мировые границы холста (этап 2): strict-разбор v10 и PATCH отклоняют
 * примитив с `matrix`, чей мировой AABB (у метки — точка якоря) выходит за
 * `[0, cols] × [0, rows]` с допуском 1e-4, ошибкой `invalid_payload`;
 * `lenientGeometry` эту проверку не ослабляет. `data:upgrade` проверяет тот же
 * AABB автономной копией формул (включая допуск и arc actual vs full ellipse)
 * на v8→v10 и v10 no-op. Identity и v7 (без `matrix`) не затронуты.
 */

function rectAt(
  matrix: SceneMatrix,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    matrix,
    ...overrides,
  };
}

describe('strict v10/PATCH: мировые границы холста', () => {
  it('принимает внутри холста все виды под поворотом/skew/отражением', () => {
    for (const matrix of [ROTATE_30, SKEW_X, REFLECT_X]) {
      const primitives = allAffineKinds(matrix);
      const parsed = parseSceneValue(withPrimitives(...primitives), null, true);
      expect(parsed.primitives).toHaveLength(primitives.length);
      const patch = parseScenePatch({ primitives }, makeTestScene().grid);
      expect(patch.primitives).toHaveLength(primitives.length);
    }
  });

  const OUTSIDE: Array<[string, Record<string, unknown>]> = [
    ['rect выходит вправо', rectAt([1, 0, 0, 1, 21, 0])],
    [
      'ellipse выходит вправо',
      { ...ellipsePrimitive({ matrix: [1, 0, 0, 1, 15, 0] }) },
    ],
    [
      'arc выходит вправо',
      { ...arcPrimitive({ matrix: [1, 0, 0, 1, 15, 0] }) },
    ],
    [
      'path выходит вправо',
      { ...pathPrimitive({ matrix: [1, 0, 0, 1, 22, 0] }) },
    ],
    [
      'polygon выходит вправо',
      { ...polygonPrimitive({ matrix: [1, 0, 0, 1, 17, 0] }) },
    ],
    [
      'polyline выходит вправо',
      { ...polylinePrimitive({ matrix: [1, 0, 0, 1, 17, 0] }) },
    ],
    [
      'label-якорь выходит вправо',
      { ...labelPrimitive({ x: 23, y: 8, matrix: [1, 0, 0, 1, 2, 0] }) },
    ],
    ['отражение выводит влево', rectAt([-1, 0, 0, 1, 3, 0])],
    ['skew выводит вправо', rectAt([1, 0, 2, 1, 0, 0], { x: 1, y: 8 })],
    ['поворот выводит вверх', rectAt([0, 1, -1, 0, 0, 0], { x: 1, y: 1 })],
  ];

  it.each(OUTSIDE)(
    'отклоняет %s: parseSceneValue и PATCH — invalid_payload',
    (_name, primitive) => {
      expect(() =>
        parseSceneValue(withPrimitives(primitive), null, true),
      ).toThrow('primitive is outside the scene canvas');
      const error = (() => {
        try {
          asPayload(() =>
            parseScenePatch({ primitives: [primitive] }, makeTestScene().grid),
          );
        } catch (caught) {
          return caught;
        }
        return null;
      })();
      expect(error).toBeInstanceOf(PartySceneError);
      expect(error).toMatchObject({ status: 400, reason: 'invalid_payload' });
      expect((error as PartySceneError).message).toContain(
        'primitive is outside the scene canvas',
      );
    },
  );

  it('допуск 1e-4: выступ 5e-5 принят, 2e-4 — отклонён с обеих сторон', () => {
    const grid = makeTestScene().grid;
    const accept: SceneMatrix[] = [
      [1, 0, 0, 1, 0.00005, 0], // rect x=20,w=4 → правый край 24.00005
      [1, 0, 0, 1, 0.0001, 0], // ровно допуск: 24.0001
    ];
    for (const matrix of accept) {
      const raw = rectAt(matrix, { x: 20, y: 4, w: 4, h: 3 });
      expect(() =>
        parseSceneValue(withPrimitives(raw), null, true),
      ).not.toThrow();
      expect(() => parseScenePatch({ primitives: [raw] }, grid)).not.toThrow();
    }
    // Левый край: rect x=0, e=-5e-5 → -0.00005 в пределах допуска.
    const leftOk = rectAt([1, 0, 0, 1, -0.00005, 0], { x: 0 });
    expect(() =>
      parseSceneValue(withPrimitives(leftOk), null, true),
    ).not.toThrow();
    const acceptLabel = [1, 0, 0, 1, 0.0001, 0] as SceneMatrix;
    const labelAtEdge = testLabel({ x: 24, y: 8, matrix: acceptLabel });
    expect(() =>
      parseSceneValue(withPrimitives(labelAtEdge), null, true),
    ).not.toThrow();

    const reject: Array<[Record<string, unknown>, string]> = [
      [rectAt([1, 0, 0, 1, 0.0002, 0], { x: 20, y: 4, w: 4, h: 3 }), 'справа'],
      [rectAt([1, 0, 0, 1, -0.0002, 0], { x: 0 }), 'слева'],
      [rectAt([1, 0, 0, 1, 0, 0.0002], { y: 12, h: 4 }), 'снизу'],
    ];
    for (const [raw, side] of reject) {
      expect(
        () => parseSceneValue(withPrimitives(raw), null, true),
        side,
      ).toThrow('primitive is outside the scene canvas');
    }
  });

  it('метка: якорь в холсте, текст за холст — принято; якорь за холст — отказ', () => {
    // Рамка текста «Длинная метка» ×2 ≈ 6.52 клетки: выступает за 24, но
    // якорь (23.25, 8) внутри; валидатор проверяет только якорь.
    const overhang = labelPrimitive({
      x: 23,
      y: 8,
      text: 'Длинная метка',
      size: 2,
      matrix: [1, 0, 0, 1, 0.25, 0],
    });
    expect(() =>
      parseSceneValue(withPrimitives(overhang), null, true),
    ).not.toThrow();
    expect(primitiveWorldCanvasBounds(overhang)).toEqual({
      x: 23.25,
      y: 8,
      w: 0,
      h: 0,
    });
    expect(
      primitiveWorldBounds(overhang).x + primitiveWorldBounds(overhang).w,
    ).toBeGreaterThan(24);
    // Якорь 24.25 — отказ, даже если бы текст был коротким.
    const anchorOut = labelPrimitive({
      x: 23,
      y: 8,
      text: 'Я',
      matrix: [1, 0, 0, 1, 1.25, 0],
    });
    expect(() =>
      parseSceneValue(withPrimitives(anchorOut), null, true),
    ).toThrow('primitive is outside the scene canvas');
    // Identity-метка у края с длинным текстом по-прежнему валидна.
    const identityOverhang = testLabel({ x: 23, y: 8, text: 'Длинная метка' });
    expect(() =>
      parseSceneValue(withPrimitives(identityOverhang), null, true),
    ).not.toThrow();
  });

  it('arc и path A: видимая дуга в холсте, полный эллипс образа — нет: принято', () => {
    const arc = arcActualInsideFullOutside();
    const path = pathArcActualInsideFullOutside();
    for (const primitive of [arc, path]) {
      const parsed = parseSceneValue(withPrimitives(primitive), null, true);
      expect(parsed.primitives[0].matrix).toEqual([1, 0, 0, 1, 14, 0]);
      expect(primitiveWorldBounds(primitive)).toEqual({
        x: 18,
        y: 4,
        w: 4,
        h: 4,
      });
      // Move bounds шире видимых: полный эллипс образа тянется до x=26.
      expect(primitiveWorldMoveBounds(primitive)).toEqual({
        x: 18,
        y: 4,
        w: 8,
        h: 8,
      });
    }
    expect(primitiveWorldCanvasBounds(arc)).toEqual({
      x: 18,
      y: 4,
      w: 4,
      h: 4,
    });
  });

  it('lenientGeometry не ослабляет мировые границы', () => {
    const raw = rectAt([1, 0, 0, 1, 25, 0]);
    expect(() =>
      parseSceneValue(withPrimitives(raw), null, true, {
        lenientGeometry: true,
      }),
    ).toThrow('primitive is outside the scene canvas');
  });
});

// ─── data:upgrade: автономная копия мировых границ ─────────────────────────

const harness = setupSceneMigrationHarness();
const { workspace, args, seedScene } = harness;

function sceneWith(
  primitive: Record<string, unknown>,
): Record<string, unknown> {
  return { ...sceneWithV8Primitives([primitive]), primitives: [primitive] };
}

describe('data:upgrade: мировые границы', () => {
  it('v10 no-op: допуск 1e-4 и arc/path actual-vs-full внутри — без изменений', () => {
    const primitives = [
      rectAt([1, 0, 0, 1, 0.00005, 0], { x: 20, y: 4, w: 4, h: 3 }),
      arcActualInsideFullOutside(),
      pathArcActualInsideFullOutside(),
    ] as unknown as Array<Record<string, unknown>>;
    seedScene(sceneWithV10Primitives(primitives), BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);
    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
  });

  it.each([
    [
      'выступ 2e-4 за правый край',
      rectAt([1, 0, 0, 1, 0.0002, 0], { x: 20, y: 4, w: 4, h: 3 }),
    ],
    ['отражение за левый край', rectAt([-1, 0, 0, 1, 3, 0])],
    ['skew за правый край', rectAt([1, 0, 2, 1, 0, 0], { x: 1, y: 8 })],
    [
      'label-якорь за холст',
      labelPrimitive({ x: 23, y: 8, matrix: [1, 0, 0, 1, 2, 0] }),
    ],
  ] as Array<[string, Record<string, unknown>]>)(
    'v8→v9: %s — отказ «мировой образ выходит за холст», без записи и .bak',
    (_name, primitive) => {
      const scene = sceneWith(primitive);
      const file = seedScene(scene, BASELINE_SCENE_ID);
      const original = readJsonFile<Record<string, any>>(file);
      expectSceneRefused(harness, scene, 'мировой образ выходит за холст');
      expect(readJsonFile(file)).toEqual(original);
    },
  );
});

// ─── плотная сцена ──────────────────────────────────────────────────────────

describe('плотная сцена с матрицами', () => {
  it('300 фигур: bounds/move bounds/hit конечны, замер в разумных пределах', () => {
    const stats = measureDenseAffineScene(300, 9);
    // Запас на медленный CI: 300 фигур × (bounds + move bounds + hit) — доли мс.
    expect(stats.medianMs).toBeLessThan(1000);
    expect(stats.maxMs).toBeLessThan(2000);
  });
});
