import { describe, expect, it } from 'vitest';

import {
  gamePlugins,
  getGameModuleAsync,
  getGamePlugin,
  getGamePluginAsync,
  getLoadedGameModule,
  getPluginManifest,
  listPluginManifests,
  loadGameModule,
  loadGamePluginEngine,
} from '@/games/registry';
import type { SystemId } from '@/games/types';

/**
 * ─── LANDMARK: LAZY PLUGIN ENGINE ─────────────────────────────────────────
 * Реестр разделён на два слоя: синхронные метаданные (манифесты) и ленивый
 * движок (модуль + derive) через `generatedPluginLoaders`. Тесты фиксируют
 * контракт переходного периода: метаданные доступны без загрузки движка,
 * движок грузится по требованию, кешируется и совпадает с синхронным реестром.
 */

describe('registry: манифесты и ленивый движок', () => {
  const manifests = listPluginManifests();

  it('метаданные совпадают с синхронным реестром переходного периода', () => {
    expect(manifests.length).toBeGreaterThan(0);
    expect(manifests.map((manifest) => manifest.id)).toEqual(
      gamePlugins.map((plugin) => plugin.manifest.id),
    );
    for (const manifest of manifests) {
      expect(getPluginManifest(manifest.id)).toBe(manifest);
    }
  });

  it('каждый движок грузится лениво, кешируется и совпадает с манифестом', async () => {
    for (const manifest of manifests) {
      const id = manifest.id as SystemId;
      const engine = await loadGamePluginEngine(id);
      expect(engine.module.id).toBe(manifest.id);
      expect(engine.module.schemaVersion).toBe(manifest.schemaVersion);
      expect(Boolean(engine.derive)).toBe(Boolean(manifest.derive));
      expect(getLoadedGameModule(id)).toBe(engine.module);

      // Повторный вызов не пересоздаёт движок и не грузит чанк заново.
      expect(await loadGamePluginEngine(id)).toBe(engine);
      expect(await loadGameModule(id)).toBe(engine.module);
      expect(await getGameModuleAsync(id)).toBe(engine.module);
    }
  });

  it('getGamePluginAsync отдаёт манифест синхронного реестра и загруженный движок', async () => {
    for (const manifest of manifests) {
      const id = manifest.id as SystemId;
      const plugin = await getGamePluginAsync(id);
      expect(plugin?.manifest).toBe(getGamePlugin(id)?.manifest);
      expect(plugin?.module).toBe(await loadGameModule(id));
    }
  });

  it('неизвестный id: async-путь отдаёт undefined, загрузка движка бросает', async () => {
    const unknown = 'unknown-plugin' as SystemId;
    await expect(loadGamePluginEngine(unknown)).rejects.toThrow(
      /Неизвестный модуль игры/,
    );
    await expect(getGameModuleAsync(unknown)).resolves.toBeUndefined();
    await expect(getGamePluginAsync(unknown)).resolves.toBeUndefined();
  });
});
