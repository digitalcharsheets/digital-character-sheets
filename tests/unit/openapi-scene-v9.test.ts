import { describe, expect, it } from 'vitest';

import { API_VERSION } from '@/lib/api-version';
import { openApiDocument } from '@/lib/openapi';

import {
  arcPrimitive,
  byKind,
  getValidator,
  GROUP_ID,
  legacyPath,
  legacyRect,
  MATRIX_REF,
  pathPrimitive,
  resolve,
  ROTATION,
  scene,
  schemas,
  type Variant,
} from '@tests/support/openapi-scene-helpers';

/**
 * OpenAPI 1.13.0: сцена schema v8 (v7-геометрия плюс аффинная `matrix` на
 * фигурах и метках), portable 5.6 в transfer-описаниях. Здесь — форма схем
 * (`SceneMatrix`, `matrix` во всех вариантах `ScenePrimitive`), версии и
 * PATCH; Ajv-сцена с матрицами и запреты — в `openapi-scene-v8-matrix.test.ts`.
 */

describe('OpenAPI 1.13.0: сцена v8 и matrix', () => {
  it('версия API 1.13.0, SceneView.v = 8 и PATCH v = 8', () => {
    expect(API_VERSION).toBe('1.13.0');
    expect(openApiDocument.info.version).toBe('1.13.0');
    expect(schemas.SceneView.properties.v).toMatchObject({
      type: 'integer',
      enum: [8],
    });
    expect(schemas.ScenePatchRequest.properties.v).toMatchObject({
      type: 'integer',
      enum: [8],
    });
    const validate = getValidator('SceneView');
    expect(validate(scene())).toBe(true);
    expect(validate(scene({ v: 7 }))).toBe(false);
    expect(validate(scene({ v: 6 }))).toBe(false);
  });

  it('SceneMatrix: массив ровно из 6 чисел с описанием правил v8', () => {
    expect(schemas.SceneMatrix).toMatchObject({
      type: 'array',
      minItems: 6,
      maxItems: 6,
      items: { type: 'number' },
    });
    const description = String(schemas.SceneMatrix.description);
    for (const token of [
      'matrix',
      'affine',
      'identity',
      '1e-6',
      '|det|',
      '0.01',
      '100',
      '10000',
      'reflection',
    ]) {
      expect(description, token).toContain(token);
    }
    expect(String(schemas.ScenePrimitive.description)).toContain('matrix');
    expect(String(schemas.ScenePrimitive.description)).toContain('SceneMatrix');
  });

  it('matrix есть во всех вариантах ScenePrimitive (фигуры и label), обязательным не является', () => {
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
    for (const kind of [
      'rect',
      'ellipse',
      'polygon',
      'polyline',
      'arc',
      'path',
      'label',
    ]) {
      const variant = byKind(kind);
      expect(variant.properties?.matrix, `matrix у ${kind}`).toEqual(
        MATRIX_REF,
      );
      expect(variant.required, `matrix необязательна у ${kind}`).not.toContain(
        'matrix',
      );
      expect(variant.properties?.groupId, `groupId у ${kind}`).toEqual({
        $ref: '#/components/schemas/SceneGroupId',
      });
    }
  });

  it('схемы кривых: SceneArc/ScenePath с matrix и контуры L/C/A без изменений', () => {
    expect(schemas.SceneArc.additionalProperties).toBe(false);
    expect(schemas.SceneArc.properties).not.toHaveProperty('points');
    expect(schemas.SceneArc.properties.matrix).toEqual(MATRIX_REF);
    expect(schemas.ScenePath.properties.matrix).toEqual(MATRIX_REF);

    const segments = schemas.ScenePathSegment.oneOf as Array<{ $ref: string }>;
    expect(segments.map((entry) => entry.$ref)).toEqual([
      '#/components/schemas/ScenePathLineSegment',
      '#/components/schemas/ScenePathCubicSegment',
      '#/components/schemas/ScenePathArcSegment',
    ]);
    expect(schemas.ScenePathSegment.discriminator).toEqual({
      propertyName: 'type',
    });
    expect(schemas.ScenePathContour.required).toEqual([
      'closed',
      'start',
      'segments',
    ]);
    expect(byKind('path').properties?.contours).toEqual({
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: { $ref: '#/components/schemas/ScenePathContour' },
    });
    expect(schemas.SceneView.properties.portals).toMatchObject({
      type: 'array',
      maxItems: 20,
      items: { $ref: '#/components/schemas/ScenePortal' },
    });
  });

  it('ScenePatchRequest: v:8 и matrix в primitives; v:7/v:6 и matrix вне примитивов — 400', () => {
    const validate = getValidator('ScenePatchRequest');
    expect(
      validate({
        v: 8,
        primitives: [
          arcPrimitive({ groupId: GROUP_ID, matrix: ROTATION }),
          pathPrimitive({ width: 0.4, groupId: GROUP_ID, matrix: ROTATION }),
          { ...legacyRect, matrix: [1, 0, 0, 1, 2, 2] },
        ],
      }),
    ).toBe(true);
    expect(validate({ primitives: [arcPrimitive({ matrix: ROTATION })] })).toBe(
      true,
    );
    expect(validate({ v: 7 })).toBe(false);
    expect(validate({ v: 6 })).toBe(false);
    expect(validate({ primitives: [legacyPath] })).toBe(false);
    // matrix на верхнем уровне PATCH и у токена не принимается.
    expect(validate({ matrix: ROTATION })).toBe(false);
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
            matrix: ROTATION,
          },
        ],
      }),
    ).toBe(false);
  });

  it('transfer-описания: export 5.6/v8 с matrix, import 5.0–5.6 с апгрейдом до v8', () => {
    const exportDescription = String(
      (openApiDocument.paths['/api/export'] as any).get.description,
    );
    const importDescription = String(
      (openApiDocument.paths['/api/import'] as any).post.description,
    );
    expect(exportDescription).toContain('5.6');
    expect(exportDescription).toContain('v8');
    expect(exportDescription).toContain('matrix');
    expect(exportDescription).toContain('arc');
    expect(exportDescription).toContain('path');
    expect(exportDescription).toContain('fillRule');
    expect(exportDescription).toContain('groupId');
    for (const token of [
      '5.6',
      '5.5',
      '5.4',
      '5.3',
      '5.0',
      'arc',
      'path',
      'fillRule',
      'v8',
      'matrix',
      'groupId',
    ]) {
      expect(importDescription, token).toContain(token);
    }
  });
});
