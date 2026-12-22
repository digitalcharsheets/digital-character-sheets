import {
  toRenderModelFromRecord,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * Общие фикстуры тестов авто-кадра (`fit-view.test.ts` и
 * `skew-content-bounds.test.ts`): одна и та же сцена 24×24 и токен, чтобы
 * тесты плоского кадра и кадра скоса не расходились в ожиданиях.
 */

export const FIT_CELL = 40;

export function fitModel(
  overrides: {
    cols?: number;
    rows?: number;
    primitives?: ScenePrimitive[];
    tokens?: SceneToken[];
  } = {},
): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({
      grid: {
        cols: overrides.cols ?? 24,
        rows: overrides.rows ?? 24,
        unit: 'ft',
        size: 5,
      },
      primitives: overrides.primitives ?? [],
      tokens: overrides.tokens ?? [],
    }),
  );
}

export function fitToken(overrides: Partial<SceneToken> = {}): SceneToken {
  return {
    id: 'tk_1',
    kind: 'pc',
    label: 'Mira Voss',
    x: 10,
    y: 10,
    size: 1,
    visible: true,
    showHp: true,
    ...overrides,
  };
}
