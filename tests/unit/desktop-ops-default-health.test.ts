import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectOpsError,
  makeOpsFixture,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { moveData, OpsError } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS DEFAULT HEALTH ──────────────────────────────────
 * Если агент не передал `checkHealth`, модуль проверяет health сам через
 * `probeHealth(port)` из лаунчера: 200 `status=ok`, `checks.dataDir=ok` и
 * версия. Здесь поднимается настоящий локальный HTTP-сервер health, чтобы
 * проверить и успешный путь, и 503 `degraded` с откатом на старый каталог.
 */

afterAll(cleanupLauncherTemps);

interface HealthServer {
  port: number;
  state: { mode: 'ok' | 'degraded'; requests: number };
  close: () => Promise<void>;
}

async function startHealthServer(): Promise<HealthServer> {
  const state = { mode: 'ok' as 'ok' | 'degraded', requests: 0 };
  const httpServer = http.createServer((request, response) => {
    if (request.url !== '/api/health') {
      response.writeHead(404);
      response.end();
      return;
    }
    state.requests += 1;
    if (state.mode === 'degraded') {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          status: 'degraded',
          version: '0.60.0',
          checks: { dataDir: 'error', disk: 'ok' },
        }),
      );
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        status: 'ok',
        version: '0.60.0',
        checks: { dataDir: 'ok', disk: 'ok' },
      }),
    );
  });
  await new Promise<void>((resolve) =>
    httpServer.listen(0, '127.0.0.1', resolve),
  );
  const port = (httpServer.address() as AddressInfo).port;
  return {
    port,
    state,
    close: async () => {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

describe('desktop-ops: moveData — health по умолчанию через probeHealth', () => {
  it('без checkHealth: health 200 на новом порту подтверждает перенос', async () => {
    const health = await startHealthServer();
    const f = makeOpsFixture({
      label: 'ok',
      withCheckHealth: false,
      port: health.port,
    });
    try {
      const result = await moveData(f.options());
      expect(result).toMatchObject({
        state: 'running',
        restarted: true,
        cleanupPending: false,
        preBackupPath: path.join(f.targetBackupDir, PRE_BACKUP_NAME),
      });
      expect(f.lifecycle).toEqual(['stop', 'start']);
      expect(health.state.requests).toBe(1);
      const journal = f.readJournal();
      expect(journal.phase).toBe('done');
      expect(journal.health).toMatchObject({
        ok: true,
        state: 'running',
        port: health.port,
        version: '0.60.0',
        healthStatus: 200,
      });
      expect(fs.existsSync(f.dataDir)).toBe(false);
      expect(f.newDataIntact()).toBe(true);
      expect(f.readSettings().dataDir).toBe(f.targetDataDir);
    } finally {
      await health.close();
    }
  });

  it('без checkHealth: health 503 degraded на новом пути — health_failed и откат на старый', async () => {
    const health = await startHealthServer();
    const f = makeOpsFixture({
      label: 'degraded',
      withCheckHealth: false,
      port: health.port,
    });
    const baseStart = f.server.startServer;
    f.server.startServer = async () => {
      // Первый запуск (новый путь) отвечает 503, после отката — 200.
      health.state.mode = f.startCalls() === 0 ? 'degraded' : 'ok';
      return baseStart();
    };
    try {
      const error = await expectOpsError(() => moveData(f.options()));
      expect(error).toBeInstanceOf(OpsError);
      expect(error.code).toBe('health_failed');
      expect(error.message).toMatch(/health/);
      // Первый health (новый путь) — 503, второй (старый после отката) — 200.
      expect(health.state.requests).toBe(2);
      expect(f.lifecycle).toEqual(['stop', 'start', 'stop', 'start']);
      expect(f.readSettings()).toEqual(f.oldSettings);
      expect(f.oldDataIntact()).toBe(true);
      expect(f.newDataIntact()).toBe(true);
      expect(f.readJournal().phase).toBe('rolled_back');
    } finally {
      await health.close();
    }
  });
});
