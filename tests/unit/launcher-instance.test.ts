import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  baseEnv,
  cleanupLauncherTemps,
  FAKE_PASSWORD,
  freePort,
  makeFakeApp,
  markerCount,
  portBusy,
  runLauncher,
  startLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
  waitUntil,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: LAUNCHER SINGLE-INSTANCE AND CONNECT ────────────────────────
 * Второй запуск не поднимает второй сервер: health 200 открывает/показывает
 * существующий адрес, health 503 показывает `checks.dataDir` и не трогает
 * живой сервер; `--connect` только печатает адреса. Сервер фейковый.
 */

afterAll(cleanupLauncherTemps);

describe('launcher: single-instance', () => {
  it('200: второй запуск не стартует сервер, печатает адрес/креды и выходит 0', async () => {
    const { launcher } = makeFakeApp();
    const dataDir = tempDir('dcs single-');
    const port = await freePort();
    const marker = path.join(tempDir(), 'starts.log');
    const env = baseEnv({ FAKE_PASSWORD, FAKE_MARKER: marker });
    const first = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      expect(markerCount(marker)).toBe(1);
      // Без --port: порт берётся из launcher.json первого запуска.
      const second = await runLauncher(
        launcher,
        ['--headless', '--data-dir', dataDir],
        { env, timeoutMs: 10_000 },
      );
      expect(second.status).toBe(0);
      expect(second.stdout).toContain('уже запущен');
      expect(second.stdout).toContain(`:${port}`);
      expect(second.stdout).toContain(FAKE_PASSWORD);
      expect(markerCount(marker)).toBe(1);
      first.child.kill('SIGTERM');
      const firstResult = await first.wait();
      expect(firstResult.status).toBe(0);
    } finally {
      stopQuietly(first.child);
    }
  });

  it('503: показывает checks.dataDir, второй сервер не стартует и не убивает живой', async () => {
    const { appDir, launcher } = makeFakeApp();
    const dataDir = tempDir('dcs degraded-');
    const port = await freePort();
    const marker = path.join(tempDir(), 'starts.log');
    const fake = spawn(process.execPath, [path.join(appDir, 'start.js')], {
      cwd: appDir,
      env: baseEnv({
        PORT: String(port),
        DCS_DATA_DIR: dataDir,
        FAKE_HEALTH: 'degraded',
        FAKE_MARKER: marker,
        FAKE_PASSWORD,
      }),
      stdio: 'ignore',
    });
    try {
      await waitForHealth(port, 503);
      expect(markerCount(marker)).toBe(1);
      const result = await runLauncher(
        launcher,
        ['--headless', '--data-dir', dataDir, '--port', String(port)],
        { env: baseEnv(), timeoutMs: 10_000 },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('checks.dataDir=error');
      expect(result.stderr).toContain('503/degraded');
      expect(result.stderr).toContain(dataDir);
      expect(result.stdout).not.toContain(FAKE_PASSWORD);
      expect(markerCount(marker)).toBe(1);
      expect(fake.exitCode).toBeNull();
    } finally {
      stopQuietly(fake);
    }
  });

  it('свежий старт с 503: гасит запущенный сервер, печатает checks.dataDir, код 1', async () => {
    const { launcher } = makeFakeApp();
    const dataDir = tempDir('dcs degraded fresh-');
    const port = await freePort();
    const marker = path.join(tempDir(), 'starts.log');
    const stopOut = path.join(tempDir(), 'stop.log');
    const env = baseEnv({
      FAKE_HEALTH: 'degraded',
      FAKE_MARKER: marker,
      FAKE_STOP_OUT: stopOut,
    });
    const proc = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    const result = await proc.wait(15_000);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('checks.dataDir=error');
    expect(result.stderr).toContain('Запущенный сервер остановлен');
    expect(markerCount(marker)).toBe(1);
    await waitUntil(async () => !(await portBusy(port)), 'port free');
    expect(fs.readFileSync(stopOut, 'utf8')).toContain('SIGTERM');
  });
});

describe('launcher: --connect', () => {
  it('печатает адреса запущенного сервера, не печатает креды и не стартует второй', async () => {
    const { launcher } = makeFakeApp();
    const dataDir = tempDir('dcs connect-');
    const port = await freePort();
    const marker = path.join(tempDir(), 'starts.log');
    const env = baseEnv({ FAKE_PASSWORD, FAKE_MARKER: marker });
    const first = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      const connect = await runLauncher(
        launcher,
        ['--connect', '--data-dir', dataDir],
        { env, timeoutMs: 10_000 },
      );
      expect(connect.status).toBe(0);
      expect(connect.stdout).toContain('Адреса для подключения');
      expect(connect.stdout).toContain(`:${port}`);
      expect(connect.stdout).toContain('Loopback');
      expect(connect.stdout).not.toContain(FAKE_PASSWORD);
      expect(markerCount(marker)).toBe(1);
      first.child.kill('SIGTERM');
      await first.wait();
    } finally {
      stopQuietly(first.child);
    }
  });

  it('без сервера показывает будущий адрес и не создаёт каталог данных', async () => {
    const { launcher } = makeFakeApp();
    const root = tempDir('dcs connect empty-');
    const dataDir = path.join(root, 'нет данных');
    const port = await freePort();
    const result = await runLauncher(
      launcher,
      ['--connect', '--data-dir', dataDir, '--port', String(port)],
      { env: baseEnv(), timeoutMs: 10_000 },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('не запущен');
    expect(result.stdout).toContain(`:${port}`);
    expect(fs.existsSync(dataDir)).toBe(false);
  });
});
