import fsSync from 'node:fs';
import fs from 'node:fs/promises';

import { NextResponse } from 'next/server';

import { getAppInfo } from '@/lib/app-info';
import {
  characterListCacheStats,
  characterSummaryCacheStats,
  historyIndexCacheStats,
} from '@/lib/characters';
import { getMinFreeBytes, MIN_FREE_BYTES_DEFAULT } from '@/lib/env';
import { getLiveLimits, getLiveStats, LIVE_LIMIT_DEFAULTS } from '@/lib/live';
import {
  conditionalResponseCacheStats,
  partySummaryCacheStats,
  rosterCardCacheStats,
  sceneSummaryCacheStats,
} from '@/lib/parties';
import { getDataDir, readCacheStats } from '@/lib/storage';

/**
 * ─── LANDMARK: HEALTH ───────────────────────────────────────────────────────
 * GET /api/health — liveness/readiness для Docker, reverse proxy и мониторинга.
 *
 * Без авторизации: пробники не умеют логиниться. Отдаём только минимум:
 * статус, версию, uptime, время, результат проверки data-dir и свободного
 * места и размеры кэшей. Пути, тексты ошибок и секреты наружу не попадают.
 *
 * 200 — всё в порядке (data-dir доступен на запись, а свободное место не ниже
 * `DCS_MIN_FREE_BYTES`); 503 — data-dir отсутствует/недоступен на запись или
 * место критически низкое (`checks.disk: "low"`). Если `statfs` недоступен
 * (платформа/ФС), это `checks.disk: "error"` и `freeBytes`/`totalBytes: null`,
 * но readiness не падает: проверка места — сигнал наблюдаемости, а гейт записи
 * — data-dir. Ответ не кэшируется.
 */
export const dynamic = 'force-dynamic';

type DiskStatus = 'ok' | 'low' | 'error';

interface DiskCheck {
  status: DiskStatus;
  freeBytes: number | null;
  totalBytes: number | null;
  minFreeBytes: number;
}

async function checkDataDir(): Promise<'ok' | 'error'> {
  try {
    // access проверяет и существование, и права; каталог не создаём —
    // healthcheck не должен иметь побочных эффектов.
    await fs.access(getDataDir(), fsSync.constants.W_OK);
    return 'ok';
  } catch {
    return 'error';
  }
}

async function checkDisk(minFreeBytes: number): Promise<DiskCheck> {
  try {
    // bavail — сколько реально доступно процессу (без резерва root); bfree
    // включает резерв и завысил бы запас на маленькой ФС.
    const stats = await fs.statfs(getDataDir());
    const freeBytes = stats.bavail * stats.bsize;
    const totalBytes = stats.blocks * stats.bsize;
    if (
      !Number.isFinite(freeBytes) ||
      !Number.isFinite(totalBytes) ||
      freeBytes < 0 ||
      totalBytes < 0
    ) {
      return {
        status: 'error',
        freeBytes: null,
        totalBytes: null,
        minFreeBytes,
      };
    }
    return {
      status: freeBytes < minFreeBytes ? 'low' : 'ok',
      freeBytes: Math.trunc(freeBytes),
      totalBytes: Math.trunc(totalBytes),
      minFreeBytes,
    };
  } catch {
    // statfs может не поддерживаться платформой или ФС; health из-за этого не
    // должен становиться недоступным — помечаем, что место не проверено.
    return { status: 'error', freeBytes: null, totalBytes: null, minFreeBytes };
  }
}

function resolveMinFreeBytes(): number {
  try {
    return getMinFreeBytes();
  } catch {
    // Некорректное значение отсекает validateRuntimeEnv на старте; в ответе
    // health не роняем запрос, а считаем порог дефолтным.
    return MIN_FREE_BYTES_DEFAULT;
  }
}

function resolveLiveLimits() {
  try {
    return getLiveLimits();
  } catch {
    // Та же политика, что у порога диска: старт ловит опечатку, а проба
    // остаётся доступной и показывает действующие значения по умолчанию.
    return LIVE_LIMIT_DEFAULTS;
  }
}

export async function GET() {
  const minFreeBytes = resolveMinFreeBytes();
  const [dataDir, disk] = await Promise.all([
    checkDataDir(),
    checkDisk(minFreeBytes),
  ]);
  const checks = { dataDir, disk: disk.status };
  // Низкое место — критический отказ записи (503/degraded), как и недоступный
  // data-dir. Недоступность statfs — пробел наблюдаемости, а не отказ: иначе
  // платформа без statfs навсегда получала бы 503 при живом приложении.
  const healthy = checks.dataDir === 'ok' && checks.disk !== 'low';
  const info = await getAppInfo();
  const readCache = readCacheStats();
  const listCache = characterListCacheStats();
  const live = getLiveStats();
  const liveLimits = resolveLiveLimits();

  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      version: info.version,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      checks,
      // Только размеры, без путей: freeBytes/totalBytes — байты, minFreeBytes —
      // действующий порог; при недоступном statfs оба размера null.
      disk: {
        freeBytes: disk.freeBytes,
        totalBytes: disk.totalBytes,
        minFreeBytes: disk.minFreeBytes,
      },
      // Только размеры: ни путей, ни ключей, ни uid. Кэши process-local,
      // поэтому это диагностика для логов/мониторинга, а не контракт между
      // инстансами.
      cache: {
        read: { ...readCache },
        lists: { ...listCache },
        derived: {
          characterSummaries: characterSummaryCacheStats(),
          characterHistory: historyIndexCacheStats(),
          sceneSummaries: sceneSummaryCacheStats(),
          partySummaries: partySummaryCacheStats(),
          rosterCards: rosterCardCacheStats(),
          conditionalTags: conditionalResponseCacheStats(),
        },
      },
      // Только счётчики и действующие пределы: без uid, токенов и ключей
      // хабов. Это диагностика процесса, а не межпроцессный контракт.
      live: {
        connections: live.connections,
        hubs: live.hubs,
        limits: {
          total: liveLimits.total,
          perIp: liveLimits.perIp,
          perUser: liveLimits.perUser,
          perParty: liveLimits.perParty,
          perToken: liveLimits.perToken,
        },
      },
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
