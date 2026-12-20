import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  tempDir,
  type Launcher,
} from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER FILESYSTEM CONTRACT ────────────────────────────────
 * `scripts/launcher.mjs`: раскладка приложения, health и поиск запущенного
 * экземпляра, хвост лога и предупреждения. Бэкап-помощники и восстановление
 * data-dir — в `launcher-backup.test.ts` и `launcher-restore.test.ts`.
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

describe('launcher: раскладка приложения', () => {
  it('в архиве предпочитает start.js, затем server.js; в чекауте — scripts/start.mjs', () => {
    const archive = launcher.resolveAppLayout({
      launcherDir: '/app',
      exists: (file) => file === '/app/start.js' || file === '/app/server.js',
    });
    expect(archive).toEqual({
      appDir: '/app',
      entry: 'start.js',
      kind: 'archive',
    });
    const serverOnly = launcher.resolveAppLayout({
      launcherDir: '/app',
      exists: (file) => file === '/app/server.js',
    });
    expect(serverOnly).toEqual({
      appDir: '/app',
      entry: 'server.js',
      kind: 'archive',
    });
    const repo = launcher.resolveAppLayout({
      launcherDir: '/repo/scripts',
      exists: (file) =>
        file === '/repo/scripts/start.mjs' || file === '/repo/package.json',
    });
    expect(repo.appDir).toBe('/repo');
    expect(repo.entry).toBe(path.join('scripts', 'start.mjs'));
    expect(repo.kind).toBe('repo');
  });

  it('без start.js/server.js рядом — понятная ошибка', () => {
    expect(() =>
      launcher.resolveAppLayout({
        launcherDir: '/tmp/empty',
        exists: () => false,
      }),
    ).toThrow(/не найден start\.js или server\.js/);
  });

  it('находит конвертер: ops/ в архиве, scripts/ в чекауте; старый архив — null', () => {
    expect(
      launcher.findUpgradeScript('/app', 'archive', (file) => {
        return file === path.join('/app', 'ops', 'data-upgrade.mjs');
      }),
    ).toBe(path.join('/app', 'ops', 'data-upgrade.mjs'));
    expect(
      launcher.findUpgradeScript('/repo', 'repo', (file) => {
        return file === path.join('/repo', 'scripts', 'data-upgrade.mjs');
      }),
    ).toBe(path.join('/repo', 'scripts', 'data-upgrade.mjs'));
    expect(
      launcher.findUpgradeScript('/old', 'archive', () => false),
    ).toBeNull();
  });
});

