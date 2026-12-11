import type { SceneGrid, SceneRecord } from '@/lib/parties/scene-types';

/**
 * Общая сцена для unit-тестов редактора и булевых операций: без fs и без
 * фронтенда, чтобы фабрику не копировали два набора тестов.
 */
export const TEST_SCENE_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

export function makeTestScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return {
    v: 2,
    id: 'sc_AAAAAAAAAA',
    name: 'Тест',
    grid: TEST_SCENE_GRID,
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    rev: 1,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}
