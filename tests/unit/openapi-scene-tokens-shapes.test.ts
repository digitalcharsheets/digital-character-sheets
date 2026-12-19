import { describe, expect, it } from 'vitest';

import {
  arcPrimitive,
  byKind,
  getValidator,
  GROUP_ID,
  pathPrimitive,
  ROTATION,
  scene,
  schemas,
} from '@tests/support/openapi-scene-helpers';

/**
 * OpenAPI 1.16.0: `manualVitals` токена (`SceneTokenManualVitals`),
 * `groupId` токена (v10, плоские однородные группы), применимость `holes`
 * (только polygon), `width` 0.1–2 у всех фигур (v11: rect/ellipse/polygon/
 * polyline/arc/path), минимум 3 точки у полигона. Схема фиксирует форму и
 * диапазоны; `current <= max` и однородность групп проверяет сервер
 * (`tests/unit/parties-scenes.test.ts`, `tests/unit/scene/scene-v11-width.test.ts`).
 */

const token = {
  id: 'tk_0000000001',
  kind: 'npc',
  label: 'Страж',
  x: 1,
  y: 1,
  size: 1,
  visible: true,
  showHp: true,
};

const polygonOf = (overrides: Record<string, unknown> = {}) => ({
  id: 'sp_0000000003',
  kind: 'polygon',
  role: 'hazard',
  opacity: 1,
  points: [
    { x: 1, y: 1 },
    { x: 4, y: 1 },
    { x: 4, y: 4 },
  ],
  ...overrides,
});

const holes = [
  [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ],
];

describe('OpenAPI: manualVitals токена', () => {
  it('SceneTokenManualVitals: целые current 0…9999, max 1…9999, закрытый объект', () => {
    expect(schemas.SceneToken.properties.manualVitals).toEqual({
      $ref: '#/components/schemas/SceneTokenManualVitals',
    });
    expect(schemas.SceneToken.required).not.toContain('manualVitals');
    expect(schemas.SceneTokenManualVitals).toMatchObject({
      type: 'object',
      required: ['current', 'max'],
      additionalProperties: false,
      properties: {
        current: { type: 'integer', minimum: 0, maximum: 9999 },
        max: { type: 'integer', minimum: 1, maximum: 9999 },
      },
    });
    const description = String(schemas.SceneTokenManualVitals.description);
    for (const part of [
      'current <= max',
      '9999',
      'showHp',
      'characterId',
      'server validation',
    ]) {
      expect(description, part).toContain(part);
    }
    expect(String(schemas.SceneToken.description)).toContain('manualVitals');
  });

  it('SceneView принимает валидные manualVitals и отвергает битые', () => {
    const validate = getValidator('SceneView');
    const withVitals = (manualVitals: unknown) =>
      scene({ tokens: [{ ...token, manualVitals }] });

    expect(validate(withVitals({ current: 0, max: 1 }))).toBe(true);
    expect(validate(withVitals({ current: 9999, max: 9999 }))).toBe(true);
    expect(
      validate(
        scene({
          tokens: [
            {
              ...token,
              kind: 'pc',
              characterId: 'char1',
              manualVitals: { current: 5, max: 10 },
            },
          ],
        }),
      ),
    ).toBe(true);
    for (const bad of [
      { current: -1, max: 1 },
      { current: 0, max: 0 },
      { current: 1.5, max: 3 },
      { current: 1, max: 10000 },
      { current: '1', max: 2 },
      { current: 1, max: 2, extra: true },
      {},
      null,
    ]) {
      expect(validate(withVitals(bad)), JSON.stringify(bad)).toBe(false);
    }
    // Межполевое `current <= max` JSON Schema не выражает: его ловит сервер
    // (`parties-scenes.test.ts`: 400 invalid_payload).
    expect(validate(withVitals({ current: 5, max: 3 }))).toBe(true);
  });
});

