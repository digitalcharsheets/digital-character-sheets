import { expect } from 'vitest';

import {
  parseSceneValue,
  SceneDuplicateError,
  type SceneDuplicatePlan,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { CLIP_IDS, clipboardScene } from './scene-clipboard-fixtures';
import { makeTestScene } from './scene-fixtures';

/**
 * Общие фикстуры дубликата сцены (G5.3): исходная сцена с порталами,
 * инициативой, плоской группой и дугой; сборка записи из плана и проверка
 * ошибок/валидности.
 */

export const MEMBERS = new Set([CLIP_IDS.pcMember]);
export const FIXED = '2026-12-19T00:00:00.000Z';

export const ARC_SOURCE: ScenePrimitive = {
  id: 'sp_0000000007',
  kind: 'arc',
  role: 'wall',
  opacity: 1,
  cx: 14,
  cy: 8,
  rx: 2,
  ry: 1,
  start: 0,
  end: 180,
  closed: false,
  width: 0.4,
};

export function sourceScene(): SceneRecord {
  return clipboardScene({
    locationId: 'loc_0000000000',
    visibleToPlayers: true,
    primitives: [...clipboardScene().primitives, ARC_SOURCE],
    portals: [
      {
        id: 'po_0000000000',
        targetSceneId: 'sc_0000000000',
        x: 2,
        y: 2,
        label: 'Выход',
      },
    ],
    initiative: {
      enabled: true,
      round: 3,
      turnTokenId: CLIP_IDS.pc,
      entries: [
        { tokenId: CLIP_IDS.pc, value: 18 },
        { tokenId: CLIP_IDS.enemy, value: 7 },
      ],
    },
  });
}

export function asRecord(
  plan: SceneDuplicatePlan,
  id = 'sc_0000000000',
): SceneRecord {
  return makeTestScene({
    id,
    name: plan.name,
    grid: plan.grid,
    background: plan.background,
    texture: plan.texture,
    primitives: plan.primitives,
    tokens: plan.tokens,
    visibleToPlayers: plan.visibleToPlayers,
    ...(plan.initiative === undefined ? {} : { initiative: plan.initiative }),
    rev: 1,
    createdAt: FIXED,
    updatedAt: FIXED,
  });
}

export function expectValid(
  scene: SceneRecord,
  members: ReadonlySet<string> = MEMBERS,
) {
  expect(() =>
    parseSceneValue(scene, members as Set<string>, true),
  ).not.toThrow();
}

export function expectDuplicateError(
  action: () => unknown,
  code: SceneDuplicateError['code'],
) {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SceneDuplicateError);
    expect((error as SceneDuplicateError).code).toBe(code);
    return;
  }
  throw new Error(`ожидалась SceneDuplicateError(${code})`);
}
