import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import { API_VERSION } from '@/lib/api-version';
import { openApiDocument } from '@/lib/openapi';

/**
 * OpenAPI 1.11.0: сцена schema v6 (`path`, `groupId`), portable 5.4 в
 * transfer-описаниях. Схемы проверяются Ajv по примерам v6-сцены: path
 * (anchors/closed/width), groupId у примитивов и запрет groupId у токенов.
 */

const schemas = openApiDocument.components.schemas as Record<string, any>;

const GROUP_ID = 'grp_0000000001';

function getValidator(name: string) {
  const ajv = new Ajv2020({
    strict: false,
    allErrors: true,
    validateFormats: false,
  });
  ajv.addSchema(
    { $id: 'openapi-doc', components: openApiDocument.components },
    'openapi-doc',
  );
  const validate = ajv.getSchema(`openapi-doc#/components/schemas/${name}`);
  if (!validate) throw new Error(`схема ${name} не скомпилировалась`);
  return validate;
}

function pathPrimitive(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000001',
    kind: 'path',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 1, y: 1 },
      { x: 3, y: 2 },
      { x: 5, y: 1 },
    ],
    closed: false,
    ...overrides,
  };
}

function scene(overrides: Record<string, unknown> = {}) {
  return {
    v: 6,
    id: 'sc_0000000001',
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    visibleToPlayers: true,
    rev: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('OpenAPI 1.11.0: сцена v6', () => {
  it('версия API 1.11.0 и SceneView.v = 6', () => {
    expect(API_VERSION).toBe('1.11.0');
    expect(openApiDocument.info.version).toBe('1.11.0');
    expect(schemas.SceneView.properties.v).toMatchObject({
      type: 'integer',
      enum: [6],
    });
  });

  it('ScenePrimitive содержит path и groupId у всех примитивов', () => {
    const variants = schemas.ScenePrimitive.oneOf as Array<{
      required?: string[];
      properties?: Record<string, unknown>;
    }>;
    const byKind = (kind: string) =>
      variants.find(
        (variant) =>
          (
            variant.properties?.kind as { enum?: string[] } | undefined
          )?.enum?.includes(kind) === true,
      );
    const path = byKind('path');
    expect(path, 'вариант path').toBeDefined();
    expect(path!.required).toEqual(
      expect.arrayContaining([
        'id',
        'kind',
        'role',
        'opacity',
        'points',
        'closed',
      ]),
    );
    expect(path!.required).not.toContain('width');
    expect(path!.properties).toMatchObject({
      points: { type: 'array', minItems: 2, maxItems: 64 },
      closed: { type: 'boolean' },
      width: { type: 'number', minimum: 0.1, maximum: 2 },
    });
    for (const kind of [
      'rect',
      'ellipse',
      'polygon',
      'polyline',
      'path',
      'label',
    ]) {
      expect(byKind(kind)?.properties?.groupId, `groupId у ${kind}`).toEqual({
        $ref: '#/components/schemas/SceneGroupId',
      });
    }
    expect(byKind('polygon')).toBe(byKind('polyline'));
    expect(schemas.SceneGroupId).toMatchObject({
      type: 'string',
      pattern: '^grp_[0-9A-HJKMNP-TV-Z]{10}$',
    });
    expect(String(schemas.ScenePrimitive.description)).toContain('path');
    expect(String(schemas.ScenePrimitive.description)).toContain('groupId');
  });

  it('SceneToken не принимает groupId', () => {
    const token = schemas.SceneToken as {
      properties: Record<string, unknown>;
      additionalProperties: boolean;
      description?: string;
    };
    expect(token.properties).not.toHaveProperty('groupId');
    expect(token.additionalProperties).toBe(false);
    expect(String(token.description)).toContain('groupId');
  });

  it('валидная сцена v6 с path/groupId проходит SceneView, невалидная — нет', () => {
    const validate = getValidator('SceneView');
    const valid = scene({
      primitives: [
        pathPrimitive({ width: 0.3, groupId: GROUP_ID }),
        pathPrimitive({
          id: 'sp_0000000002',
          role: 'water',
          closed: true,
          groupId: GROUP_ID,
          points: [
            { x: 6, y: 6 },
            { x: 10, y: 6 },
            { x: 10, y: 9 },
          ],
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
          groupId: GROUP_ID,
        },
        {
          id: 'sp_0000000004',
          kind: 'label',
          x: 2,
          y: 2,
          text: 'Вход',
          opacity: 1,
          groupId: GROUP_ID,
        },
      ],
    });
    expect(validate(valid), JSON.stringify(validate.errors)).toBe(true);

    // v5 больше не принимается схемой.
    expect(validate(scene({ v: 5 }))).toBe(false);
    // path без closed и с битым groupId.
    expect(
      validate(
        scene({
          primitives: [
            (() => {
              const { closed: _closed, ...rest } = pathPrimitive();
              return rest;
            })(),
          ],
        }),
      ),
    ).toBe(false);
    expect(
      validate(scene({ primitives: [pathPrimitive({ groupId: 'bad' })] })),
    ).toBe(false);
    // groupId у токена запрещён (additionalProperties: false).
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
              groupId: GROUP_ID,
            },
          ],
        }),
      ),
    ).toBe(false);
    // Дырки у path не предусмотрены схемой.
    expect(
      validate(
        scene({
          primitives: [
            pathPrimitive({
              holes: [
                [
                  { x: 1, y: 1 },
                  { x: 2, y: 1 },
                  { x: 2, y: 2 },
                ],
              ],
            }),
          ],
        }),
      ),
    ).toBe(false);
  });

  it('ScenePatchRequest принимает primitives с path/groupId и опциональный v:6', () => {
    const validate = getValidator('ScenePatchRequest');
    expect(
      validate({
        v: 6,
        primitives: [pathPrimitive({ width: 0.3, groupId: GROUP_ID })],
      }),
    ).toBe(true);
    expect(validate({ v: 5 })).toBe(false);
    expect(
      validate({ primitives: [pathPrimitive({ groupId: GROUP_ID })] }),
    ).toBe(true);
    expect(
      validate({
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
            groupId: GROUP_ID,
          },
        ],
      }),
    ).toBe(false);
  });
});

describe('OpenAPI 1.11.0: transfer 5.4', () => {
  const exportDescription = String(
    (openApiDocument.paths['/api/export'] as any).get.description,
  );
  const importDescription = String(
    (openApiDocument.paths['/api/import'] as any).post.description,
  );

  it('GET /api/export описывает 5.4 и path/groupId', () => {
    expect(exportDescription).toContain('5.4');
    expect(exportDescription).toContain('path');
    expect(exportDescription).toContain('groupId');
    expect(exportDescription).toContain('v6');
  });

  it('POST /api/import описывает 5.3/5.4 и апгрейд сцен', () => {
    expect(importDescription).toContain('5.4');
    expect(importDescription).toContain('5.3');
    expect(importDescription).toContain('path');
    expect(importDescription).toContain('groupId');
    expect(importDescription).toContain('v6');
  });
});