describe('OpenAPI: groupId токена (v10)', () => {
  it('SceneGroupId и SceneToken.groupId: плоские однородные группы, не в payload', () => {
    const groupDescription = String(schemas.SceneGroupId.description);
    for (const part of ['token', 'flat', 'homogeneous', 'primitives']) {
      expect(groupDescription, part.toLowerCase()).toContain(part);
    }
    expect(schemas.SceneToken.properties.groupId).toEqual({
      $ref: '#/components/schemas/SceneGroupId',
    });
    expect(schemas.SceneToken.required).not.toContain('groupId');
    const tokenDescription = String(schemas.SceneToken.description);
    for (const part of ['groupId', 'flat', 'per-token', 'payload']) {
      expect(tokenDescription, part).toContain(part);
    }
    const primitiveDescription = String(schemas.ScenePrimitive.description);
    expect(primitiveDescription).toContain('homogeneous');
    expect(primitiveDescription).toContain('tokens');
  });

  it('Ajv: валидный groupId токена и группа; битый формат и matrix — false', () => {
    const validate = getValidator('SceneView');
    expect(validate(scene({ tokens: [{ ...token, groupId: GROUP_ID }] }))).toBe(
      true,
    );
    expect(
      validate(
        scene({
          tokens: [
            { ...token, groupId: GROUP_ID },
            { ...token, id: 'tk_0000000002', groupId: GROUP_ID },
          ],
        }),
      ),
    ).toBe(true);
    expect(
      validate(scene({ tokens: [{ ...token, groupId: 'grp_bad' }] })),
    ).toBe(false);
    expect(
      validate(
        scene({ tokens: [{ ...token, groupId: GROUP_ID, matrix: ROTATION }] }),
      ),
    ).toBe(false);
    // Однородность (один groupId у примитивов и токенов) — межэлементное
    // правило: JSON Schema его не выражает, его ловит strict-валидатор.
    expect(
      validate(
        scene({
          primitives: [arcPrimitive({ groupId: GROUP_ID })],
          tokens: [{ ...token, groupId: GROUP_ID }],
        }),
      ),
    ).toBe(true);
  });
});

describe('OpenAPI: holes только у polygon, width у всех фигур v11', () => {
  it('форма и описания применимости', () => {
    const polygon = byKind('polygon');
    const polyline = byKind('polyline');
    expect(polygon.properties?.holes).toMatchObject({
      type: 'array',
      maxItems: 64,
      items: { type: 'array', minItems: 3, maxItems: 64 },
    });
    expect(String(polygon.properties?.holes.description)).toContain('polygon');
    for (const kind of ['rect', 'ellipse', 'polygon', 'polyline']) {
      const width = byKind(kind).properties?.width;
      expect(width, `${kind}.width`).toMatchObject({
        type: 'number',
        minimum: 0.1,
        maximum: 2,
      });
      expect(String(width?.description), `${kind}: v11`).toContain('v11');
    }
    expect(String(polygon.properties?.width.description)).toContain('polygon');
    expect(String(polyline.properties?.width.description)).toContain('v11');
    expect(schemas.SceneArc.properties.width).toMatchObject({
      type: 'number',
      minimum: 0.1,
      maximum: 2,
    });
    expect(String(schemas.SceneArc.properties.width.description)).toContain(
      'v11',
    );
    expect(String(schemas.ScenePrimitive.description)).toContain('v11');
    expect(String(polyline.properties?.holes.description)).toContain('polygon');
  });

  it('Ajv: polygon holes/3 точки, width у rect/ellipse/polygon/arc; лишнее — false', () => {
    const validate = getValidator('SceneView');
    const view = (primitive: Record<string, unknown>) =>
      validate(scene({ primitives: [primitive] }));
    const rect = {
      id: 'sp_0000000004',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 1,
      y: 1,
      w: 4,
      h: 2,
    };
    const ellipse = {
      id: 'sp_0000000005',
      kind: 'ellipse',
      role: 'water',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 2,
      ry: 1,
    };

    expect(view(polygonOf({ holes }))).toBe(true);
    expect(view(polygonOf({ holes: [] }))).toBe(true);
    expect(view(polygonOf({ kind: 'polyline', holes }))).toBe(false);
    expect(view(polygonOf({ width: 0.5 }))).toBe(true);
    expect(view(polygonOf({ kind: 'polyline', width: 0.5 }))).toBe(true);
    expect(view({ ...rect, width: 0.5 })).toBe(true);
    expect(view({ ...ellipse, width: 2 })).toBe(true);
    expect(view(arcPrimitive({ closed: true, width: 0.5 }))).toBe(true);
    for (const bad of [
      { ...rect, width: 0.05 },
      { ...rect, width: 2.5 },
      { ...ellipse, width: 0 },
      { ...ellipse, width: '0.5' },
      polygonOf({ width: 2.1 }),
      arcPrimitive({ closed: true, width: 3 }),
      arcPrimitive({ width: 0.05 }),
    ]) {
      expect(view(bad), JSON.stringify(bad)).toBe(false);
    }
    // Метка width не хранит: поле запрещено закрытой схемой.
    expect(
      view({
        id: 'sp_0000000006',
        kind: 'label',
        opacity: 1,
        x: 2,
        y: 2,
        text: 'Метка',
        width: 0.5,
      }),
    ).toBe(false);
    expect(
      view(
        polygonOf({
          points: [
            { x: 1, y: 1 },
            { x: 4, y: 1 },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      view({
        ...polygonOf({ kind: 'polyline' }),
        points: [
          { x: 1, y: 1 },
          { x: 4, y: 1 },
        ],
      }),
    ).toBe(true);
    // arc/path несут собственные правила width; holes у них запрещены.
    expect(view(pathPrimitive({ holes: [] }))).toBe(false);
    expect(view(arcPrimitive({ holes: [] }))).toBe(false);
  });
});
