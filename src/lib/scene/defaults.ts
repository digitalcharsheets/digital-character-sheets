import type { SceneBackground, SceneGrid, SceneTexture } from './model';

/** Дефолты новой сцены: общие для сервиса, миграции и UI. */
export const DEFAULT_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'm',
  size: 1,
};

export const DEFAULT_BACKGROUND: SceneBackground = 'stone-dark';

/**
 * Фактура новой сцены: автор включает её вручную, поэтому по умолчанию
 * старый вид без паттернов.
 */
export const DEFAULT_TEXTURE: SceneTexture = 'off';

/**
 * Фактура, которую получают сцены при миграции v8→v9 и старые portable:
 * прежние данные фактуры не знали, и подставлять `soft`/`strong` значило бы
 * менять их вид без согласия автора.
 */
export const MIGRATED_TEXTURE: SceneTexture = 'off';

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
