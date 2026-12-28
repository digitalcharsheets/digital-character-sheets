import { describe, expect, it } from 'vitest';

import { API_VERSION } from '@/lib/api-version';
import { openApiDocument } from '@/lib/openapi';

import {
  arcPrimitive,
  byKind,
  displayScene,
  getValidator,
  GROUP_ID,
  legacyPath,
  legacyRect,
  MATRIX_REF,
  pathPrimitive,
  resolve,
  ROTATION,
  scene,
  sceneSummary,
  schemas,
  TEXTURE_REF,
  TEXTURE_VALUES,
  type Variant,
} from '@tests/support/openapi-scene-helpers';

/**
 * OpenAPI: сцена schema v12 (v10-поля плюс `width` 0.1–2 у всех фигур),
 * portable 5.9 в transfer-описаниях. Здесь — форма схем
 * (`SceneToken.groupId`, `SceneTexture` в SceneView/сводках/display/create/
 * patch, `SceneMatrix`, `matrix` во всех вариантах `ScenePrimitive`), версии
 * и PATCH; Ajv-сцена с матрицами и запреты — в
 * `openapi-scene-v11-matrix.test.ts`, `width` у фигур — в
 * `openapi-scene-tokens-shapes.test.ts`.
 */

describe('OpenAPI: сцена v12, width и группы токенов', () => {
  it('версия API, SceneView.v = 12 и PATCH v = 12', () => {
    expect(API_VERSION).toBe('1.23.0');
    expect(openApiDocument.info.version).toBe('1.23.0');
    expect(schemas.SceneView.properties.v).toMatchObject({
      type: 'integer',
      enum: [12],
    });
    expect(schemas.ScenePatchRequest.properties.v).toMatchObject({
      type: 'integer',
      enum: [12],
    });
    const validate = getValidator('SceneView');
    expect(validate(scene())).toBe(true);
    expect(validate(scene({ v: 11 }))).toBe(false);
    expect(validate(scene({ v: 10 }))).toBe(false);
    expect(validate(scene({ v: 9 }))).toBe(false);
    expect(validate(scene({ v: 8 }))).toBe(false);
    expect(validate(scene({ v: 7 }))).toBe(false);
  });

  it('SceneTexture: enum off|soft|strong и описание; texture обязательна в SceneView', () => {
    expect(schemas.SceneTexture).toMatchObject({
      type: 'string',
      enum: TEXTURE_VALUES,
    });
    const description = String(schemas.SceneTexture.description);
    for (const token of ['off', 'soft', 'strong', 'background', 'allowlist']) {
      expect(description, token).toContain(token);
    }
    expect(schemas.SceneView.required).toContain('texture');
    expect(schemas.SceneView.properties.texture).toEqual(TEXTURE_REF);
    const validate = getValidator('SceneView');
    for (const texture of TEXTURE_VALUES) {
      expect(validate(scene({ texture })), texture).toBe(true);
    }
    const { texture: _missing, ...withoutTexture } = scene();
    expect(validate(withoutTexture)).toBe(false);
    expect(validate(scene({ texture: 'soft ' }))).toBe(false);
    expect(validate(scene({ texture: 'stronger' }))).toBe(false);
    expect(validate(scene({ texture: null }))).toBe(false);
  });

  it('texture в сводках мастера/игрока и display-виде; create/patch — необязательна', () => {
    for (const name of [
      'SceneSummaryView',
      'PlayerSceneSummaryView',
      'DisplaySceneView',
    ]) {
      const schema = schemas[name];
      const required = schema.required as string[];
      expect(required, `${name}: texture обязательна`).toContain('texture');
      expect(schema.properties.texture, `${name}: $ref`).toEqual(TEXTURE_REF);
      expect(schema.additionalProperties, `${name}: закрытая схема`).toBe(
        false,
      );
    }
    const validateSummary = getValidator('SceneSummaryView');
    expect(validateSummary(sceneSummary())).toBe(true);
    expect(validateSummary(sceneSummary({ texture: 'soft' }))).toBe(true);
    const { texture: _summaryTexture, ...summaryWithout } = sceneSummary();
    expect(validateSummary(summaryWithout)).toBe(false);
    expect(validateSummary(sceneSummary({ texture: 'x' }))).toBe(false);

    const validatePlayer = getValidator('PlayerSceneSummaryView');
    const playerSummary = {
      id: 'sc_0000000001',
      name: 'Кривые',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
      texture: 'strong',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      primitiveCount: 0,
    };
    expect(validatePlayer(playerSummary)).toBe(true);
    expect(
      validatePlayer({
        ...playerSummary,
        texture: 'stronger',
      }),
    ).toBe(false);
    expect(validatePlayer({ ...playerSummary, texture: undefined })).toBe(
      false,
    );

    const validateDisplay = getValidator('DisplaySceneView');
    expect(validateDisplay(displayScene())).toBe(true);
    expect(validateDisplay(displayScene({ texture: 'strong' }))).toBe(true);
    expect(validateDisplay(displayScene({ texture: 'x' }))).toBe(false);

    expect(schemas.SceneCreateRequest.properties.texture).toEqual(TEXTURE_REF);
    expect(schemas.SceneCreateRequest.required).not.toContain('texture');
    expect(schemas.ScenePatchRequest.properties.texture).toEqual(TEXTURE_REF);
    expect(schemas.ScenePatchRequest.required ?? []).not.toContain('texture');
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

  it('ScenePatchRequest: v:12, width, texture, matrix и groupId токена; v:11/v:10/v:9 — 400', () => {
    const validate = getValidator('ScenePatchRequest');
    expect(
      validate({
        v: 12,
        texture: 'soft',
        primitives: [
          arcPrimitive({ groupId: GROUP_ID, matrix: ROTATION }),
          pathPrimitive({ width: 0.4, groupId: GROUP_ID, matrix: ROTATION }),
          { ...legacyRect, width: 0.5, matrix: [1, 0, 0, 1, 2, 2] },
        ],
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
            groupId: 'grp_0000000002',
          },
        ],
      }),
    ).toBe(true);
    expect(validate({ texture: 'strong' })).toBe(true);
    expect(validate({ primitives: [arcPrimitive({ matrix: ROTATION })] })).toBe(
      true,
    );
    expect(validate({ v: 12 })).toBe(true);
    expect(validate({ v: 11 })).toBe(false);
    expect(validate({ v: 10 })).toBe(false);
    expect(validate({ v: 9 })).toBe(false);
    expect(validate({ v: 8 })).toBe(false);
    expect(validate({ texture: 'hard' })).toBe(false);
    expect(validate({ texture: '' })).toBe(false);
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
    // Битая форма groupId токена — тоже 400 на уровне схемы.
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
            groupId: 'grp_bad',
          },
        ],
      }),
    ).toBe(false);
  });

  it('описания путей: v12, PATCH v11→400, width, texture и группы токенов', () => {
    const getDescription = String(
      (openApiDocument.paths['/api/parties/{id}/scenes/{sceneId}'] as any).get
        .description,
    );
    expect(getDescription).toContain('schema v12');
    expect(getDescription).toContain('width');
    expect(getDescription).toContain('texture');
    expect(getDescription).toContain('group');
    const patchDescription = String(
      (openApiDocument.paths['/api/parties/{id}/scenes/{sceneId}'] as any).patch
        .description,
    );
    expect(patchDescription).toContain('schema v12');
    expect(patchDescription).toContain('v: 11');
    expect(patchDescription).toContain('width');
    expect(patchDescription).toContain('`texture`');
    expect(patchDescription).toContain('groupId');
    expect(patchDescription).toContain('tokens');
    expect(patchDescription).toContain('content-only PATCH');
    expect(patchDescription).toContain('without writing `party.json`');
    expect(patchDescription).toContain('scene.rev');
    const createDescription = String(
      (openApiDocument.paths['/api/parties/{id}/scenes'] as any).post
        .description,
    );
    expect(createDescription).toContain('texture: "off"');
    expect(createDescription).toContain('soft | strong');
    expect(String(schemas.SceneView.description)).toContain('schema v12');
    expect(String(schemas.SceneView.description)).toContain('width');
    expect(String(schemas.ScenePatchRequest.description)).toContain('groupId');
    expect(String(schemas.ScenePatchRequest.description)).toContain('width');
    expect(String(schemas.ScenePatchRequest.description)).toContain(
      'scenesRev',
    );
    expect(
      String(schemas.SceneActiveStateResponse.properties.scenesRev.description),
    ).toContain('Structural revision');
    expect(String(schemas.ScenePrimitive.description)).toContain('v11');
  });

  it('transfer-описания: export 5.11/v12 с width, wallMode и группами, import 5.0–5.11', () => {
    const exportDescription = String(
      (openApiDocument.paths['/api/export'] as any).get.description,
    );
    const importDescription = String(
      (openApiDocument.paths['/api/import'] as any).post.description,
    );
    expect(exportDescription).toContain('5.11');
    expect(exportDescription).toContain('v12');
    expect(exportDescription).toContain('wallMode');
    expect(exportDescription).toContain('width');
    expect(exportDescription).toContain('texture');
    expect(exportDescription).toContain('matrix');
    expect(exportDescription).toContain('arc');
    expect(exportDescription).toContain('path');
    expect(exportDescription).toContain('fillRule');
    expect(exportDescription).toContain('groupId');
    expect(exportDescription).toContain('tokens');
    for (const token of [
      '5.11',
      '5.10',
      '5.9',
      '5.8',
      '5.7',
      '5.6',
      '5.5',
      '5.4',
      '5.3',
      '5.0',
      'arc',
      'path',
      'fillRule',
      'v12',
      'v11',
      'width',
      'matrix',
      'groupId',
      'texture',
      'invalid_table',
    ]) {
      expect(importDescription, token).toContain(token);
    }
  });
});
