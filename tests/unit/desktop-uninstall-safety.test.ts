import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  expectInvalidPath as expectInvalid,
  expectInvalidPathAsync as expectRunInvalid,
} from '@tests/support/desktop-ops';
import {
  cleanupLauncherTemps,
  makeUninstallFixture,
  tempDir,
} from '@tests/support/desktop-uninstall';
import { makeFakeApp } from '@tests/support/launcher';

import {
  inspectUninstall,
  runUninstall,
  validateUninstallTarget,
} from '../../scripts/desktop-uninstall.mjs';
import { ARCHIVE_LAUNCHER_FILES } from '../../scripts/release/archive-docs.mjs';

/**
 * ─── LANDMARK: DESKTOP UNINSTALL SAFETY ────────────────────────────────────
 * Запреты удаления (root/системные/Program Files/Windows/home/Desktop/
 * OneDrive/UNC/относительные/app/предок app/пересечения), portable
 * appDir/data как единственное исключение внутри app, финальный бэкап в
 * Documents/Desktop/OneDrive и отказ для app/data/удаляемых backups/файла.
 * Во всех отказах данные и бэкапы остаются на месте.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-uninstall: validateUninstallTarget (чистые пути)', () => {
  it('Linux: допустимые каталоги, portable appDir/data; root/system/home/Desktop/OneDrive/app/предок/cwd отвергаются', () => {
    const root = tempDir('dcs uninstall paths-');
    const appDir = path.join(root, 'app');
    const home = path.join(root, 'home');
    const cwd = path.join(root, 'cwd');
    const base = {
      platform: 'linux' as const,
      env: { OneDrive: path.join(home, 'OneDrive') },
      homedir: home,
      appDir,
      invocationCwd: cwd,
    };
    expect(
      validateUninstallTarget(path.join(root, 'источник данные', 'data'), base),
    ).toBe(path.join(root, 'источник данные', 'data'));
    expect(validateUninstallTarget(path.join(appDir, 'data'), base)).toBe(
      path.join(appDir, 'data'),
    );
    expect(
      validateUninstallTarget(path.join(home, 'Documents', 'DCS'), base),
    ).toBe(path.join(home, 'Documents', 'DCS'));
    const invalid: Array<[string, RegExp]> = [
      ['относительный', /абсолютным/],
      ['\\\\server\\share\\data', /UNC/],
      ['/', /корень/],
      ['/etc/dcs', /системный/],
      ['/usr/local/dcs', /системный/],
      ['/tmp', /системный/],
      ['/home', /системный/],
      [home, /домашний/],
      [path.join(home, 'Desktop', 'DCS'), /OneDrive|Desktop/],
      [path.join(home, 'OneDrive', 'DCS'), /OneDrive/],
      [path.join(home, 'Рабочий стол', 'DCS'), /OneDrive|Desktop/],
      [appDir, /папку приложения/],
      [root, /папку приложения/],
      [path.join(appDir, 'other'), /portable/],
      [path.join(appDir, 'data', 'sub'), /portable/],
      [cwd, /рабочий каталог/],
    ];
    for (const [target, pattern] of invalid) {
      expectInvalid(() => validateUninstallTarget(target, base), pattern);
    }
  });

  it('Windows: D:\\ с кириллицей и AppData допустимы, системные/OneDrive/UNC/относительные — нет', () => {
    const win = {
      platform: 'win32' as const,
      env: {
        SystemDrive: 'C:',
        SystemRoot: 'C:\\Windows',
        ProgramFiles: 'C:\\Program Files',
        'ProgramFiles(x86)': 'C:\\Program Files (x86)',
        ProgramData: 'C:\\ProgramData',
        OneDrive: 'C:\\Users\\Иван\\OneDrive',
      },
      homedir: 'C:\\Users\\Иван',
      appDir: 'C:\\Apps\\dcs',
      invocationCwd: 'C:\\Apps\\dcs',
    };
    for (const valid of [
      'D:\\DCS перенос\\data',
      'C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\data',
      'C:\\Apps\\dcs\\data',
    ]) {
      expect(validateUninstallTarget(valid, win)).toBe(valid);
    }
    const invalid: Array<[string, RegExp]> = [
      ['DCS\\data', /абсолютным/],
      ['\\\\server\\share\\data', /UNC/],
      ['D:\\', /корень/],
      ['C:\\', /корень/],
      ['C:\\Windows\\DCS', /системный/],
      ['C:\\Program Files\\DCS', /системный/],
      ['C:\\Program Files (x86)\\DCS', /системный/],
      ['C:\\ProgramData\\DCS', /системный/],
      ['C:\\Users', /системный/],
      ['C:\\Users\\Иван', /домашний/],
      ['C:\\Users\\Иван\\Desktop\\DCS', /OneDrive|Desktop/],
      ['C:\\Users\\Иван\\OneDrive\\DCS', /OneDrive/],
      ['C:\\Users\\Иван\\Рабочий стол\\DCS', /OneDrive|Desktop/],
      ['C:\\Apps\\dcs', /папку приложения/],
      ['C:\\Apps', /папку приложения/],
      ['C:\\Apps\\dcs\\other', /portable/],
    ];
    for (const [target, pattern] of invalid) {
      expectInvalid(() => validateUninstallTarget(target, win), pattern);
    }
  });
});

describe('desktop-uninstall: небезопасные цели в execute/inspect', () => {
  it('appDir, предок app, home, Desktop, OneDrive: invalid_path, ничего не удалено', async () => {
    const home = (f: ReturnType<typeof makeUninstallFixture>) =>
      path.join(f.root, 'home');
    const cases: Array<{
      label: string;
      target: (f: ReturnType<typeof makeUninstallFixture>) => string;
      homeDir?: (f: ReturnType<typeof makeUninstallFixture>) => string;
      pattern: RegExp;
    }> = [
      {
        label: 'appDir',
        target: (f) => f.appDir,
        pattern: /папку приложения/,
      },
      {
        label: 'предок appDir',
        target: (f) => f.root,
        pattern: /внутри каталога данных|папку приложения/,
      },
      {
        label: 'домашний каталог',
        target: (f) => home(f),
        homeDir: (f) => home(f),
        pattern: /домашний/,
      },
      {
        label: 'Desktop',
        target: (f) => path.join(home(f), 'Desktop', 'DCS'),
        homeDir: (f) => home(f),
        pattern: /OneDrive|Desktop/,
      },
      {
        label: 'OneDrive',
        target: (f) => path.join(home(f), 'OneDrive', 'DCS'),
        homeDir: (f) => home(f),
        pattern: /OneDrive/,
      },
    ];
    for (const entry of cases) {
      const f = makeUninstallFixture({ label: `unsafe-${entry.label}` });
      const target = entry.target(f);
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'marker.txt'), 'marker');
      f.fillBackup();
      const homedir = entry.homeDir ? entry.homeDir(f) : f.root;
      f.writeSettings({ dataDir: target, backupDir: f.backupDir });
      const overrides = {
        homedir,
        removePath: () => {
          throw new Error('removePath не должен вызываться при отказе');
        },
      };
      expectInvalid(
        () => inspectUninstall(f.options(overrides)),
        entry.pattern,
      );
      const error = await expectRunInvalid(
        () => runUninstall({ ...f.options(overrides), deleteData: true }),
        entry.pattern,
      );
      expect(error.code, entry.label).toBe('invalid_path');
      expect(fs.existsSync(path.join(target, 'marker.txt')), entry.label).toBe(
        true,
      );
      expect(
        fs.existsSync(
          path.join(f.backupDir, 'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz'),
        ),
      ).toBe(true);
    }
  });

  it('пересечение data/backups и backup внутри data: invalid_path, данные целы', async () => {
    const overlap = makeUninstallFixture({ label: 'overlap' });
    const base = path.join(overlap.root, 'область');
    const dataDir = path.join(base, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'marker.txt'), 'marker');
    overlap.writeSettings({ dataDir, backupDir: base });
    expectInvalid(() => inspectUninstall(overlap.options()), /пересека/);
    await expectRunInvalid(
      () => runUninstall({ ...overlap.options(), deleteData: true }),
      /пересека/,
    );
    expect(fs.existsSync(path.join(dataDir, 'marker.txt'))).toBe(true);
    expect(fs.existsSync(base)).toBe(true);

    const nested = makeUninstallFixture({ label: 'nested' });
    nested.fillData();
    nested.writeSettings({
      dataDir: nested.dataDir,
      backupDir: path.join(nested.dataDir, 'backups'),
    });
    await expectRunInvalid(
      () => runUninstall({ ...nested.options(), deleteData: true }),
      /внутри каталога данных/,
    );
    expect(
      fs.existsSync(path.join(nested.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });

  it('битый/неподдерживаемый desktop.json: invalid_path, удаление отменено, данные целы', async () => {
    const f = makeUninstallFixture({ label: 'corrupt' });
    f.fillData();
    f.fillBackup();
    f.writeRawSettings('{не json');
    expectInvalid(() => inspectUninstall(f.options()), /повреждён/);
    await expectRunInvalid(
      () => runUninstall({ ...f.options(), deleteData: true }),
      /повреждён/,
    );
    expect(fs.readFileSync(f.settingsFile, 'utf8')).toBe('{не json');
    expect(
      fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);

    f.writeRawSettings(JSON.stringify({ version: 99, dataDir: f.dataDir }));
    await expectRunInvalid(
      () => runUninstall({ ...f.options(), deleteData: true }),
      /не прошёл проверку/,
    );
    expect(
      fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });
});

describe('desktop-uninstall: финальный бэкап — каталог назначения', () => {
  it('appDir, dataDir, удаляемый backupDir, root/system/файл/симлинк/относительный отвергаются до удаления', async () => {
    const f = makeUninstallFixture({ label: 'final-invalid' });
    f.fillData();
    f.fillBackup();
    const filePath = path.join(f.root, 'not-a-dir');
    fs.writeFileSync(filePath, 'file');
    const linkPath = path.join(f.root, 'link-final');
    fs.mkdirSync(path.join(f.root, 'Documents-ok'), { recursive: true });
    fs.symlinkSync(path.join(f.root, 'Documents-ok'), linkPath);
    const cases: Array<[string, string, RegExp]> = [
      ['относительный', 'final-relative', /абсолютным/],
      ['корень', '/', /корень/],
      ['системный', '/etc/dcs-final', /системный/],
      ['appDir', f.appDir, /папки приложения/],
      ['внутри appDir', path.join(f.appDir, 'final'), /папки приложения/],
      ['dataDir', f.dataDir, /каталога данных/],
      ['внутри dataDir', path.join(f.dataDir, 'final'), /каталога данных/],
      ['удаляемый backupDir', f.backupDir, /удаляемого каталога бэкапов/],
      [
        'внутри backupDir',
        path.join(f.backupDir, 'final'),
        /удаляемого каталога бэкапов/,
      ],
      ['существующий файл', filePath, /не является каталогом/],
      ['симлинк', linkPath, /не является каталогом/],
    ];
    for (const [label, finalBackupDir, pattern] of cases) {
      const error = await expectRunInvalid(
        () =>
          runUninstall({
            ...f.options(),
            deleteData: true,
            deleteBackups: true,
            finalBackupDir,
          }),
        pattern,
      );
      expect(error.code, label).toBe('invalid_path');
    }
    expect(
      fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
    expect(fs.existsSync(path.join(f.appDir, 'ops', 'dcs-backup.mjs'))).toBe(
      true,
    );
  });

  it('Documents/Desktop/OneDrive как папка финального бэкапа разрешены', async () => {
    for (const where of ['Documents', 'Desktop', 'OneDrive'] as const) {
      const f = makeUninstallFixture({ label: `final-${where}` });
      f.fillData();
      f.fillBackup();
      const finalDir = path.join(f.root, 'home', where, 'DCS final');
      const result = await runUninstall({
        ...f.options({ homedir: path.join(f.root, 'home') }),
        deleteData: true,
        deleteBackups: true,
        finalBackupDir: finalDir,
      });
      expect(result.ok, where).toBe(true);
      expect(fs.existsSync(result.finalBackup!.path), where).toBe(true);
      expect(path.dirname(result.finalBackup!.path), where).toBe(finalDir);
      expect(fs.existsSync(f.dataDir), where).toBe(false);
    }
  });
});

describe('desktop-uninstall: архивный комплект', () => {
  it('desktop-uninstall.mjs входит в ARCHIVE_LAUNCHER_FILES и копируется makeFakeApp', () => {
    expect(ARCHIVE_LAUNCHER_FILES).toContain('desktop-uninstall.mjs');
    const { appDir } = makeFakeApp('dcs uninstall archive-');
    expect(fs.existsSync(path.join(appDir, 'desktop-uninstall.mjs'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(appDir, 'desktop-ops.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(appDir, 'desktop-settings.mjs'))).toBe(true);
  });
});
