import { logFailure } from '@/lib/log';

import { generatedFontLoaders, generatedUiLoaders } from './registry.generated';
import type { GameUiSlots, PluginFont, SystemId } from './types';

/**
 * ─── LANDMARK: PLUGIN UI LOADERS ──────────────────────────────────────────
 * Ленивые UI-слоты и шрифт темы плагина. Живут отдельно от движков: шапка и
 * layout импортируют этот модуль, и Next не должен прелоадить чанки движков
 * вместе с UI-слотами.
 */

/**
 * Ленивые UI-слоты плагина (этап 3). Компоненты и функции слотов грузятся
 * отдельным чанком: реестр не тянет React-контекст и UI-кит в общий бандл,
 * а при ошибке загрузки хост рисует нейтральные fallback-варианты.
 */
const uiSlotsCache = new Map<string, GameUiSlots<any>>();
const uiSlotsLoading = new Map<string, Promise<GameUiSlots<any>>>();

/** Уже загруженные слоты (для синхронного первого рендера). */
export function getLoadedGameUiSlots(
  id: SystemId,
): GameUiSlots<any> | undefined {
  return uiSlotsCache.get(id);
}

export function loadGameUiSlots(
  id: SystemId,
): Promise<GameUiSlots<any>> | undefined {
  const cached = uiSlotsCache.get(id);
  if (cached) return Promise.resolve(cached);
  const loader = generatedUiLoaders[id];
  if (!loader) return undefined;
  const pending = uiSlotsLoading.get(id);
  if (pending) return pending;

  const promise = loader()
    .then((slots) => {
      uiSlotsCache.set(id, slots);
      uiSlotsLoading.delete(id);
      return slots;
    })
    .catch((error) => {
      logFailure('client.plugins.ui_slots.failed', error, { systemId: id });
      uiSlotsLoading.delete(id);
      return {};
    });
  uiSlotsLoading.set(id, promise);
  return promise;
}

const fontCache = new Map<string, PluginFont>();
const fontLoading = new Map<string, Promise<PluginFont>>();

/** Уже загруженный шрифт темы (для синхронного рендера обёртки). */
export function getLoadedPluginFont(id: SystemId): PluginFont | undefined {
  return fontCache.get(id);
}

/**
 * Ленивая загрузка шрифта темы (`plugin.json#ui.theme.font`). Модуль шрифта
 * может тянуть `next/font/local` и ассеты, поэтому он не попадает в общий
 * бандл; ошибка загрузки не ломает страницу — обёртка остаётся без шрифта.
 */
export function loadPluginFont(id: SystemId): Promise<PluginFont> | undefined {
  const cached = fontCache.get(id);
  if (cached) return Promise.resolve(cached);
  const loader = generatedFontLoaders[id];
  if (!loader) return undefined;
  const pending = fontLoading.get(id);
  if (pending) return pending;

  const promise = loader()
    .then((font) => {
      fontCache.set(id, font);
      fontLoading.delete(id);
      return font;
    })
    .catch((error) => {
      logFailure('client.plugins.theme_font.failed', error, { systemId: id });
      fontLoading.delete(id);
      return {};
    });
  fontLoading.set(id, promise);
  return promise;
}
