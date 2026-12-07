import fs from 'fs/promises';
import os from 'os';

import type { AdminOverview } from './admin-types';
import { listUsersForAdmin } from './admin-users';
import { getDataDir } from './data-dir';
import { summarizeSessions } from './security/sessions';

/**
 * ─── LANDMARK: ADMIN OVERVIEW ───────────────────────────────────────────────
 * Агрегаты для вкладки «Обзор». Только существующие данные: `lastLoginAt`
 * (когда человек последний раз входил), `sessions.json` (живые сессии) и
 * метрики процесса/диска. Ни uid, ни логины, ни IP наружу не уходят.
 *
 * «Входы за 24 ч» — точное число профилей, чей последний вход не старше
 * суток. «Сессии за час» — приблизительная активность: сессия создаётся при
 * входе и живёт до выхода, это не каждое действие в листе.
 */

function within(iso: string | null, since: number): boolean {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time >= since;
}

async function readDisk(): Promise<{ total: number; free: number }> {
  try {
    const stats = await fs.statfs(getDataDir());
    return {
      total: Number(stats.blocks) * Number(stats.bsize),
      free: Number(stats.bavail) * Number(stats.bsize),
    };
  } catch {
    return { total: 0, free: 0 };
  }
}

export async function getAdminOverview(
  now: number = Date.now(),
): Promise<AdminOverview> {
  const { users, stats } = await listUsersForAdmin();
  const active = users.filter((user) => user.status !== 'deleted');
  const dayAgo = now - 24 * 60 * 60 * 1000;
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;

  const sessions = await summarizeSessions(now);
  const disk = await readDisk();
  const memory = process.memoryUsage();
  const [load1, load5, load15] = os.loadavg();

  return {
    stats,
    activity: {
      logins24h: active.filter((user) => within(user.lastLoginAt, dayAgo))
        .length,
      logins7d: active.filter((user) => within(user.lastLoginAt, weekAgo))
        .length,
      sessionsActive: sessions.active,
      sessionsLastHour: sessions.lastHour,
      uniqueUsersLastHour: sessions.uniqueUsersLastHour,
    },
    server: {
      uptimeSeconds: Math.round(process.uptime()),
      load1: Math.round(load1 * 100) / 100,
      load5: Math.round(load5 * 100) / 100,
      load15: Math.round(load15 * 100) / 100,
      cpuCount: os.cpus().length,
      memoryRss: memory.rss,
      heapUsed: memory.heapUsed,
      diskTotal: disk.total,
      diskFree: disk.free,
    },
  };
}
