import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  roundSceneMatrix,
  type SceneMatrix,
} from '@/lib/scene';

import {
  LOCATION_ID,
  pt,
  testArc,
  testLabel,
  testPath,
  testPortal,
  testToken,
  withPrimitives,
  withTokens,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Схема v11: `matrix` на фигурах и метках (поле v8), строгий разбор и PATCH.
 * Проверяются алгебраические пределы матрицы, локальные правила v7 и мировые
 * границы холста: мировой AABB фигуры (у метки — якорь) обязан лежать в
 * `[0, cols] × [0, rows]` с допуском 1e-4. Матрицы, выводящие мир за холст,
 * сознательно заменены на «внутри холста»; предельные `|e| = 10000` и
 * `σ1 = 100` проверяются отдельно — алгебра проходит, отказ даёт мир. v9/v8
 * как строгие версии больше не принимаются: ленивое чтение v10→v11, v9→v11,
 * v8→v11, v7/v6/v5→v11 и lenient-режим — в `scene-v9-migration.test.ts`,
 * `scene-v10-migration.test.ts`, `scene-v11-migration.test.ts` и
 * `scene-v8-migration.test.ts`.
 */

const IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];
// Поворот rect 6×3 вокруг центра (7, 5.5) на 90° — пример из контракта.
const ROTATE_90: SceneMatrix = [0, 1, -1, 0, 12.5, -1.5];
// Поворот на 90° вокруг (7, 8): в холст 24×16 помещаются все семь видов.
const ROTATE_90_ALL_KINDS: SceneMatrix = [0, 1, -1, 0, 15, 1];

