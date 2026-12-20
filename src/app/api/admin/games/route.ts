import { NextResponse } from 'next/server';

import { getGameDefinition } from '@/games/games';
import {
  getPluginManifest,
  listPluginManifests,
} from '@/games/plugin-manifests';
import { getGameModuleAsync, type AnyGameModule } from '@/games/registry-meta';
import type { ModuleStatus, SystemId } from '@/games/types';
import { requireAdmin, requireAdminSudo } from '@/lib/admin-auth';
import { jsonError } from '@/lib/api/respond';
import {
  getModuleStatus,
  isModuleDemo,
  isModuleEnabled,
  isModuleHostTheme,
  isModuleStatus,
  readGameCatalog,
  setModuleDemo,
  setModuleEnabled,
  setModuleHostTheme,
  setModuleStatus,
  setSiteTitle,
} from '@/lib/game-catalog';

/**
 * ─── LANDMARK: /api/admin/games ────────────────────────────────────────────
 * Управление видимостью редакций (только admin). GET — список из реестра с
 * текущими статусами; PUT — смена статуса редакции или заголовка сайта.
 *
 * Скрытие влияет на создание/меню, но не блокирует открытие существующих
 * листов владельцем.
 */
async function loadModules(): Promise<AnyGameModule[]> {
  const manifests = listPluginManifests();
  const modules = await Promise.all(
    manifests.map((manifest) => getGameModuleAsync(manifest.id)),
  );
  return modules.filter((module): module is AnyGameModule => Boolean(module));
}

async function catalogResponse() {
  const catalog = await readGameCatalog();
  const games = [];
  for (const gameModule of await loadModules()) {
    const manifest = getPluginManifest(gameModule.id);
    games.push({
      id: gameModule.id,
      gameId: gameModule.gameId,
      gameNameKey:
        getGameDefinition(gameModule.gameId)?.nameKey ?? gameModule.nameKey,
      nameKey: gameModule.nameKey,
      descriptionKey: gameModule.descriptionKey,
      defaultStatus: gameModule.defaultStatus,
      status: await getModuleStatus(gameModule.id, catalog),
      enabled: await isModuleEnabled(gameModule.id, catalog),
      useHostTheme: await isModuleHostTheme(gameModule.id, catalog),
      showOnDemo: await isModuleDemo(gameModule.id, catalog),
      // Метаданные плагина для админки из манифеста: версия, схема, зависимости.
      // tags хранятся, но в UI не выводятся.
      version: manifest?.version ?? null,
      schemaVersion: manifest?.schemaVersion ?? gameModule.schemaVersion,
      tags: manifest?.tags ?? [],
      dependencies: manifest?.dependencies ?? null,
      pluginApi: manifest?.pluginApi ?? null,
      conformance: manifest?.tests?.conformance ?? null,
      demo: Boolean(manifest?.demo),
    });
  }
  return {
    success: true as const,
    siteTitle: catalog.siteTitle ?? null,
    games,
  };
}

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json(await catalogResponse());
}

/**
 * ─── LANDMARK: CATALOG UPDATE TABLE ────────────────────────────────────────
 * Одна настройка каталога — одна запись таблицы: `apply` проверяет значение
 * и пишет его. Новая настройка добавляется строкой, а не ещё одной копией
 * `if` с проверкой `systemId` и конвертом `400`.
 *
 * Поля `needsSystem` (enabled, useHostTheme, showOnDemo, status) требуют
 * `systemId`; `siteTitle` общий для сайта. Порядок записей задаёт порядок
 * применения: как и раньше, ошибка следующего поля не откатывает уже
 * применённые (проверка идёт в том же порядке, что и запись).
 */
type CatalogUpdateFailure = {
  message: string;
  reason: 'bad_request' | 'bad_status' | 'unknown_system';
};

type CatalogUpdate = {
  readonly key:
    'siteTitle' | 'enabled' | 'useHostTheme' | 'showOnDemo' | 'status';
  readonly needsSystem: boolean;
  /** `null` — значение применено; иначе причина отказа до записи. */
  readonly apply: (
    systemId: SystemId | undefined,
    value: unknown,
  ) => Promise<CatalogUpdateFailure | null>;
};

const SYSTEM_MISSING: CatalogUpdateFailure = {
  message: 'Unknown game module.',
  reason: 'unknown_system',
};

function booleanUpdate(
  key: 'enabled' | 'useHostTheme' | 'showOnDemo',
  apply: (systemId: SystemId, value: boolean) => Promise<unknown>,
): CatalogUpdate {
  return {
    key,
    needsSystem: true,
    apply: async (systemId, value) => {
      if (typeof value !== 'boolean') {
        return {
          message: `${key} must be a boolean.`,
          reason: 'bad_request',
        };
      }
      // systemId уже проверен в PUT для любой записи с needsSystem.
      if (!systemId) return SYSTEM_MISSING;
      await apply(systemId, value);
      return null;
    },
  };
}

const CATALOG_UPDATES: readonly CatalogUpdate[] = [
  {
    key: 'siteTitle',
    needsSystem: false,
    apply: async (_systemId, value) => {
      if (value !== null && typeof value !== 'string') {
        return {
          message: 'siteTitle must be a string or null.',
          reason: 'bad_request',
        };
      }
      await setSiteTitle(value);
      return null;
    },
  },
  booleanUpdate('enabled', (systemId, value) =>
    setModuleEnabled(systemId, value),
  ),
  booleanUpdate('useHostTheme', (systemId, value) =>
    setModuleHostTheme(systemId, value),
  ),
  booleanUpdate('showOnDemo', (systemId, value) =>
    setModuleDemo(systemId, value),
  ),
  {
    key: 'status',
    needsSystem: true,
    apply: async (systemId, value) => {
      if (!isModuleStatus(value)) {
        return {
          message: 'status must be published, test or hidden.',
          reason: 'bad_status',
        };
      }
      if (!systemId) return SYSTEM_MISSING;
      await setModuleStatus(systemId, value);
      return null;
    },
  },
];

export async function PUT(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError(400, 'Invalid JSON body.', 'bad_request');
  }

  try {
    const updates = CATALOG_UPDATES.filter(
      (update) => body[update.key] !== undefined,
    );
    let systemId: SystemId | undefined;
    if (updates.some((update) => update.needsSystem)) {
      const raw = body.systemId;
      if (
        typeof raw !== 'string' ||
        !(await getGameModuleAsync(raw as SystemId))
      ) {
        return jsonError(400, 'Unknown game module.', 'unknown_system');
      }
      systemId = raw as SystemId;
    }

    for (const update of updates) {
      const failure = await update.apply(systemId, body[update.key]);
      if (failure) return jsonError(400, failure.message, failure.reason);
    }
  } catch (error) {
    return jsonError(
      500,
      error instanceof Error ? error.message : 'Failed to save.',
      'write_failed',
    );
  }

  return NextResponse.json(await catalogResponse());
}
