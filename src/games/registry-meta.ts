import type {
  GeneratedPluginEngine,
  GeneratedPluginRegistration,
} from './plugin-api';
import { getPluginManifest } from './plugin-manifests';
import { generatedPluginLoaders } from './registry.engines.generated';
import type { GameModule } from './types';

/**
 * ─── LANDMARK: PLUGIN METADATA & LAZY ENGINE ───────────────────────────────
 * Дешёвый слой реестра: манифесты (id, порядок, названия, тема) доступны
 * синхронно и без движка, а модуль/схема/derive грузятся по требованию через
 * `generatedPluginLoaders`.
 *
 * Этот файл можно импортировать из layout и клиентских компонентов: он не
 * тянет статические модули редакций. Переходный синхронный реестр живёт в
 * `registry.sync.generated.ts` и нужен только старому коду/тестам.
 */

/** Модуль с «размытым» типом листа: реестру важен контракт, а не форма. */
export type AnyGameModule = GameModule<any>;

export { getPluginManifest, listPluginManifests } from './plugin-manifests';

const engineCache = new Map<string, GeneratedPluginEngine>();
const engineLoading = new Map<string, Promise<GeneratedPluginEngine>>();

/** Уже загруженный движок плагина (для синхронного рендера после загрузки). */
export function getLoadedGamePluginEngine(
  id: string,
): GeneratedPluginEngine | undefined {
  return engineCache.get(id);
}

/** Загрузить движок плагина (модуль + derive); повторный вызов — из кеша. */
export function loadGamePluginEngine(
  id: string,
): Promise<GeneratedPluginEngine> {
  const loader = generatedPluginLoaders[id];
  if (!loader) {
    return Promise.reject(new Error(`Неизвестный модуль игры: ${id}`));
  }
  const cached = engineCache.get(id);
  if (cached) return Promise.resolve(cached);
  const pending = engineLoading.get(id);
  if (pending) return pending;

  const promise = loader()
    .then((engine) => {
      engineCache.set(id, engine);
      engineLoading.delete(id);
      return engine;
    })
    .catch((error) => {
      engineLoading.delete(id);
      throw error;
    });
  engineLoading.set(id, promise);
  return promise;
}

/** Загруженный модуль (если уже загружен) — без ожидания. */
export const getLoadedGameModule = (id: string): AnyGameModule | undefined =>
  getLoadedGamePluginEngine(id)?.module;

/** Асинхронно загрузить модуль игры; неизвестный id — ошибка. */
export async function loadGameModule(id: string): Promise<AnyGameModule> {
  const engine = await loadGamePluginEngine(id);
  return engine.module;
}

/**
 * Асинхронный реестр для страниц/API: `undefined`, если плагина с таким id
 * нет. Ошибка загрузки чанка пробрасывается — вызывающий решает, показать ли
 * `unavailable-state`.
 */
export async function getGameModuleAsync(
  id: string,
): Promise<AnyGameModule | undefined> {
  if (!generatedPluginLoaders[id]) return undefined;
  return loadGameModule(id);
}

/** Регистрация с загруженным движком (манифест + модуль + derive). */
export async function getGamePluginAsync(
  id: string,
): Promise<GeneratedPluginRegistration | undefined> {
  const manifest = getPluginManifest(id);
  if (!manifest) return undefined;
  const engine = await loadGamePluginEngine(id);
  return { manifest, module: engine.module, derive: engine.derive };
}
