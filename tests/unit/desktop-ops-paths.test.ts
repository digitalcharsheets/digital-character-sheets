import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { cleanupLauncherTemps, tempDir } from '@tests/support/desktop-ops';

import {
  collectManifest,
  compareManifests,
  isTransientEntry,
  OpsError,
  validateMovePaths,
} from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS PATHS ───────────────────────────────────────────
 * Чистые проверки переноса до копирования: абсолютные локальные пути, цель не
 * корень/системный/рабочий каталог/внутри app, запрет OneDrive/Desktop/UNC на
 * Windows, непересечение source/target, транзитные записи и манифест. Ошибки
 * ожидаются кодом `invalid_path`/`unsupported_entry` без обращения к серверу.
 */

afterAll(cleanupLauncherTemps);

function expectInvalid(run: () => unknown, pattern?: RegExp): OpsError {
  let caught: unknown = null;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(OpsError);
  const error = caught as OpsError;
  expect(error.code).toBe('invalid_path');
  if (pattern) expect(error.message).toMatch(pattern);
  return error;
}

function linuxRoot() {
  const root = tempDir();
  const appDir = path.join(root, 'app');
  fs.mkdirSync(appDir, { recursive: true });
  return {
    root,
    appDir,
    base: {
      platform: 'linux' as const,
      env: {},
      homedir: path.join(root, 'home'),
      appDir,
      invocationCwd: appDir,
      dataDir: path.join(root, 'src data', 'data'),
      backupDir: path.join(root, 'src data', 'backups'),
      targetDataDir: path.join(root, 'dst данные', 'data'),
      targetBackupDir: path.join(root, 'dst данные', 'backups'),
    },
  };
}

const WIN = {
  platform: 'win32' as const,
  env: {
    SystemDrive: 'C:',
    SystemRoot: 'C:\\Windows',
    ProgramFiles: 'C:\\Program Files',
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    ProgramData: 'C:\\ProgramData',
  },
  homedir: 'C:\\Users\\Иван',
  appDir: 'C:\\Apps\\dcs',
  invocationCwd: 'C:\\Apps\\dcs',
  dataDir: 'C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\data',
  backupDir: 'C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\backups',
  targetDataDir: 'D:\\DCS перенос\\data',
  targetBackupDir: 'D:\\DCS перенос\\backups',
};