/** Все семь видов-носителей `matrix` с заданным значением поля. */
/** Все семь видов-носителей `matrix` с заданным значением поля. */
function allKindsWith(matrix: unknown) {
  return [
    {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 4,
      y: 4,
      w: 6,
      h: 3,
      matrix,
    },
    {
      id: 'sp_0000000002',
      kind: 'ellipse',
      role: 'water',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 3,
      ry: 2,
      matrix,
    },
    testArc({ id: 'sp_0000000003', matrix }),
    testPath({ id: 'sp_0000000004', matrix }),
    {
      id: 'sp_0000000005',
      kind: 'polygon',
      role: 'floor',
      opacity: 1,
      points: [pt(1, 1), pt(4, 1), pt(4, 4)],
      matrix,
    },
    {
      id: 'sp_0000000006',
      kind: 'polyline',
      role: 'wall',
      opacity: 1,
      points: [pt(1, 1), pt(4, 4)],
      width: 0.4,
      matrix,
    },
    testLabel({ id: 'sp_0000000007', matrix }),
  ];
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

describe('strict v11: matrix на фигурах и метках', () => {
  it('сохраняет валидную матрицу у всех семи видов и перечитывает её', () => {
    const parsed = parseSceneValue(
      withPrimitives(...allKindsWith(ROTATE_90_ALL_KINDS)),
      null,
      true,
    );
    expect(parsed.v).toBe(11);
    expect(parsed.primitives.map((primitive) => primitive.kind)).toEqual([
      'rect',
      'ellipse',
      'arc',
      'path',
      'polygon',
      'polyline',
      'label',
    ]);
    for (const primitive of parsed.primitives) {
      expect(primitive.matrix, primitive.id).toEqual(ROTATE_90_ALL_KINDS);
    }
    // Записанное значение проходит тот же строгий разбор без изменений.
    const reread = parseSceneValue(
      JSON.parse(JSON.stringify(parsed)),
      null,
      true,
    );
    expect(reread).toEqual(parsed);
  });

  it('округляет до 1e-6: cos 90° = 0, -0 → 0, длинные дроби режутся', () => {
    const parsed = parseSceneValue(
      withPrimitives(
        {
          ...rectWith(undefined),
          matrix: [
            Math.cos(Math.PI / 2),
            Math.sin(Math.PI / 2),
            -Math.sin(Math.PI / 2),
            Math.cos(Math.PI / 2),
            12.5,
            -1.5,
          ],
        },
        testLabel({
          id: 'sp_0000000002',
          matrix: [1.2345678, -0, 0, 1, -0.0000004, 0],
        }),
      ),
      null,
      true,
    );
    expect(parsed.primitives[0].matrix).toEqual(ROTATE_90);
    const labelMatrix = parsed.primitives[1].matrix!;
    expect(labelMatrix).toEqual([1.234568, 0, 0, 1, 0, 0]);
    expect(Object.is(labelMatrix[1], 0)).toBe(true);
    expect(Object.is(labelMatrix[4], 0)).toBe(true);
  });

  it('identity опускается — и явная, и полученная округлением', () => {
    for (const matrix of [IDENTITY, [1.0000004, -0, 0, 0.9999996, 6e-17, -0]]) {
      const parsed = parseSceneValue(
        withPrimitives(...allKindsWith(matrix)),
        null,
        true,
      );
      for (const primitive of parsed.primitives) {
        expect(
          primitive,
          `${primitive.id}: ${String(matrix)}`,
        ).not.toHaveProperty('matrix');
      }
    }
  });

  it('без matrix поле не появляется (identity по умолчанию)', () => {
    const parsed = parseSceneValue(
      withPrimitives(...allKindsWith(undefined)),
      null,
      true,
    );
    for (const primitive of parsed.primitives) {
      expect(primitive).not.toHaveProperty('matrix');
    }
  });

  const INVALID: Array<[string, unknown, string]> = [
    ['не массив', 'matrix', 'primitive.matrix must be an array of 6 finite'],
    ['null', null, 'primitive.matrix must be an array of 6 finite'],
    [
      '5 чисел',
      [1, 0, 0, 1, 0],
      'primitive.matrix must be an array of 6 finite',
    ],
    [
      '7 чисел',
      [1, 0, 0, 1, 0, 0, 0],
      'primitive.matrix must be an array of 6 finite',
    ],
    [
      'строка в компоненте',
      [1, 0, 0, 1, 0, '0'],
      'primitive.matrix must be an array of 6 finite',
    ],
    [
      'NaN',
      [NaN, 0, 0, 1, 0, 0],
      'primitive.matrix must be an array of 6 finite',
    ],
    [
      'Infinity',
      [1, 0, 0, Infinity, 0, 0],
      'primitive.matrix must be an array of 6 finite',
    ],
    [
      '-Infinity',
      [1, 0, 0, 1, 0, -Infinity],
      'primitive.matrix must be an array of 6 finite',
    ],
    ['нулевой det', [0, 0, 0, 0, 0, 0], 'primitive.matrix is singular'],
    ['вырожденный det', [1, 2, 2, 4, 0, 0], 'primitive.matrix is singular'],
    ['|det| < 1e-6', [0.001, 0, 0, 0.0005, 0, 0], 'is singular'],
    ['σ2 < 0.01', [0.005, 0, 0, 1, 0, 0], 'scale must be 0.01…100'],
    ['σ1 > 100', [100.5, 0, 0, 1, 0, 0], 'scale must be 0.01…100'],
    ['σ1 > 100 после округления', [100.0000006, 0, 0, 1, 0, 0], 'scale'],
    [
      '|e| > 10000',
      [1, 0, 0, 1, 10000.5, 0],
      'translation must be within ±10000',
    ],
    [
      '|f| > 10000',
      [1, 0, 0, 1, 0, -10000.5],
      'translation must be within ±10000',
    ],
  ];

  it.each(INVALID)(
    'отклоняет невалидную матрицу на rect и label: %s',
    (_name, matrix, message) => {
      expect(() =>
        parseSceneValue(withPrimitives(rectWith(matrix)), null, true),
      ).toThrow(message);
      expect(() =>
        parseSceneValue(withPrimitives(testLabel({ matrix })), null, true),
      ).toThrow(message);
    },
  );

  it('проверяет matrix у всех семи видов, а не только у rect/label', () => {
    expect(() =>
      parseSceneValue(
        withPrimitives(...allKindsWith([1, 2, 2, 4, 0, 0])),
        null,
        true,
      ),
    ).toThrow('primitive.matrix is singular');
  });

  it('принимает алгебраические границы и отражение, если мир внутри холста', () => {
    const accepted: SceneMatrix[] = [
      [0.01, 0, 0, 1, 0, 0], // σ2 = 0.01: rect 4..10 × 4..7 → 0.04..0.1 × 4..7
      [0.5000004, 0, 0, 1, 0, 0], // округляется до σ2 = 0.5; x 2..5
      [-1, 0, 0, 1, 10, 0], // отражение по X: x 4..10 → 0..6
      [0, 1, 1, 0, 0, 0], // отражение относительно y = x: x 4..7, y 4..10
      [0, 1, -1, 0, 15, 1], // поворот на 90° вокруг (7, 8)
      [2, 0, 0, 0.5, 0, 2], // неравномерный масштаб: x 8..20, y 4..5.5
    ];
    for (const matrix of accepted) {
      const parsed = parseSceneValue(
        withPrimitives(rectWith(matrix)),
        null,
        true,
      );
      expect(parsed.primitives[0].matrix, JSON.stringify(matrix)).toEqual(
        roundSceneMatrix(matrix),
      );
    }
  });

  it('предельные σ1 = 100 и |e| = 10000 проходят алгебру, но мир решает холст', () => {
    // σ1 = 100 у метки в (0, 0): якорь остаётся в холсте, масштаб допустим.
    const hugeScale = parseSceneValue(
      withPrimitives(testLabel({ x: 0, y: 0, matrix: [100, 0, 0, 1, 0, 0] })),
      null,
      true,
    );
    expect(hugeScale.primitives[0].matrix).toEqual([100, 0, 0, 1, 0, 0]);
    // Те же предельные значения у rect выводят образ за холст: это уже
    // мировая ошибка, а не отказ алгебраического лимита.
    expect(() =>
      parseSceneValue(
        withPrimitives(rectWith([100, 0, 0, 1, 0, 0])),
        null,
        true,
      ),
    ).toThrow('primitive is outside the scene canvas');
    expect(() =>
      parseSceneValue(
        withPrimitives(rectWith([1, 0, 0, 1, 10000, -10000])),
        null,
        true,
      ),
    ).toThrow('primitive is outside the scene canvas');
  });

  it('отклоняет matrix на токене, портале и самой сцене — в записи и PATCH', () => {
    const grid = makeTestScene().grid;
    const token = testToken({ matrix: ROTATE_90 });
    expect(() => parseSceneValue(withTokens(token), null, true)).toThrow(
      'matrix is not allowed for tokens',
    );
    expect(() => parseScenePatch({ tokens: [token] }, grid)).toThrow(
      'matrix is not allowed for tokens',
    );

    const portal = testPortal({ matrix: ROTATE_90 });
    const withPortal = {
      ...makeTestScene(),
      locationId: LOCATION_ID,
      portals: [portal],
    };
    expect(() => parseSceneValue(withPortal, null, true)).toThrow(
      'matrix is not allowed for portals',
    );
    expect(() => parseScenePatch({ portals: [portal] }, grid)).toThrow(
      'matrix is not allowed for portals',
    );

    const sceneWithMatrix = { ...makeTestScene(), matrix: ROTATE_90 };
    expect(() => parseSceneValue(sceneWithMatrix, null, true)).toThrow(
      'matrix is not allowed on the scene',
    );
    expect(normalizeSceneRecord(sceneWithMatrix)).toBeNull();
    expect(() => parseScenePatch({ matrix: ROTATE_90 }, grid)).toThrow(
      'matrix is not allowed on the scene',
    );
    expect(() => parseScenePatch({ v: 11, matrix: ROTATE_90 }, grid)).toThrow(
      'matrix is not allowed on the scene',
    );
    for (const version of [8, 9, 10]) {
      expect(() =>
        parseScenePatch({ v: version, matrix: ROTATE_90 }, grid),
      ).toThrow('scene version is not supported');
    }
  });
});

describe('PATCH v11: matrix и версия', () => {
  const grid = makeTestScene().grid;

  it('принимает v11 и матрицу в примитивах, опускает identity', () => {
    const patch = parseScenePatch(
      {
        v: 11,
        primitives: [
          ...allKindsWith(ROTATE_90_ALL_KINDS),
          testLabel({ id: 'sp_0000000008', matrix: IDENTITY }),
        ],
      },
      grid,
    );
    expect(patch.primitives?.map((primitive) => primitive.matrix)).toEqual([
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      ROTATE_90_ALL_KINDS,
      undefined,
    ]);
    expect(patch.primitives?.[7]).not.toHaveProperty('matrix');
  });

  it('отклоняет v7–v10, а также невалидную матрицу в PATCH', () => {
    for (const version of [7, 8, 9, 10]) {
      expect(() => parseScenePatch({ v: version, name: 'Зал' }, grid)).toThrow(
        'scene version is not supported',
      );
    }
    expect(() =>
      parseScenePatch(
        { primitives: [testLabel({ matrix: [1, 2, 2, 4, 0, 0] })] },
        grid,
      ),
    ).toThrow('primitive.matrix is singular');
    expect(() =>
      parseScenePatch({ primitives: [rectWith([0.005, 0, 0, 1, 0, 0])] }, grid),
    ).toThrow('primitive.matrix scale must be 0.01…100');
  });
});
