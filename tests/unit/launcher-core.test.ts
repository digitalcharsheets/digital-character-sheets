import net, { type AddressInfo } from 'node:net';

import { describe, expect, it } from 'vitest';

import type { Launcher } from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER PURE CONTRACT ──────────────────────────────────────
 * Чистые правила `scripts/launcher.mjs`: Node.js, каталог данных по Q2 и
 * выбор порта (single-instance). LAN-адреса, браузер, креды, конфиг, env,
 * флаги и справка — в `launcher-net.test.ts` и `launcher-config.test.ts`.
 */

const launcher = launcherRaw as unknown as Launcher;

describe('launcher: Node.js и раскладка', () => {
  it('требует Node.js >= 22.12', () => {
    expect(launcher.isNodeVersionSupported('22.12.0')).toBe(true);
    expect(launcher.isNodeVersionSupported('v24.1.0')).toBe(true);
    expect(launcher.isNodeVersionSupported('22.11.9')).toBe(false);
    expect(launcher.isNodeVersionSupported('20.19.0')).toBe(false);
    expect(launcher.isNodeVersionSupported('garbage')).toBe(false);
  });
});

describe('launcher: каталог данных', () => {
  it('Linux: XDG_DATA_HOME или ~/.local/share/digital-charsheets/data', () => {
    expect(
      launcher.resolveDataDir({
        platform: 'linux',
        env: { HOME: '/home/u' },
        homedir: '/home/u',
        appDir: '/opt/dcs',
      }),
    ).toEqual({
      dataDir: '/home/u/.local/share/digital-charsheets/data',
      source: 'default',
    });
    expect(
      launcher.resolveDataDir({
        platform: 'linux',
        env: { XDG_DATA_HOME: '/srv/xdg' },
        homedir: '/home/u',
        appDir: '/opt/dcs',
      }).dataDir,
    ).toBe('/srv/xdg/digital-charsheets/data');
  });

  it('macOS и Windows: профиль пользователя по Q2', () => {
    expect(
      launcher.resolveDataDir({
        platform: 'darwin',
        env: {},
        homedir: '/Users/u',
        appDir: '/Applications/dcs',
      }).dataDir,
    ).toBe('/Users/u/Library/Application Support/DigitalCharsheets/data');
    expect(
      launcher.resolveDataDir({
        platform: 'win32',
        env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
        homedir: 'C:\\Users\\u',
        appDir: 'C:\\dcs',
      }).dataDir,
    ).toBe('C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\data');
    expect(
      launcher.resolveDataDir({
        platform: 'win32',
        env: {},
        homedir: 'C:\\Users\\u',
        appDir: 'C:\\dcs',
      }).dataDir,
    ).toBe('C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\data');
  });

  it('--portable → <app>/data; приоритет флага, portable, env, профиля', () => {
    const base = {
      platform: 'linux',
      env: { DCS_DATA_DIR: '/env/data' },
      homedir: '/home/u',
      appDir: '/opt/dcs',
      invocationCwd: '/work',
    };
    expect(launcher.resolveDataDir(base)).toEqual({
      dataDir: '/env/data',
      source: 'env',
    });
    expect(launcher.resolveDataDir({ ...base, portable: true })).toEqual({
      dataDir: '/opt/dcs/data',
      source: 'portable',
    });
    expect(
      launcher.resolveDataDir({
        ...base,
        portable: true,
        dataDirFlag: '/flag/data',
      }),
    ).toEqual({ dataDir: '/flag/data', source: 'flag' });
  });

  it('сохраняет пробелы и кириллицу; относительный --data-dir — от каталога запуска', () => {
    const dataDir = '/tmp/Мои данные/dcs data';
    expect(
      launcher.resolveDataDir({
        platform: 'linux',
        env: {},
        homedir: '/home/u',
        appDir: '/opt/dcs',
        dataDirFlag: dataDir,
      }).dataDir,
    ).toBe(dataDir);
    expect(
      launcher.resolveDataDir({
        platform: 'linux',
        env: {},
        homedir: '/home/u',
        appDir: '/opt/dcs',
        invocationCwd: '/work/Мой каталог',
        dataDirFlag: './данные',
      }).dataDir,
    ).toBe('/work/Мой каталог/данные');
  });

  it('предупреждает о data-dir внутри приложения и OneDrive/Desktop на Windows', () => {
    expect(
      launcher.collectDataDirWarnings({
        dataDir: '/opt/dcs/data',
        appDir: '/opt/dcs',
        platform: 'linux',
        source: 'env',
      }),
    ).toHaveLength(1);
    expect(
      launcher.collectDataDirWarnings({
        dataDir: '/opt/dcs/data',
        appDir: '/opt/dcs',
        platform: 'linux',
        source: 'portable',
      }),
    ).toEqual([]);
    const win = launcher.collectDataDirWarnings({
      dataDir: 'C:\\Users\\u\\OneDrive\\dcs-data',
      appDir: 'C:\\dcs',
      platform: 'win32',
      source: 'flag',
    });
    expect(win.join('\n')).toContain('OneDrive');
    expect(
      launcher
        .collectDataDirWarnings({
          dataDir: 'C:\\Users\\u\\Desktop\\dcs',
          appDir: 'C:\\dcs',
          platform: 'win32',
          source: 'flag',
        })
        .join('\n'),
    ).toContain('Desktop');
    expect(
      launcher.collectDataDirWarnings({
        dataDir: 'C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\data',
        appDir: 'C:\\dcs',
        platform: 'win32',
        source: 'default',
      }),
    ).toEqual([]);
    expect(launcher.isPathInside('/a/b', '/a/bc')).toBe(false);
    expect(launcher.isPathInside('/a/b', '/a/b/c')).toBe(true);
  });
});

