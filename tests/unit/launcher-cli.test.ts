import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  baseEnv,
  cleanupLauncherTemps,
  FAKE_PASSWORD,
  freePort,
  LAUNCHER,
  makeFakeApp,
  markerCount,
  portBusy,
  runLauncher,
  startLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
  waitForOutput,
  waitUntil,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: LAUNCHER PROCESS CONTRACT ───────────────────────────────────
 * `scripts/launcher.mjs` как процесс: `--help` из любого cwd, `--headless`
 * (env, launcher.json, лог, креды, SIGTERM), `--portable` на пути с пробелами
 * и кириллицей и не-TTY запуск. Single-instance и `--connect` — в
 * `launcher-instance.test.ts`; сервер фейковый, браузер не зовётся.
 */

afterAll(cleanupLauncherTemps);

describe('launcher: справка и ошибки CLI', () => {
  it('--help работает из любого cwd и перечисляет контракт', async () => {
    const cwd = tempDir('dcs help cwd-');
    const result = await runLauncher(LAUNCHER, ['--help'], { cwd });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    for (const token of [
      '--port',
      '--portable',
      '--data-dir',
      '--no-open',
      '--headless',
      '--connect',
      '--open-connect',
      '/connect',
      'DCS_DATA_DIR',
      'launcher.json',
    ]) {
      expect(result.stdout, token).toContain(token);
    }
  });

  it('неизвестный флаг — код 2 и подсказка, сервер не стартует', async () => {
    const result = await runLauncher(LAUNCHER, ['--nope'], {
      cwd: tempDir(),
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('неизвестный аргумент: --nope');
    expect(result.stdout).not.toContain('Digital Character Sheets запущен');
  });

  it('без start.js/server.js рядом — понятная ошибка без запуска', async () => {
    const dir = tempDir('dcs lonely-');
    const launcher = path.join(dir, 'launcher.mjs');
    fs.copyFileSync(LAUNCHER, launcher);
    const result = await runLauncher(launcher, ['--headless'], { cwd: dir });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/не найден start\.js или server\.js/);
  });
});

describe('launcher: --headless', () => {
  it('ставит env, пишет launcher.json/лог, печатает креды и гасится по SIGTERM', async () => {
    const { appDir, launcher } = makeFakeApp();
    const dataDir = tempDir('dcs данные ');
    const port = await freePort();
    const marker = path.join(tempDir(), 'starts.log');
    const envOut = path.join(tempDir(), 'env.json');
    const stopOut = path.join(tempDir(), 'stop.log');
    const xdgBin = tempDir('dcs xdg-bin-');
    const xdgMarker = path.join(xdgBin, 'xdg-open.called');
    fs.writeFileSync(
      path.join(xdgBin, 'xdg-open'),
      `#!/bin/sh\necho called > "${xdgMarker}"\nexit 0\n`,
      { mode: 0o755 },
    );
    const env = baseEnv({
      FAKE_PASSWORD,
      FAKE_MARKER: marker,
      FAKE_ENV_OUT: envOut,
      FAKE_STOP_OUT: stopOut,
      PATH: `${xdgBin}${path.delimiter}${process.env.PATH ?? ''}`,
    });
    const proc = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(proc, 'Digital Character Sheets запущен');
      // Заголовок печатается до чтения .initial-admin.txt: ждём и креды,
      // иначе под нагрузкой проверка stdout успевает раньше пароля.
      await waitForOutput(proc, FAKE_PASSWORD);

      const snapshot = JSON.parse(fs.readFileSync(envOut, 'utf8'));
      expect(snapshot).toMatchObject({
        NODE_ENV: 'production',
        HOSTNAME: '0.0.0.0',
        DCS_LAN: '1',
        DCS_EDGE: 'local',
        PORT: String(port),
        DCS_DATA_DIR: dataDir,
        DCS_CONFIG_PATH: './dcs.config.private.example.json',
        DCS_QUIET_ADMIN_CREDS: '1',
      });
      expect(fs.realpathSync(snapshot.cwd)).toBe(fs.realpathSync(appDir));

      const stateRaw = fs.readFileSync(
        path.join(dataDir, 'launcher.json'),
        'utf8',
      );
      const state = JSON.parse(stateRaw);
      expect(Object.keys(state)).toEqual([
        'port',
        'version',
        'updatedAt',
        'backup',
      ]);
      expect(state.port).toBe(port);
      expect(state.version).toBe('9.9.9');
      // Первый успешный старт: счётчик 1, напоминания и дат бэкапа ещё нет.
      expect(state.backup).toEqual({ launches: 1 });
      expect(stateRaw).not.toContain(FAKE_PASSWORD);

      const logFile = path.join(dataDir, 'logs', 'server.log');
      await waitUntil(
        () =>
          fs.existsSync(logFile) &&
          fs.readFileSync(logFile, 'utf8').includes('fake.start'),
        'server.log content',
      );
      const log = fs.readFileSync(logFile, 'utf8');
      expect(log).toContain('fake.start');
      expect(log).not.toContain(FAKE_PASSWORD);
      expect(log).not.toContain('Digital Character Sheets запущен');

      expect(proc.stdout()).toContain(FAKE_PASSWORD);
      expect(proc.stdout()).toMatch(new RegExp(`http://[0-9.]+:${port}`));
      expect(markerCount(marker)).toBe(1);
      // --headless не открывает браузер даже при наличии xdg-open.
      expect(fs.existsSync(xdgMarker)).toBe(false);

      proc.child.kill('SIGTERM');
      const result = await proc.wait();
      expect(result.status).toBe(0);
      expect(fs.readFileSync(stopOut, 'utf8')).toContain('SIGTERM');
      await waitUntil(async () => !(await portBusy(port)), 'port free');
    } finally {
      stopQuietly(proc.child);
    }
  });

  it('--portable кладёт данные в <app>/data, путь с пробелами и кириллицей', async () => {
    const { appDir, launcher } = makeFakeApp('dcs лаунчер тест-');
    const port = await freePort();
    const env = baseEnv({ FAKE_PASSWORD });
    const proc = startLauncher(
      launcher,
      ['--headless', '--portable', '--port', String(port)],
      { env, cwd: os.tmpdir() },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(proc, 'Digital Character Sheets запущен');
      const dataDir = path.join(appDir, 'data');
      await waitUntil(
        () => fs.existsSync(path.join(dataDir, 'launcher.json')),
        'portable launcher.json',
      );
      expect(fs.existsSync(path.join(dataDir, 'logs', 'server.log'))).toBe(
        true,
      );
      // Сводка с путём печатается после health; ждём её, иначе под нагрузкой
      // проверка успевает раньше вывода (флейк на CI).
      await waitForOutput(proc, dataDir);
      expect(proc.stdout()).toContain(dataDir);
      proc.child.kill('SIGTERM');
      const result = await proc.wait();
      expect(result.status).toBe(0);
    } finally {
      stopQuietly(proc.child);
    }
  });

  it('без TTY и без --headless работает как --headless и не зависает на меню', async () => {
    const { launcher } = makeFakeApp();
    const dataDir = tempDir('dcs non-tty-');
    const port = await freePort();
    const proc = startLauncher(
      launcher,
      ['--data-dir', dataDir, '--port', String(port)],
      { env: baseEnv({ FAKE_PASSWORD }) },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(proc, 'Digital Character Sheets запущен');
      expect(proc.stderr()).toContain('меню недоступно');
      expect(proc.stdout()).not.toContain('Выбор (1–8)');
      proc.child.kill('SIGTERM');
      const result = await proc.wait();
      expect(result.status).toBe(0);
    } finally {
      stopQuietly(proc.child);
    }
  });
});
