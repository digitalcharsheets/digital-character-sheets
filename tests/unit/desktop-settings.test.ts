import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  computeEffectivePaths,
  defaultDesktopSettings,
  DESKTOP_SETTINGS_VERSION,
  loadDesktopState,
  normalizeDesktopSettings,
  readDesktopSettings,
  resolveDesktopDir,
  resolveDesktopPaths,
  SettingsError,
  validatePortSetting,
  writeDesktopSettings,
} from '../../scripts/desktop-settings.mjs';

/**
 * ─── LANDMARK: DESKTOP SETTINGS ────────────────────────────────────────────
 * desktop.json — локальная конфигурация трея: только пути, порт и отметки
 * первого запуска, без секретов. Проверяем умолчания, атомарную запись,
 * карантин битого файла, запрет относительных путей/портов вне диапазона,
 * приоритет явных настроек над окружением и защиту от data/backup внутри app.
 */

const temps: string[] = [];

function tempDir(prefix = 'dcs desktop settings-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function linuxEnv(root: string): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    HOME: root,
    XDG_CONFIG_HOME: path.join(root, 'config'),
    XDG_DATA_HOME: path.join(root, 'data'),
  };
}

describe('desktop-settings: умолчания и пути', () => {
  it('Linux: desktop.json в XDG_CONFIG_HOME, данные — в XDG_DATA_HOME', () => {
    const root = tempDir();
    const env = linuxEnv(root);
    const appDir = path.join(root, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    const state = loadDesktopState({
      platform: 'linux',
      env,
      homedir: root,
      appDir,
      invocationCwd: appDir,
    });
    expect(state.file).toBe(
      path.join(root, 'config', 'digital-charsheets', 'desktop.json'),
    );
    expect(state.exists).toBe(false);
    expect(state.settings).toMatchObject({
      version: DESKTOP_SETTINGS_VERSION,
      dataDir: '',
      backupDir: '',
      port: 0,
      language: 'auto',
      firstRunSeen: false,
    });
    expect(state.effective.dataDir).toBe(
      path.join(root, 'data', 'digital-charsheets', 'data'),
    );
    expect(state.effective.backupDir).toBe(
      path.join(root, 'data', 'digital-charsheets', 'backups'),
    );
    expect(state.settings.effectiveDataDir).toBe(state.effective.dataDir);
    expect(state.settings.effectiveBackupDir).toBe(state.effective.backupDir);
  });

  it('Windows и macOS: каталог конфигурации по профилю', () => {
    expect(
      resolveDesktopDir({
        platform: 'win32',
        env: {
          NODE_ENV: 'test',
          LOCALAPPDATA: 'C:\\Users\\Иван\\AppData\\Local',
        },
        homedir: 'C:\\Users\\Иван',
      }),
    ).toBe('C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets');
    expect(
      resolveDesktopPaths({
        platform: 'win32',
        env: {
          NODE_ENV: 'test',
          LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local',
        },
        homedir: 'C:\\Users\\u',
      }).settingsFile,
    ).toBe('C:\\Users\\u\\AppData\\Local\\DigitalCharsheets\\desktop.json');
    expect(
      resolveDesktopDir({
        platform: 'darwin',
        env: { NODE_ENV: 'test' },
        homedir: '/Users/u',
      }),
    ).toBe('/Users/u/Library/Application Support/DigitalCharsheets');
  });
});

describe('desktop-settings: чтение, запись и карантин', () => {
  it('запись атомарная: валидный JSON, без временных файлов, повтор читается', () => {
    const dir = tempDir();
    const file = path.join(dir, 'desktop.json');
    const written = writeDesktopSettings(file, {
      ...defaultDesktopSettings(),
      dataDir: path.join(dir, 'данные с пробелом'),
      port: 3222,
      firstRunSeen: true,
    });
    expect(written.port).toBe(3222);
    expect(written.firstRunSeen).toBe(true);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(written);
    expect(fs.readdirSync(dir)).toEqual(['desktop.json']);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('password');
    const reread = readDesktopSettings({ file });
    expect(reread.exists).toBe(true);
    expect(reread.settings.dataDir).toBe(path.join(dir, 'данные с пробелом'));
    expect(reread.settings.effectiveDataDir).toBe('');
  });

  it('битый JSON переименовывается в .corrupt-*, трей стартует с умолчаний', () => {
    const dir = tempDir();
    const file = path.join(dir, 'desktop.json');
    fs.writeFileSync(file, '{не json');
    const loaded = readDesktopSettings({ file });
    expect(loaded.exists).toBe(false);
    expect(loaded.movedTo).toMatch(/desktop\.json\.corrupt-/);
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.existsSync(String(loaded.movedTo))).toBe(true);
    expect(loaded.settings).toEqual(defaultDesktopSettings());
  });

  it('файл более новой версии не перезаписывается — settings_unsupported', () => {
    const dir = tempDir();
    const file = path.join(dir, 'desktop.json');
    fs.writeFileSync(file, JSON.stringify({ version: 99, port: 3000 }));
    expect(() => readDesktopSettings({ file })).toThrowError(SettingsError);
    try {
      readDesktopSettings({ file });
    } catch (error) {
      expect((error as SettingsError).code).toBe('settings_unsupported');
    }
    expect(fs.existsSync(file)).toBe(true);
  });

  it('относительный путь, чужой порт и не-boolean firstRunSeen — settings_corrupt', () => {
    const dir = tempDir();
    const cases = [
      { version: 1, dataDir: 'relative\\data' },
      { version: 1, backupDir: 'backups' },
      { version: 1, port: 70000 },
      { version: 1, port: -1 },
      { version: 1, port: 1.5 },
      { version: 1, firstRunSeen: 'yes' },
      { version: 0 },
      { version: 1, dataDir: 42 },
    ];
    for (const raw of cases) {
      expect(() =>
        normalizeDesktopSettings(raw, { platform: 'win32' }),
      ).toThrowError(SettingsError);
    }
    // Абсолютные пути Windows и порт 0 корректны.
    expect(
      normalizeDesktopSettings(
        {
          version: 1,
          dataDir: 'D:\\DCS\\data',
          backupDir: 'D:\\DCS\\backups',
          port: 0,
          firstRunSeen: false,
        },
        { platform: 'win32' },
      ),
    ).toMatchObject({
      dataDir: 'D:\\DCS\\data',
      backupDir: 'D:\\DCS\\backups',
      port: 0,
    });
    expect(dir).toBeTruthy();
  });
});

