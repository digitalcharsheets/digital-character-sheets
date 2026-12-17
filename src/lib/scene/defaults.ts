import type { SceneBackground, SceneGrid } from './model';

/** Дефолты новой сцены: общие для сервиса, миграции и UI. */
export const DEFAULT_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'm',
  size: 1,
};

export const DEFAULT_BACKGROUND: SceneBackground = 'stone-dark';

/** Размер сцены в клетках: `unit`/`size` наследуются от локации или дефолта. */
export type SceneGridPreset = Pick<SceneGrid, 'cols' | 'rows'>;

/**
 * Пресеты размера сцены для UI: широкая 24×16 (дефолт), квадратная 24×24 и
 * компактная 16×12. Пределы сцены (4…24) проверяет `normalizeGrid`.
 */
export const SCENE_GRID_PRESETS: readonly SceneGridPreset[] = [
  { cols: 24, rows: 16 },
  { cols: 24, rows: 24 },
  { cols: 16, rows: 12 },
];
