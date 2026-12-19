import { describe, expect, it } from 'vitest';

import {
  arcPrimitive,
  byKind,
  getValidator,
  GROUP_ID,
  legacyPath,
  pathPrimitive,
  ROTATION,
  scene,
} from '@tests/support/openapi-scene-helpers';

/**
 * OpenAPI 1.16.0: Ajv-проверка v11-сцены с `matrix` на всех видах фигур и
 * метке, невалидных матриц, запрета `matrix` на токенах/порталах/сцене и
 * сохранённых ограничений v7-геометрии. Форма схем (`SceneMatrix`,
 * `matrix` во всех вариантах), `texture`, группы токенов, `width` и версии —
 * в `openapi-scene-v11.test.ts` и `openapi-scene-tokens-shapes.test.ts`.
 */

/** Все виды фигур и label с матрицами: поворот, масштаб, skew, отражение. */
function matrixPrimitives(): Array<Record<string, unknown>> {
  return [
    arcPrimitive({
      closed: true,
      width: 1.5,
      groupId: GROUP_ID,
      label: 'Башня',
      matrix: [-1, 0, 0, 1, 20, 0],
    }),
    pathPrimitive({
      groupId: GROUP_ID,
      width: 0.4,
      label: 'Зал',
      matrix: [1, 0.5, 0, 1, 0, 0],
    }),
    {
      id: 'sp_0000000003',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      width: 0.5,
      groupId: GROUP_ID,
      matrix: ROTATION,
    },
    {
      id: 'sp_0000000004',
      kind: 'ellipse',
      role: 'water',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 2,
      ry: 1,
      width: 1.25,
      matrix: [1.5, 0, 0, 0.75, 2, -1],
    },
    {
      id: 'sp_0000000006',
      kind: 'polygon',
      role: 'hazard',
      opacity: 1,
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 4, y: 5 },
      ],
      width: 0.75,
      matrix: [1, 0, 0, 1, 3, 2],
    },
    {
      id: 'sp_0000000007',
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
      id: 'sp_0000000008',
      kind: 'label',
      opacity: 1,
      x: 4,
      y: 4,
      text: 'Метка',
      matrix: ROTATION,
    },
  ];
}

describe('OpenAPI 1.16.0: v11-сцена проходит Ajv с matrix', () => {
  it('валидная v11-сцена с texture, width и matrix на всех видах фигур и label', () => {
    const validate = getValidator('SceneView');
    const valid = scene({ texture: 'strong', primitives: matrixPrimitives() });
    expect(validate(valid), JSON.stringify(validate.errors)).toBe(true);
    // Каждый вид получил matrix; без matrix сцена тоже валидна.
    for (const kind of [
      'rect',
      'ellipse',
      'polygon',
      'polyline',
      'arc',
      'path',
      'label',
    ]) {
      expect(byKind(kind).properties?.matrix).toEqual({
        $ref: '#/components/schemas/SceneMatrix',
      });
    }
    expect(
      validate(scene({ primitives: [arcPrimitive(), pathPrimitive()] })),
    ).toBe(true);
  });

  it('SceneMatrix — ровно 6 чисел; алгебра (det/σ/перенос) проверяется сервером', () => {
    const validate = getValidator('SceneView');
    for (const matrix of [
      [1, 0, 0, 1, 0],
      [1, 0, 0, 1, 0, 0, 0],
      [1, 0, 0, 1, 0, 'x'],
      [1, 0, 0, 1, 0, null],
    ]) {
      expect(
        validate(scene({ primitives: [{ ...arcPrimitive(), matrix }] })),
      ).toBe(false);
    }
    expect(
      validate(
        scene({
          primitives: [{ ...arcPrimitive(), matrix: 'matrix(1 0 0 1 0 0)' }],
        }),
      ),
    ).toBe(false);
    // Валидные на вид массивы из 6 чисел схема пропускает: семантику
    // (|det|, σ, |e|,|f|, округление, identity) проверяет strict-валидатор.
    for (const matrix of [
      ROTATION,
      [0.01, 0, 0, 1, 0, 0],
      [-1, 0, 0, 1, 10000, -10000],
      [1, 0, 0, 1, 0, 0],
    ]) {
      expect(
        validate(scene({ primitives: [{ ...arcPrimitive(), matrix }] })),
      ).toBe(true);
    }
  });

  it('matrix запрещена на токене, портале и самой сцене', () => {
    const validate = getValidator('SceneView');
    expect(
      validate(
        scene({
          tokens: [
            {
              id: 'tk_0000000001',
              kind: 'npc',
              label: 'Страж',
              x: 1,
              y: 1,
              size: 1,
              visible: true,
              showHp: false,
              matrix: ROTATION,
            },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      validate(
        scene({
          locationId: 'loc_0000000001',
          portals: [
            {
              id: 'po_0000000001',
              targetSceneId: 'sc_0000000002',
              x: 2,
              y: 2,
              matrix: ROTATION,
            },
          ],
        }),
      ),
    ).toBe(false);
    expect(validate(scene({ matrix: ROTATION }))).toBe(false);
  });

  it('v7-геометрия и запреты сохранены: v6 path, arc/path; groupId токена — v10, width — v11', () => {
    const validate = getValidator('SceneView');
    expect(validate(scene({ primitives: [legacyPath] }))).toBe(false);
    const token = {
      id: 'tk_0000000001',
      kind: 'npc',
      label: 'Страж',
      x: 1,
      y: 1,
      size: 1,
      visible: true,
      showHp: false,
    };
    // v10: groupId токена валиден, но только в формате grp_ + 10 Crockford.
    expect(validate(scene({ tokens: [{ ...token, groupId: GROUP_ID }] }))).toBe(
      true,
    );
    for (const groupId of ['grp_bad', GROUP_ID.replace('grp_', ''), 42, null]) {
      expect(
        validate(scene({ tokens: [{ ...token, groupId }] })),
        String(groupId),
      ).toBe(false);
    }
    for (const bad of [
      pathPrimitive({ fillRule: 'nonzero' }),
      pathPrimitive({ contours: [] }),
      pathPrimitive({ holes: [] }),
      arcPrimitive({ rx: 0 }),
      arcPrimitive({ start: 360 }),
    ]) {
      expect(validate(scene({ primitives: [bad] }))).toBe(false);
    }
  });
});
