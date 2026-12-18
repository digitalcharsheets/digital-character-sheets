import {
  toRenderModelFromRecord,
  type SceneBackground,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneTexture,
  type SceneToken,
} from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: DIORAMA RENDER SCENES ──────────────────────────────────────
 * Общие фабрики для рендер-тестов диорамы: токен с ручными виталиями (чтобы
 * у призрака тоже было HP-кольцо) и модель сцены с фактурой/фоном. Без fs и
 * React, чтобы `diorama-texture` и occlusion-тесты не держали две копии.
 */
export function dioramaToken(
  overrides: Partial<SceneToken> & Pick<SceneToken, 'id' | 'x' | 'y'>,
): SceneToken {
  return {
    kind: 'pc',
    label: overrides.id,
    size: 1,
    visible: true,
    showHp: true,
    // Ручные виталии дают HP-кольцо и призраку: без них ghost остаётся без HP.
    manualVitals: { current: 6, max: 10 },
    ...overrides,
  };
}

export function dioramaModel(
  tokens: SceneToken[],
  primitives: ScenePrimitive[] = [],
  options: { texture?: SceneTexture; background?: SceneBackground } = {},
): SceneRenderModel {
  return toRenderModelFromRecord(
    makeTestScene({
      tokens,
      primitives,
      texture: options.texture ?? 'off',
      ...(options.background === undefined
        ? {}
        : { background: options.background }),
    }),
  );
}
