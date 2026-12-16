import type { SceneBackground, SceneGrid } from './model';

/** Дефолты новой сцены: общие для сервиса, миграции и UI. */
export const DEFAULT_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'm',
  size: 1,
};

export const DEFAULT_BACKGROUND: SceneBackground = 'stone-dark';
