import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';

import { API_VERSION } from '@/lib/api-version';
import { openApiDocument } from '@/lib/openapi';

/**
 * OpenAPI 1.12.0: сцена schema v7 (`arc`, `path`-контуры L/C/A, `fillRule`),
 * portable 5.5 в transfer-описаниях. Схемы проверяются Ajv по примерам
 * v7-сцены: дуга, path L/C/A, groupId, запрет v6-формы path и groupId у токенов.
 */

const schemas = openApiDocument.components.schemas as Record<string, any>;
const GROUP_ID = 'grp_0000000001';

interface Variant {
  $ref?: string;
  required?: string[];
  properties?: Record<string, any>;
}

function resolve(variant: Variant): Variant {
  if (!variant.$ref) return variant;
  return schemas[variant.$ref.split('/').pop() as string] as Variant;
}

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

function byKind(kind: string): Variant {
  const variants = schemas.ScenePrimitive.oneOf as Variant[];
  const found = variants
    .map(resolve)
    .find(
      (variant) =>
        (
          variant.properties?.kind as { enum?: string[] } | undefined
        )?.enum?.includes(kind) === true,
    );
  expect(found, `вариант ${kind}`).toBeDefined();
  return found as Variant;
}

function arcPrimitive(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000001',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 8,
    cy: 8,
    rx: 3,
    ry: 3,
    start: 0,
    end: 180,
    closed: false,
    width: 0.24,
    ...overrides,
  };
}

function pathPrimitive(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sp_0000000002',
    kind: 'path',
    role: 'floor',
    opacity: 1,
    fillRule: 'evenodd',
    contours: [
      {
        closed: true,
        start: { x: 4, y: 4 },
        segments: [
          { type: 'L', x: 10, y: 4 },
          {
            type: 'A',
            rx: 3,
            ry: 3,
            rotation: 15,
            largeArc: false,
            sweep: true,
            x: 10,
            y: 10,
          },
          {
            type: 'C',
            c1x: 8,
            c1y: 12,
            c2x: 6,
            c2y: 12,
            x: 4,
            y: 10,
          },
        ],
      },
    ],
    ...overrides,
  };
}