describe('launcher: health и поиск запущенного экземпляра', () => {
  it('classifyHealth: 200 ok и 503 degraded — свои; чужой статус без checks.dataDir — foreign', () => {
    expect(
      launcher.classifyHealth(
        200,
        JSON.stringify({
          status: 'ok',
          version: '0.49.0',
          checks: { dataDir: 'ok' },
        }),
      ),
    ).toMatchObject({ kind: 'healthy', dataDirCheck: 'ok' });
    expect(
      launcher.classifyHealth(
        503,
        JSON.stringify({
          status: 'degraded',
          checks: { dataDir: 'error' },
        }),
      ),
    ).toMatchObject({ kind: 'degraded', dataDirCheck: 'error' });
    expect(
      launcher.classifyHealth(200, JSON.stringify({ status: 'ok' })),
    ).toEqual({ kind: 'foreign' });
    expect(launcher.classifyHealth(200, '<html>ok</html>')).toEqual({
      kind: 'foreign',
    });
    expect(
      launcher.classifyHealth(
        200,
        JSON.stringify({ status: 'degraded', checks: { dataDir: 'error' } }),
      ).kind,
    ).toBe('degraded');
    // Место на диске ниже порога — тоже degraded, даже если data-dir доступен.
    expect(
      launcher.classifyHealth(
        503,
        JSON.stringify({
          status: 'degraded',
          checks: { dataDir: 'ok', disk: 'low' },
        }),
      ),
    ).toMatchObject({
      kind: 'degraded',
      dataDirCheck: 'ok',
      diskCheck: 'low',
    });
    expect(
      launcher.classifyHealth(
        200,
        JSON.stringify({
          status: 'ok',
          checks: { dataDir: 'ok', disk: 'ok' },
        }),
      ),
    ).toMatchObject({
      kind: 'healthy',
      dataDirCheck: 'ok',
      diskCheck: 'ok',
    });
  });

  it('probeHealth: сетевые ошибки — absent, 200 — healthy; URL всегда loopback', async () => {
    const healthy = await launcher.probeHealth(3000, {
      fetchImpl: async () => ({
        status: 200,
        text: async () =>
          JSON.stringify({ status: 'ok', checks: { dataDir: 'ok' } }),
      }),
    });
    expect(healthy).toMatchObject({ kind: 'healthy', httpStatus: 200 });
    const absent = await launcher.probeHealth(3000, {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    expect(absent.kind).toBe('absent');
  });

  it('findRunningInstance: пропускает чужие/отсутствующие порты, отдаёт первый DCS', async () => {
    const calls: number[] = [];
    const found = await launcher.findRunningInstance(
      [3000, 3001, 3002],
      (port) => {
        calls.push(port);
        if (port === 3000) return { kind: 'foreign' };
        if (port === 3001) return { kind: 'degraded', dataDirCheck: 'error' };
        return { kind: 'healthy' };
      },
    );
    expect(found).toEqual({
      port: 3001,
      health: { kind: 'degraded', dataDirCheck: 'error' },
    });
    expect(calls).toEqual([3000, 3001]);
    expect(
      await launcher.findRunningInstance([3000], () => {
        throw new Error('boom');
      }),
    ).toBeNull();
    expect(
      await launcher.findRunningInstance([3000], () => ({ kind: 'absent' })),
    ).toBeNull();
  });
});

describe('launcher: хвост лога и предупреждения', () => {
  it('tailLines/readLogTail: последние строки, CRLF, пустой и отсутствующий файл', () => {
    expect(launcher.tailLines('a\r\nb\r\nc\r\n', 2)).toBe('b\nc');
    expect(launcher.tailLines('one', 5)).toBe('one');
    expect(launcher.tailLines('', 5)).toBe('');
    const dir = tempDir();
    const file = path.join(dir, 'server.log');
    fs.writeFileSync(file, 'line1\nline2\nline3\n');
    expect(launcher.readLogTail(file, 2)).toBe('line2\nline3');
    expect(launcher.readLogTail(file, 2, 8)).toContain('line3');
    expect(launcher.readLogTail(path.join(dir, 'nope.log'), 2)).toBe('');
  });

  it('collectWarnings: доверенная сеть/HTTP/firewall/OneDrive/пресет и отсутствие LAN', () => {
    const preset = {
      source: 'preset',
      configPath: './dcs.config.private.example.json',
      envPatch: {},
      warnings: [],
    };
    const warnings = launcher
      .collectWarnings({
        platform: 'win32',
        dataDir: 'C:\\Users\\u\\OneDrive\\dcs-data',
        appDir: 'C:\\dcs',
        dataDirSource: 'flag',
        port: 3010,
        configChoice: preset,
        lanAddresses: ['192.168.1.20'],
      })
      .join('\n');
    for (const token of [
      'Только доверенная сеть',
      'HTTP',
      'открытым текстом',
      'Firewall',
      'TCP-порт 3010',
      'OneDrive',
      'Домашний инстанс',
      'приватный пресет',
    ]) {
      expect(warnings, token).toContain(token);
    }
    expect(warnings).not.toContain('LAN-адрес не найден');

    const noLan = launcher
      .collectWarnings({
        platform: 'linux',
        dataDir: '/home/u/.local/share/digital-charsheets/data',
        appDir: '/opt/dcs',
        port: 3000,
        configChoice: {
          source: 'user',
          configPath: '/etc/dcs.json',
          envPatch: {},
          warnings: [],
        },
        lanAddresses: [],
      })
      .join('\n');
    expect(noLan).toContain('LAN-адрес не найден');
    expect(noLan).toContain('Конфиг задан пользователем');
    expect(noLan).not.toContain('Домашний инстанс');
    expect(noLan).not.toContain('OneDrive');
  });
});
