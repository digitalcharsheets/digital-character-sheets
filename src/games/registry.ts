import { getGameDefinition, listGameDefinitions } from './games';
import type {
  GeneratedPluginEngine,
  GeneratedPluginRegistration,
  PluginManifest,
} from './plugin-api';
import {
  generatedFontLoaders,
  generatedPluginLoaders,
  generatedPluginManifests,
  generatedPlugins,
  generatedUiLoaders,
} from './registry.generated';
import type {
  GameDefinition,
  GameId,
  GameModule,
  GameUiSlots,
  PluginFont,
  SystemId,
} from './types';

/**
 * ─── LANDMARK: GAME REGISTRY ───────────────────────────────────────────────
 * Реестр модулей игр/редакций. Ядро (создание, лист, дашборд, экспорт,
 * админка) работает через этот реестр и не содержит
 * `if (gameSystem === ...)`.
 *
 * Список плагинов больше не правится руками: он генерируется
 * `scripts/plugins/generate.mjs` из манифестов `src/games/<id>/plugin.json` в
 * `./registry.generated.ts`. Добавить игру = добавить папку с манифестом и
 * пересобрать; убрать — удалить папку (реестр просто потеряет запись).
 *
 * Реестр — фабрика (`createGameRegistry`), поэтому тесты могут собрать
 * временный список с фиктивным модулем и доказать, что добавление редакции
 * не требует правок ядра.
 */

/**
 * Модуль с «размытым» типом листа: реестру важен контракт, а не конкретная
 * форма персонажа. Конкретный тип восстанавливает вызывающий код.
 */
export type AnyGameModule = GameModule<any>;

export interface GameRegistry {
  /** Модули в порядке показа (order, затем id). */
  readonly modules: readonly AnyGameModule[];
  get(id: SystemId): AnyGameModule | undefined;
  require(id: SystemId): AnyGameModule;
  list(): readonly AnyGameModule[];
  listForGame(gameId: GameId): readonly AnyGameModule[];
  games(): readonly GameDefinition[];
  getGame(gameId: GameId): GameDefinition | undefined;
}

function sortModules(modules: readonly AnyGameModule[]): AnyGameModule[] {
  return [...modules].sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id),
  );
}

/**
 * Собрать реестр из переданных модулей.
 *
 * @throws если два модуля заявили один `id` — это ошибка разработчика,
 *         а не пользовательских данных, поэтому падаем сразу.
 */
export function createGameRegistry(
  modules: readonly AnyGameModule[],
): GameRegistry {
  const seen = new Set<string>();
  for (const gameModule of modules) {
    if (seen.has(gameModule.id)) {
      throw new Error(`Дублирующийся id модуля игры: ${gameModule.id}`);
    }
    seen.add(gameModule.id);
  }

  const sorted = sortModules(modules);
  const byId = new Map<SystemId, AnyGameModule>(
    sorted.map((gameModule) => [gameModule.id, gameModule]),
  );

  return {
    modules: sorted,
    get: (id) => byId.get(id),
    require: (id) => {
      const gameModule = byId.get(id);
      if (!gameModule) throw new Error(`Неизвестный модуль игры: ${id}`);
      return gameModule;
    },
    list: () => sorted,
    listForGame: (gameId) =>
      sorted.filter((gameModule) => gameModule.gameId === gameId),
    games: () => listGameDefinitions(),
    getGame: (gameId) => getGameDefinition(gameId),
  };
}

/**
 * Зарегистрированные плагины: манифест + модуль. Источник —
 * сгенерированный реестр (`npm run plugins:generate`), не ручной список.
 */
export const gamePlugins: readonly GeneratedPluginRegistration[] =
  generatedPlugins;

/** Боевой реестр, собранный из сгенерированного списка плагинов. */
export const gameRegistry = createGameRegistry(
  gamePlugins.map((plugin) => plugin.module),
);

export const getGameModule = (id: SystemId): AnyGameModule | undefined =>
  gameRegistry.get(id);

/** Плагин (манифест + модуль) по `systemId` — синхронный путь переходного периода. */
export const getGamePlugin = (
  id: SystemId,
): GeneratedPluginRegistration | undefined =>
  gamePlugins.find((plugin) => plugin.manifest.id === id);

/**
 * ─── LANDMARK: LAZY PLUGIN ENGINE ──────────────────────────────────────────
 * Синхронные метаданные (манифесты) отделены от тяжёлого движка (модуль,
 * схема, derive). Страницы, которым нужен движок, зовут `loadGameModule` /
 * `getGameModuleAsync`; синхронный `getGameModule` допустим только после
 * загрузки в пределах того же серверного запроса.
 */
/** Манифесты плагинов в порядке показа — дешёвый синхронный слой. */
export const listPluginManifests = (): readonly PluginManifest[] =>
  generatedPluginManifests;

const engineCache = new Map<string, GeneratedPluginEngine>();
const engineLoading = new Map<string, Promise<GeneratedPluginEngine>>();

/** Уже загруженный движок плагина (для синхронного рендера после загрузки). */
export function getLoadedGamePluginEngine(
  id: SystemId,
): GeneratedPluginEngine | undefined {
  return engineCache.get(id);
}

/** Загрузить движок плагина (модуль + derive); повторный вызов — из кеша. */
export function loadGamePluginEngine(
  id: SystemId,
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
export const getLoadedGameModule = (id: SystemId): AnyGameModule | undefined =>
  getLoadedGamePluginEngine(id)?.module;

/** Асинхронно загрузить модуль игры; неизвестный id — ошибка. */
export async function loadGameModule(id: SystemId): Promise<AnyGameModule> {
  const engine = await loadGamePluginEngine(id);
  return engine.module;
}

/**
 * Асинхронный реестр для страниц/API: `undefined`, если плагина с таким id
 * нет. Ошибка загрузки чанка пробрасывается — вызывающий решает, показать ли
 * `unavailable-state`.
 */
export async function getGameModuleAsync(
  id: SystemId,
): Promise<AnyGameModule | undefined> {
  if (!generatedPluginLoaders[id]) return undefined;
  return loadGameModule(id);
}

/** Регистрация с загруженным движком (манифест + модуль + derive). */
export async function getGamePluginAsync(
  id: SystemId,
): Promise<GeneratedPluginRegistration | undefined> {
  const manifest = getPluginManifest(id);
  if (!manifest) return undefined;
  const engine = await loadGamePluginEngine(id);
  return { manifest, module: engine.module, derive: engine.derive };
}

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
      console.error(`[plugins] не удалось загрузить UI-слоты ${id}:`, error);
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
      console.error(`[plugins] не удалось загрузить шрифт темы ${id}:`, error);
      fontLoading.delete(id);
      return {};
    });
  fontLoading.set(id, promise);
  return promise;
}

/** Манифест плагина по `systemId` — источник названий и порядка. */
export const getPluginManifest = (id: SystemId): PluginManifest | undefined =>
  generatedPluginManifests.find((manifest) => manifest.id === id);

export const listGamePlugins = (): readonly GeneratedPluginRegistration[] =>
  gamePlugins;

export const listGameModules = (): readonly AnyGameModule[] =>
  gameRegistry.list();

export const listGameModulesForGame = (
  gameId: GameId,
): readonly AnyGameModule[] => gameRegistry.listForGame(gameId);