function scene(overrides: Record<string, unknown> = {}) {
  return {
    v: 7,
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

const legacyPath = {
  id: 'sp_0000000005',
  kind: 'path',
  role: 'wall',
  opacity: 1,
  points: [
    { x: 1, y: 1 },
    { x: 3, y: 2 },
    { x: 5, y: 1 },
  ],
  closed: false,
};
describe('OpenAPI 1.12.0: сцена v7', () => {
  it('версия API 1.12.0 и SceneView.v = 7', () => {
    expect(API_VERSION).toBe('1.12.0');
    expect(openApiDocument.info.version).toBe('1.12.0');
    expect(schemas.SceneView.properties.v).toMatchObject({
      type: 'integer',
      enum: [7],
    });
  });

  it('ScenePrimitive: arc и v7 path, groupId у всех примитивов', () => {
    const variants = schemas.ScenePrimitive.oneOf as Variant[];
    expect(variants).toEqual(
      expect.arrayContaining([
        { $ref: '#/components/schemas/SceneArc' },
        { $ref: '#/components/schemas/ScenePath' },
      ]),
    );
    const kinds = variants.flatMap(
      (variant) =>
        (resolve(variant).properties?.kind?.enum as string[] | undefined) ?? [],
    );
    expect(kinds.sort()).toEqual(
      ['arc', 'ellipse', 'label', 'path', 'polygon', 'polyline', 'rect'].sort(),
    );

    const arc = byKind('arc');
    expect(arc.required).toEqual(
      expect.arrayContaining([
        'cx',
        'cy',
        'rx',
        'ry',
        'start',
        'end',
        'closed',
      ]),
    );
    expect(arc.properties).toMatchObject({
      rx: { type: 'number', exclusiveMinimum: 0 },
      start: { type: 'number', minimum: 0, exclusiveMaximum: 360 },
    });

    const path = byKind('path');
    expect(path.required).toEqual(
      expect.arrayContaining(['fillRule', 'contours']),
    );
    expect(path.required).not.toContain('points');
    expect(path.required).not.toContain('closed');
    expect(path.properties).toMatchObject({
      fillRule: { type: 'string', enum: ['evenodd'] },
      contours: { type: 'array', minItems: 1, maxItems: 32 },
      width: { type: 'number', minimum: 0.1, maximum: 2 },
    });

    for (const kind of [
      'rect',
      'ellipse',
      'polygon',
      'polyline',
      'arc',
      'path',
      'label',
    ]) {
      expect(byKind(kind).properties?.groupId, `groupId у ${kind}`).toEqual({
        $ref: '#/components/schemas/SceneGroupId',
      });
    }
    expect(schemas.SceneGroupId.pattern).toBe('^grp_[0-9A-HJKMNP-TV-Z]{10}$');
    for (const word of ['arc', 'path', 'groupId']) {
      expect(String(schemas.ScenePrimitive.description)).toContain(word);
    }
  });

  it('схемы кривых: SceneArc, ScenePathContour, ScenePathSegment (L/C/A)', () => {
    expect(schemas.SceneArc.additionalProperties).toBe(false);
    expect(schemas.SceneArc.properties).not.toHaveProperty('points');

    const segments = schemas.ScenePathSegment.oneOf as Array<{
      $ref: string;
    }>;
    expect(segments.map((entry) => entry.$ref)).toEqual([
      '#/components/schemas/ScenePathLineSegment',
      '#/components/schemas/ScenePathCubicSegment',
      '#/components/schemas/ScenePathArcSegment',
    ]);
    expect(schemas.ScenePathSegment.discriminator).toEqual({
      propertyName: 'type',
    });
    for (const [name, type] of [
      ['ScenePathLineSegment', 'L'],
      ['ScenePathCubicSegment', 'C'],
      ['ScenePathArcSegment', 'A'],
    ] as const) {
      expect(schemas[name].properties.type.enum).toEqual([type]);
      expect(schemas[name].additionalProperties).toBe(false);
    }
    expect(schemas.ScenePathArcSegment.properties).toMatchObject({
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      largeArc: { type: 'boolean' },
      sweep: { type: 'boolean' },
    });
    expect(schemas.ScenePathContour.required).toEqual([
      'closed',
      'start',
      'segments',
    ]);
    expect(schemas.ScenePathContour.properties.segments).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: 256,
      items: { $ref: '#/components/schemas/ScenePathSegment' },
    });
    expect(byKind('path').properties?.contours).toEqual({
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: { $ref: '#/components/schemas/ScenePathContour' },
    });
    // Порталы остаются частью v7-сцены без изменений (ScenePortal, до 20).
    expect(schemas.SceneView.properties.portals).toMatchObject({
      type: 'array',
      maxItems: 20,
      items: { $ref: '#/components/schemas/ScenePortal' },
    });
  });

  it('валидная сцена v7 с arc/path/groupId проходит SceneView, невалидная — нет', () => {
    const validate = getValidator('SceneView');
    const valid = scene({
      primitives: [
        arcPrimitive({ groupId: GROUP_ID, label: 'Башня' }),
        pathPrimitive({ groupId: GROUP_ID, width: 0.4, label: 'Зал' }),
        {
          id: 'sp_0000000003',
          kind: 'path',
          role: 'wall',
          opacity: 1,
          fillRule: 'evenodd',
          contours: [
            {
              closed: false,
              start: { x: 1, y: 1 },
              segments: [{ type: 'L', x: 5, y: 1 }],
            },
          ],
        },
        {
          id: 'sp_0000000004',
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0,
          y: 0,
          w: 4,
          h: 4,
          groupId: GROUP_ID,
        },
      ],
    });
    expect(validate(valid), JSON.stringify(validate.errors)).toBe(true);

    // v6-сцена и v6-форма path (points/closed) запрещены.
    expect(validate(scene({ v: 6 }))).toBe(false);
    expect(validate(scene({ primitives: [legacyPath] }))).toBe(false);

    // v7 path: fillRule обязателен и только evenodd; пустые contours/segments.
    const { fillRule: _fillRule, ...withoutFillRule } = pathPrimitive();
    for (const bad of [
      withoutFillRule,
      pathPrimitive({ fillRule: 'nonzero' }),
      pathPrimitive({ contours: [] }),
      pathPrimitive({
        contours: [{ closed: true, start: { x: 1, y: 1 }, segments: [] }],
      }),
      pathPrimitive({ holes: [] }),
      pathPrimitive({ closed: true }),
    ]) {
      expect(validate(scene({ primitives: [bad] }))).toBe(false);
    }

    // arc: нулевой радиус, start = 360, нет closed, чужое points.
    const { closed: _closed, ...arcWithoutClosed } = arcPrimitive();
    for (const bad of [
      arcPrimitive({ rx: 0 }),
      arcPrimitive({ start: 360 }),
      arcWithoutClosed,
      arcPrimitive({ points: [{ x: 1, y: 1 }] }),
    ]) {
      expect(validate(scene({ primitives: [bad] }))).toBe(false);
    }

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
  });

  it('ScenePatchRequest принимает arc/path/groupId и только v:7', () => {
    const validate = getValidator('ScenePatchRequest');
    expect(
      validate({
        v: 7,
        primitives: [
          arcPrimitive({ groupId: GROUP_ID }),
          pathPrimitive({ width: 0.4, groupId: GROUP_ID }),
        ],
      }),
    ).toBe(true);
    expect(validate({ v: 6 })).toBe(false);
    expect(
      validate({ primitives: [pathPrimitive({ groupId: GROUP_ID })] }),
    ).toBe(true);
    expect(validate({ primitives: [legacyPath] })).toBe(false);
  });

  it('transfer-описания: export 5.5/v7, import 5.0–5.5 с апгрейдом до v7', () => {
    const exportDescription = String(
      (openApiDocument.paths['/api/export'] as any).get.description,
    );
    const importDescription = String(
      (openApiDocument.paths['/api/import'] as any).post.description,
    );
    expect(exportDescription).toContain('5.5');
    expect(exportDescription).toContain('v7');
    expect(exportDescription).toContain('arc');
    expect(exportDescription).toContain('path');
    expect(exportDescription).toContain('fillRule');
    expect(exportDescription).toContain('groupId');
    for (const token of [
      '5.5',
      '5.4',
      '5.3',
      'arc',
      'path',
      'fillRule',
      'v7',
    ]) {
      expect(importDescription, token).toContain(token);
    }
  });
});
