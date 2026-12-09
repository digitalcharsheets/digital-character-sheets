import type { PluginManifest } from './plugin-api';
import { generatedPluginManifests } from './registry.manifests.generated';

/**
 * ─── LANDMARK: PLUGIN MANIFESTS ───────────────────────────────────────────
 * Синхронные метаданные плагинов без движков и ленивых загрузчиков. Этот файл
 * — безопасный вход для первого кадра: в нём нет ни статических модулей
 * редакций, ни `import()`, которые Next иначе прелоадит в entry графа.
 */
export const listPluginManifests = (): readonly PluginManifest[] =>
  generatedPluginManifests;

export const getPluginManifest = (id: string): PluginManifest | undefined =>
  generatedPluginManifests.find((manifest) => manifest.id === id);