describe('desktop-ops: validateMovePaths', () => {
  it('Linux: валидные пути нормализуются, относительные и совпадающие отвергаются', () => {
    const { base } = linuxRoot();
    expect(validateMovePaths(base)).toEqual({
      dataDir: path.resolve(base.dataDir),
      backupDir: path.resolve(base.backupDir),
      targetDataDir: path.resolve(base.targetDataDir),
      targetBackupDir: path.resolve(base.targetBackupDir),
    });
    expectInvalid(() =>
      validateMovePaths({ ...base, targetDataDir: 'относительный/путь' }),
    );
    expectInvalid(() => validateMovePaths({ ...base, backupDir: '' }));
    expectInvalid(
      () => validateMovePaths({ ...base, targetDataDir: base.dataDir }),
      /совпадать/,
    );
    expectInvalid(() =>
      validateMovePaths({
        ...base,
        targetDataDir: path.join(base.dataDir, 'вложенная'),
      }),
    );
    expectInvalid(() =>
      validateMovePaths({
        ...base,
        targetBackupDir: path.join(base.backupDir, 'вложенная'),
      }),
    );
    expectInvalid(() =>
      validateMovePaths({
        ...base,
        backupDir: path.join(base.dataDir, 'backups'),
      }),
    );
    expectInvalid(() =>
      validateMovePaths({
        ...base,
        targetBackupDir: base.targetDataDir,
      }),
    );
  });

  it('Linux: системные/рабочие/внутри app/корень отвергаются до ФС', () => {
    const { root, base } = linuxRoot();
    expectInvalid(() => validateMovePaths({ ...base, targetDataDir: '/' }));
    expectInvalid(() => validateMovePaths({ ...base, targetDataDir: '/tmp' }));
    expectInvalid(() =>
      validateMovePaths({ ...base, targetDataDir: '/etc/dcs' }),
    );
    expectInvalid(() =>
      validateMovePaths({ ...base, targetDataDir: '/usr/local/dcs' }),
    );
    expectInvalid(() =>
      validateMovePaths({
        ...base,
        targetDataDir: path.join(base.appDir, 'data'),
      }),
    );
    expectInvalid(() =>
      validateMovePaths({ ...base, targetDataDir: base.invocationCwd }),
    );
    expectInvalid(() =>
      validateMovePaths({ ...base, dataDir: path.join(base.appDir, 'data') }),
    );
    expectInvalid(() =>
      validateMovePaths({ ...base, dataDir: root, targetDataDir: '/tmp/x' }),
    );
    expectInvalid(
      () => validateMovePaths({ ...base, targetDataDir: root }),
      /содержать/,
    );
    // /var/lib/dcs, /opt/dcs и /tmp/<временный> — пользовательские каталоги.
    expect(
      validateMovePaths({
        ...base,
        targetDataDir: '/var/lib/dcs/data',
        targetBackupDir: '/var/lib/dcs/backups',
      }).targetDataDir,
    ).toBe('/var/lib/dcs/data');
    expect(
      validateMovePaths({
        ...base,
        targetDataDir: '/opt/dcs/data',
        targetBackupDir: '/opt/dcs/backups',
      }).targetDataDir,
    ).toBe('/opt/dcs/data');
  });

  it('Windows: D:\\ с пробелами/кириллицей допустим, C:\\Users\\...\\AppData — тоже', () => {
    expect(validateMovePaths(WIN)).toMatchObject({
      targetDataDir: 'D:\\DCS перенос\\data',
      targetBackupDir: 'D:\\DCS перенос\\backups',
    });
    expect(
      validateMovePaths({
        ...WIN,
        targetDataDir:
          'C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\newdata',
        targetBackupDir:
          'C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\newbackups',
      }).targetDataDir,
    ).toBe('C:\\Users\\Иван\\AppData\\Local\\DigitalCharsheets\\newdata');
    // Перенос из OneDrive наружу разрешён: цель ограничена, источник — нет.
    expect(
      validateMovePaths({
        ...WIN,
        dataDir: 'C:\\Users\\Иван\\OneDrive\\DCS\\data',
        backupDir: 'C:\\Users\\Иван\\OneDrive\\DCS\\backups',
      }).targetDataDir,
    ).toBe('D:\\DCS перенос\\data');
  });

  it('Windows: UNC, корень, системные, домашний, рабочий, app и синхронизируемые пути отвергаются', () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ targetDataDir: '\\\\server\\share\\data' }, /UNC/],
      [{ targetDataDir: 'DCS\\data' }, /абсолютным/],
      [{ targetDataDir: 'D:\\' }, /корнем/],
      [{ targetDataDir: 'C:\\' }, /корнем/],
      [{ targetDataDir: 'C:\\Windows\\DCS' }, /системным/],
      [{ targetDataDir: 'C:\\Program Files\\DCS\\data' }, /системным/],
      [{ targetDataDir: 'C:\\ProgramData\\DCS' }, /системным/],
      [{ targetDataDir: 'C:\\Users' }, /системным/],
      [{ targetDataDir: 'C:\\Users\\Иван' }, /системным/],
      [{ targetDataDir: 'C:\\Users\\Иван\\Desktop\\DCS' }, /OneDrive/],
      [{ targetDataDir: 'C:\\Users\\Иван\\Рабочий стол\\DCS' }, /OneDrive/],
      [{ targetDataDir: 'C:\\Users\\Иван\\OneDrive\\DCS' }, /OneDrive/],
      [
        { targetDataDir: 'C:\\Users\\Иван\\OneDrive - Contoso\\DCS' },
        /OneDrive/,
      ],
      [{ targetDataDir: 'C:\\Apps\\dcs\\data' }, /папки приложения/],
      [{ targetDataDir: 'C:\\Apps' }, /содержать папку приложения/],
      [{ targetDataDir: 'C:\\Apps\\dcs' }, /папки приложения/],
      [{ targetDataDir: WIN.dataDir }, /совпадать/],
      [{ targetBackupDir: 'D:\\DCS перенос\\data' }, /вложены/],
    ];
    for (const [patch, pattern] of cases) {
      expectInvalid(() => validateMovePaths({ ...WIN, ...patch }), pattern);
    }
  });
});

