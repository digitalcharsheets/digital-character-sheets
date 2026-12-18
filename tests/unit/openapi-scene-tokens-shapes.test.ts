import { describe, expect, it } from 'vitest';

import {
  arcPrimitive,
  byKind,
  getValidator,
  pathPrimitive,
  scene,
  schemas,
} from '@tests/support/openapi-scene-helpers';

/**
 * OpenAPI 1.14.0, уточнение без смены версии API: `manualVitals` токена
 * (`SceneTokenManualVitals`), применимость `holes` (только polygon) и
 * `width` (только polyline у базовых фигур), минимум 3 точки у полигона.
 * Схема фиксирует форму и диапазоны; `current <= max` проверяет сервер
 * (`tests/unit/parties-scenes.test.ts`).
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

describe('OpenAPI: holes только у polygon, width только у polyline', () => {
  it('форма и описания применимости', () => {
    const polygon = byKind('polygon');
    const polyline = byKind('polyline');
    expect(polygon.properties?.holes).toMatchObject({
      type: 'array',
      maxItems: 64,
      items: { type: 'array', minItems: 3, maxItems: 64 },
    });
    expect(String(polygon.properties?.holes.description)).toContain('polygon');
    expect(String(polygon.properties?.width.description)).toContain('polyline');
    expect(polyline.properties?.width).toMatchObject({
      type: 'number',
      minimum: 0.1,
      maximum: 2,
    });
    expect(String(polyline.properties?.width.description)).toContain(
      'polyline',
    );
    expect(String(polyline.properties?.holes.description)).toContain('polygon');
  });

  it('Ajv: polygon holes/3 точки, polyline width/2 точки; лишнее — false', () => {
    const validate = getValidator('SceneView');
    const view = (primitive: Record<string, unknown>) =>
      validate(scene({ primitives: [primitive] }));

    expect(view(polygonOf({ holes }))).toBe(true);
    expect(view(polygonOf({ holes: [] }))).toBe(true);
    expect(view(polygonOf({ kind: 'polyline', holes }))).toBe(false);
    expect(view(polygonOf({ width: 0.5 }))).toBe(false);
    expect(view(polygonOf({ kind: 'polyline', width: 0.5 }))).toBe(true);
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
