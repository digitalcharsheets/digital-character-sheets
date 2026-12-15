import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterAll, describe, expect, it } from 'vitest';

import {
  baseEnv,
  cleanupLauncherTemps,
  FAKE_PASSWORD,
  fakeBrowser,
  freePort,
  makeFakeApp,
  runLauncher,
  startLauncher,
  startMenuLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
  waitForOutput,
  waitUntil,
  type Launcher,
} from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER OPEN-CONNECT ───────────────────────────────────────
 * `--open-connect` меняет только целевой URL браузера: `<LAN-адрес>/connect`
 * вместо `/`, в том числе у уже запущенного экземпляра. `--no-open`,
 * `--headless` и `--connect` по-прежнему браузер не открывают; `--connect`
 * остаётся print-only и сервер не запускает. Браузер подставной (скрипт в
 * PATH пишет URL в маркер); сервер фейковый.
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

const readState = (
  dataDir: string,
): { backup: { launches: number; lastReminderAt?: string } } =>
  JSON.parse(fs.readFileSync(path.join(dataDir, 'launcher.json'), 'utf8'));

describe('launcher: --open-connect (чистые правила)', () => {
  it('buildBrowserUrl: главная или /connect на том же LAN-origin, loopback — запасной', () => {
    const lan = launcher.buildAccessUrls({
      addresses: ['192.168.1.20'],
      port: 3001,
    });
    expect(launcher.buildBrowserUrl({ primary: lan.primary })).toBe(
      'http://192.168.1.20:3001',
    );
    expect(
      launcher.buildBrowserUrl({ primary: lan.primary, openConnect: true }),
    ).toBe('http://192.168.1.20:3001/connect');
    expect(
      launcher.buildBrowserUrl({
        primary: 'http://10.0.0.5:3000/',
        openConnect: true,
      }),
    ).toBe('http://10.0.0.5:3000/connect');
    const noLan = launcher.buildAccessUrls({ addresses: [], port: 3002 });
    expect(
      launcher.buildBrowserUrl({ primary: noLan.primary, openConnect: true }),
    ).toBe('http://127.0.0.1:3002/connect');
    expect(() => launcher.buildBrowserUrl({})).toThrow(/не передан адрес/);
  });

  it('shouldOpenBrowser: --open-connect не отменяет --no-open/--headless/--connect', () => {
    expect(
      launcher.shouldOpenBrowser({ interactive: true, openConnect: true }),
    ).toBe(true);
    for (const options of [
      { interactive: true, openConnect: true, noOpen: true },
      { interactive: true, openConnect: true, headless: true },
      { interactive: true, openConnect: true, connect: true },
      { interactive: false, openConnect: true },
    ]) {
      expect(launcher.shouldOpenBrowser(options), JSON.stringify(options)).toBe(
        false,
      );
    }
  });
});

