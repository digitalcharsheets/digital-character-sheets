import Ajv2020 from 'ajv/dist/2020';
import { expect } from 'vitest';

import { openApiDocument } from '@/lib/openapi';

/**
 * Общие хелперы OpenAPI-тестов сцены v10: Ajv-валидатор схем документа,
 * поиск варианта `ScenePrimitive` по `kind` и базовые фикстуры (сцена с
 * `texture`, `arc`, `path`, `label`/`rect`, устаревшие формы). Вынесены в
 * support, чтобы `openapi-scene-v10.test.ts` и `openapi-scene-v10-matrix.test.ts`
 * не дублировали 90 строк boilerplate (храповик `dedupe:check`).
 */

export const schemas = openApiDocument.components.schemas as Record<
  string,
  any
>;
export const GROUP_ID = 'grp_0000000001';
export const MATRIX_REF = { $ref: '#/components/schemas/SceneMatrix' };
export const TEXTURE_REF = { $ref: '#/components/schemas/SceneTexture' };
export const TEXTURE_VALUES = ['off', 'soft', 'strong'];
export const ROTATION = [0, 1, -1, 0, 12.5, -1.5];

export interface Variant {
  $ref?: string;
  required?: string[];
  properties?: Record<string, any>;
}

export function resolve(variant: Variant): Variant {
  if (!variant.$ref) return variant;
  return schemas[variant.$ref.split('/').pop() as string] as Variant;
}

export function getValidator(name: string) {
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

export function byKind(kind: string): Variant {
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

export function arcPrimitive(overrides: Record<string, unknown> = {}) {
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

export function pathPrimitive(overrides: Record<string, unknown> = {}) {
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
          { type: 'C', c1x: 8, c1y: 12, c2x: 6, c2y: 12, x: 4, y: 10 },
        ],
      },
    ],
    ...overrides,
  };
}

export function scene(overrides: Record<string, unknown> = {}) {
  return {
    v: 10,
    id: 'sc_0000000001',
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    tokens: [],
    visibleToPlayers: true,
    rev: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

/** Сводка мастера (SceneSummaryView) и игрока (PlayerSceneSummaryView). */
export function sceneSummary(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sc_0000000001',
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    rev: 1,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    primitiveCount: 0,
    tokenCount: 0,
    visibleTokenCount: 0,
    active: true,
    visibleToPlayers: true,
    ...overrides,
  };
}

/** Публичный display-вид сцены (DisplaySceneView). */
export function displayScene(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sc_0000000001',
    name: 'Кривые',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    tokens: [],
    rev: 1,
    ...overrides,
  };
}

export const legacyPath = {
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

export const legacyRect = {
  id: 'sp_0000000009',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 1,
  y: 1,
  w: 3,
  h: 2,
};