describe('desktop-settings: действующие пути', () => {
  it('явные настройки перекрывают окружение; backup по умолчанию — сосед data', () => {
    const root = tempDir();
    const dataDir = path.join(root, 'D данные');
    const effective = computeEffectivePaths({
      settings: {
        ...defaultDesktopSettings(),
        dataDir,
        backupDir: path.join(root, 'B копии'),
      },
      platform: 'linux',
      env: { ...linuxEnv(root), DCS_DATA_DIR: path.join(root, 'ignored') },
      homedir: root,
      appDir: path.join(root, 'app'),
    });
    expect(effective).toMatchObject({
      dataDir,
      backupDir: path.join(root, 'B копии'),
      dataDirSource: 'settings',
      backupDirSource: 'settings',
    });

    const sibling = computeEffectivePaths({
      settings: { ...defaultDesktopSettings(), dataDir },
      platform: 'linux',
      env: linuxEnv(root),
      homedir: root,
      appDir: path.join(root, 'app'),
    });
    expect(sibling.backupDir).toBe(path.join(root, 'backups'));
    expect(sibling.backupDirSource).toBe('default');
  });

  it('без явных настроек действуют DCS_DATA_DIR/DCS_BACKUP_DIR', () => {
    const root = tempDir();
    const dataDir = path.join(root, 'envdata');
    const backupDir = path.join(root, 'envbackups');
    const effective = computeEffectivePaths({
      settings: defaultDesktopSettings(),
      platform: 'linux',
      env: {
        ...linuxEnv(root),
        DCS_DATA_DIR: dataDir,
        DCS_BACKUP_DIR: backupDir,
      },
      homedir: root,
      appDir: path.join(root, 'app'),
    });
    expect(effective.dataDir).toBe(dataDir);
    expect(effective.dataDirSource).toBe('env');
    expect(effective.backupDir).toBe(backupDir);
    expect(effective.backupDirSource).toBe('env');
  });

  it('данные/бэкапы внутри app или бэкапы внутри data отвергаются', () => {
    const root = tempDir();
    const appDir = path.join(root, 'app');
    fs.mkdirSync(appDir, { recursive: true });
    const base = {
      platform: 'linux' as const,
      env: linuxEnv(root),
      homedir: root,
      appDir,
    };
    for (const settings of [
      { ...defaultDesktopSettings(), dataDir: path.join(appDir, 'data') },
      { ...defaultDesktopSettings(), backupDir: path.join(appDir, 'backups') },
      {
        ...defaultDesktopSettings(),
        dataDir: path.join(root, 'data'),
        backupDir: path.join(root, 'data', 'backups'),
      },
    ]) {
      expect(() => computeEffectivePaths({ ...base, settings })).toThrowError(
        SettingsError,
      );
      try {
        computeEffectivePaths({ ...base, settings });
      } catch (error) {
        expect((error as SettingsError).code).toBe('invalid_path');
      }
    }
  });

  it('validatePortSetting: 0 — авто, 1..65535 — фиксированный, остальное ошибка', () => {
    expect(validatePortSetting(0)).toBe(0);
    expect(validatePortSetting('3000')).toBe(3000);
    for (const bad of [-1, 65536, 1.2, 'abc', null, undefined, {}]) {
      expect(() => validatePortSetting(bad), String(bad)).toThrowError(
        /0\.\.65535/,
      );
    }
  });
});