describe('desktop-ops: транзитные записи и манифест', () => {
  it('isTransientEntry: локи/partial/tmp исключаются, скрытые секреты остаются', () => {
    for (const name of [
      '.instance.lock',
      '.lock',
      '.dcs-backup.lock',
      'data.lock',
      'archive.tar.gz.partial',
      'launcher.json.123.tmp',
    ]) {
      expect(isTransientEntry(name), name).toBe(true);
    }
    for (const name of [
      '.session-secret',
      '.totp-key',
      '.initial-admin.txt',
      'launcher.json',
      'user.json',
      '.hidden',
      'history.jsonl',
    ]) {
      expect(isTransientEntry(name), name).toBe(false);
    }
  });

  it('collectManifest: относительные пути, размеры, SHA-256, каталоги; транзитные записи не входят', () => {
    const root = tempDir('dcs manifest ');
    fs.mkdirSync(path.join(root, 'users', 'u1', 'characters'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(root, '.hidden-dir'), { recursive: true });
    fs.mkdirSync(path.join(root, '.lock'), { recursive: true });
    fs.mkdirSync(path.join(root, 'empty'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'users', 'u1', 'user.json'),
      '{"login":"иван"}',
    );
    fs.writeFileSync(path.join(root, '.session-secret'), 'секрет');
    fs.writeFileSync(path.join(root, '.hidden-dir', 'note.txt'), 'note');
    fs.writeFileSync(path.join(root, '.instance.lock'), '{"pid":1}');
    fs.writeFileSync(path.join(root, '.lock', 'held'), 'lock');
    fs.writeFileSync(
      path.join(root, 'users', 'u1', 'characters', 'c1.json'),
      '{}',
    );
    fs.writeFileSync(path.join(root, 'x.tmp'), 'tmp');
    fs.writeFileSync(path.join(root, 'y.partial'), 'partial');
    const manifest = collectManifest(root);
    expect(manifest.dirs).toEqual([
      '.hidden-dir',
      'empty',
      'users',
      'users/u1',
      'users/u1/characters',
    ]);
    expect(manifest.files.map((entry) => entry.path)).toEqual([
      '.hidden-dir/note.txt',
      '.session-secret',
      'users/u1/characters/c1.json',
      'users/u1/user.json',
    ]);
    const secret = manifest.files.find(
      (entry) => entry.path === '.session-secret',
    );
    expect(secret?.sha256).toBe(
      crypto.createHash('sha256').update('секрет').digest('hex'),
    );
    expect(manifest.fileCount).toBe(4);
    expect(manifest.dirCount).toBe(5);
    expect(manifest.totalBytes).toBe(
      Buffer.byteLength('note') +
        Buffer.byteLength('секрет') +
        Buffer.byteLength('{}') +
        Buffer.byteLength('{"login":"иван"}'),
    );
    expect(manifest.files.some((entry) => entry.path.includes('.lock'))).toBe(
      false,
    );
  });

  it('compareManifests ловит пропажу, лишние файлы, размер и SHA-256', () => {
    const root = tempDir('dcs manifest ');
    fs.mkdirSync(path.join(root, 'users'), { recursive: true });
    fs.writeFileSync(path.join(root, 'users', 'u1.json'), 'old');
    fs.writeFileSync(path.join(root, 'size.json'), 'a');
    fs.writeFileSync(path.join(root, 'gone.json'), 'gone');
    fs.writeFileSync(path.join(root, 'extra.json'), 'extra');
    const expected = collectManifest(root);
    // Та же длина, другой контент — ловится только SHA-256.
    fs.writeFileSync(path.join(root, 'users', 'u1.json'), 'new');
    fs.writeFileSync(path.join(root, 'size.json'), 'longer');
    fs.rmSync(path.join(root, 'gone.json'));
    fs.rmSync(path.join(root, 'extra.json'));
    fs.writeFileSync(path.join(root, 'extra2.json'), 'extra2');
    const actual = collectManifest(root);
    const comparison = compareManifests(expected, actual);
    expect(comparison.ok).toBe(false);
    expect(comparison.differences.map((item) => item.type).sort()).toEqual([
      'extra_file',
      'hash_mismatch',
      'missing_file',
      'missing_file',
      'size_mismatch',
    ]);
    expect(compareManifests(expected, expected).ok).toBe(true);
  });

  it('collectManifest: символическая ссылка — unsupported_entry', () => {
    const root = tempDir('dcs manifest ');
    fs.writeFileSync(path.join(root, 'real.txt'), 'x');
    fs.symlinkSync('real.txt', path.join(root, 'link.txt'));
    let caught: OpsError | null = null;
    try {
      collectManifest(root);
    } catch (error) {
      caught = error as OpsError;
    }
    expect(caught?.code).toBe('unsupported_entry');
  });
});