describe('launcher: порт и single-instance', () => {
  it('parsePortValue отвергает 0, 70000 и не-числа', () => {
    expect(launcher.parsePortValue('3000')).toBe(3000);
    expect(launcher.parsePortValue(3010)).toBe(3010);
    for (const value of ['0', '65536', '-1', 'abc', '', null, 1.5]) {
      expect(launcher.parsePortValue(value), String(value)).toBeNull();
    }
  });

  it('buildPortPlan: явный --port ограничивает выбор, health проверяет и сохранённый', () => {
    const auto = launcher.buildPortPlan({
      envPort: 4000,
      savedPort: 3005,
      scanStart: 3000,
      scanEnd: 3002,
    });
    expect(auto.explicitPort).toBeNull();
    expect(auto.selectCandidates).toEqual([4000, 3005, 3000, 3001, 3002]);
    expect(auto.probeCandidates).toEqual([4000, 3005, 3000, 3001, 3002]);

    const explicit = launcher.buildPortPlan({
      cliPort: 4500,
      envPort: 4000,
      savedPort: 3005,
      scanStart: 3000,
      scanEnd: 3002,
    });
    expect(explicit.explicitPort).toBe(4500);
    expect(explicit.selectCandidates).toEqual([4500]);
    expect(explicit.probeCandidates).toEqual([
      4500, 4000, 3005, 3000, 3001, 3002,
    ]);
  });

  it('selectPort: сохранённый порт предпочитается, занятый пропускается', async () => {
    const busy = new Set([3005]);
    await expect(
      launcher.selectPort({
        candidates: [3005, 3000, 3001],
        isFree: (port) => !busy.has(port),
      }),
    ).resolves.toBe(3000);
    await expect(
      launcher.selectPort({
        candidates: [3005, 3000],
        isFree: (port) => port === 3005,
      }),
    ).resolves.toBe(3005);
  });

  it('selectPort: занятый --port и полный диапазон — понятные ошибки', async () => {
    await expect(
      launcher.selectPort({
        explicitPort: 4000,
        isFree: () => false,
      }),
    ).rejects.toThrow(/порт 4000 занят/);
    await expect(
      launcher.selectPort({
        candidates: [3000, 3001],
        isFree: () => false,
      }),
    ).rejects.toThrow(/свободный порт в диапазоне 3000–3010/);
  });

  it('isPortFree: занятый порт — false, после закрытия — true', async () => {
    const server = net.createServer();
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '0.0.0.0', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    try {
      expect(await launcher.isPortFree(port)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await expect.poll(() => launcher.isPortFree(port)).toBe(true);
  });
});