describe('launcher: --open-connect (процесс)', () => {
  it.skipIf(process.platform === 'win32')(
    'в меню открывает /connect на LAN-адресе и учитывает запуск',
    async () => {
      const { launcher: launcherPath } = makeFakeApp('dcs open app-');
      const dataDir = tempDir('dcs open data-');
      const port = await freePort();
      const browser = fakeBrowser()!;
      const proc = startMenuLauncher(
        launcherPath,
        ['--open-connect', '--data-dir', dataDir, '--port', String(port)],
        { env: browser.env({ FAKE_PASSWORD }) },
      );
      try {
        await proc.waitFor('Выбор (1–8):');
        await waitUntil(() => browser.url() !== null, 'browser opened');
        expect(browser.url()).toMatch(
          new RegExp(`^http://[0-9.]+:${port}/connect$`),
        );
        expect(browser.url()).not.toContain('localhost');
        expect(proc.out()).toContain('Браузер: открываю');
        expect(proc.out()).toContain(`:${port}/connect`);
        expect(readState(dataDir).backup.launches).toBe(1);
        proc.send('8\n');
        const result = await proc.waitExit();
        expect(result.status).toBe(0);
      } finally {
        stopQuietly(proc.child);
      }
    },
  );

  it.skipIf(process.platform === 'win32')(
    'при уже запущенном экземпляре открывает его /connect и не растит счётчик',
    async () => {
      const { launcher: launcherPath } = makeFakeApp('dcs open existing-');
      const dataDir = tempDir('dcs open existing-');
      const port = await freePort();
      const browser = fakeBrowser()!;
      const env = browser.env({ FAKE_PASSWORD });
      const first = startLauncher(
        launcherPath,
        ['--headless', '--data-dir', dataDir, '--port', String(port)],
        { env },
      );
      try {
        await waitForHealth(port, 200);
        await waitUntil(
          () => readState(dataDir).backup.launches === 1,
          'first launch state',
        );
        // Без --port: порт берётся из launcher.json первого запуска.
        const second = startMenuLauncher(
          launcherPath,
          ['--open-connect', '--data-dir', dataDir],
          { env },
        );
        try {
          const result = await second.waitExit(15_000);
          expect(result.status).toBe(0);
          expect(second.out()).toContain('уже запущен');
          await waitUntil(() => browser.url() !== null, 'browser opened');
          expect(browser.url()).toMatch(
            new RegExp(`^http://[0-9.]+:${port}/connect$`),
          );
          expect(readState(dataDir).backup.launches).toBe(1);
          expect(second.out()).not.toContain('пора сделать бэкап');
        } finally {
          stopQuietly(second.child);
        }
      } finally {
        first.child.kill('SIGTERM');
        const result = await first.wait();
        expect(result.status).toBe(0);
        stopQuietly(first.child);
      }
    },
  );

  it('с --no-open браузер не открывается, даже с --open-connect', async () => {
    const { launcher: launcherPath } = makeFakeApp('dcs open no-open-');
    const dataDir = tempDir('dcs open no-open-');
    const port = await freePort();
    const browser = fakeBrowser();
    const env = browser
      ? browser.env({ FAKE_PASSWORD })
      : baseEnv({ FAKE_PASSWORD });
    const proc = startMenuLauncher(
      launcherPath,
      [
        '--open-connect',
        '--no-open',
        '--data-dir',
        dataDir,
        '--port',
        String(port),
      ],
      { env },
    );
    try {
      await proc.waitFor('Выбор (1–8):');
      await sleep(300);
      expect(proc.out()).not.toContain('Браузер: открываю');
      if (browser) expect(browser.url()).toBeNull();
      proc.send('8\n');
      const result = await proc.waitExit();
      expect(result.status).toBe(0);
    } finally {
      stopQuietly(proc.child);
    }
  });

  it('--headless с --open-connect не открывает браузер и учитывает запуск', async () => {
    const { launcher: launcherPath } = makeFakeApp('dcs open headless-');
    const dataDir = tempDir('dcs open headless-');
    const port = await freePort();
    const browser = fakeBrowser();
    const env = browser
      ? browser.env({ FAKE_PASSWORD })
      : baseEnv({ FAKE_PASSWORD });
    const proc = startLauncher(
      launcherPath,
      [
        '--open-connect',
        '--headless',
        '--data-dir',
        dataDir,
        '--port',
        String(port),
      ],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(proc, 'Digital Character Sheets запущен');
      await waitUntil(
        () => readState(dataDir).backup.launches === 1,
        'headless launch state',
      );
      await sleep(200);
      expect(proc.stdout()).not.toContain('Браузер: открываю');
      if (browser) expect(browser.url()).toBeNull();
      proc.child.kill('SIGTERM');
      const result = await proc.wait();
      expect(result.status).toBe(0);
    } finally {
      stopQuietly(proc.child);
    }
  });

  it('--connect остаётся print-only и с --open-connect: адреса, exit 0, без сервера и браузера', async () => {
    const { launcher: launcherPath } = makeFakeApp('dcs open print-');
    const root = tempDir('dcs open print-');
    const dataDir = path.join(root, 'нет данных');
    const port = await freePort();
    const browser = fakeBrowser();
    const env = browser ? browser.env({}) : baseEnv();
    const result = await runLauncher(
      launcherPath,
      [
        '--connect',
        '--open-connect',
        '--data-dir',
        dataDir,
        '--port',
        String(port),
      ],
      { env, timeoutMs: 10_000 },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Адреса для подключения');
    expect(result.stdout).toContain(`Страница: http://`);
    expect(result.stdout).toContain(`:${port}/connect`);
    expect(result.stdout).not.toContain('Браузер: открываю');
    if (browser) expect(browser.url()).toBeNull();
    expect(fs.existsSync(dataDir)).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'launcher.json'))).toBe(false);
  });
});
