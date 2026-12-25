import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  makeUninstallFixture,
} from '@tests/support/desktop-uninstall';

/**
 * ─── LANDMARK: DESKTOP UNINSTALL CLI ───────────────────────────────────────
 * Контракт `dcs-tray.exe --uninstall-data` → `desktop-uninstall.mjs`: stdout —
 * ровно одна JSON-строка, код 0/1; без delete-флагов ничего не удаляется
 * (inspect), `--inspect` несовместим с удалением, ошибки — `{ok:false,error}`.
 * Модуль запускается из appDir (раскладка архива), как это делает C++/l2.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-uninstall: CLI — inspect и keep по умолчанию', () => {
  it('--inspect: одна JSON-строка, exit 0, цели и флаги; ничего не удалено', () => {
    const f = makeUninstallFixture({ label: 'cli-inspect', portable: true });
    f.fillData();
    f.fillBackup();
    const result = f.runCli([
      '--inspect',
      '--app-dir',
      f.appDir,
      '--settings',
      f.settingsFile,
    ]);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.lines).toHaveLength(1);
    expect(result.json).toMatchObject({
      ok: true,
      appDir: f.appDir,
      hasData: true,
      hasBackups: true,
    });
    expect(
      result.json!.dataDirs.map((entry: { path: string }) => entry.path),
    ).toEqual([f.dataDir, f.portableDataDir]);
    expect(
      result.json!.backupDirs.map((entry: { path: string }) => entry.path),
    ).toEqual([f.backupDir]);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('без delete-флагов (keep по умолчанию): JSON inspect, ничего не удаляется; --flag=value работает', () => {
    const f = makeUninstallFixture({ label: 'cli-keep' });
    f.fillData();
    f.fillBackup();
    const result = f.runCli([
      `--app-dir=${f.appDir}`,
      `--settings=${f.settingsFile}`,
    ]);
    expect(result.status).toBe(0);
    expect(result.lines).toHaveLength(1);
    expect(result.json).toMatchObject({
      ok: true,
      hasData: true,
      hasBackups: true,
    });
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('desktop.json по умолчанию (XDG_CONFIG_HOME) читается без --settings', () => {
    const f = makeUninstallFixture({ label: 'cli-default-settings' });
    f.fillData();
    f.fillBackup();
    const result = f.runCli(['--inspect', '--app-dir', f.appDir]);
    expect(result.status).toBe(0);
    expect(result.json).toMatchObject({
      ok: true,
      hasData: true,
      hasBackups: true,
    });
    expect(result.json!.dataDirs[0].path).toBe(f.dataDir);
  });

  it('относительный --settings разрешается от рабочего каталога', () => {
    const f = makeUninstallFixture({ label: 'cli-relative-settings' });
    f.fillBackup();
    const relative = path.relative(f.root, f.settingsFile);
    const result = f.runCli([
      '--inspect',
      '--app-dir',
      f.appDir,
      '--settings',
      relative,
    ]);
    expect(result.status).toBe(0);
    expect(result.json).toMatchObject({ ok: true, hasBackups: true });
  });
});

describe('desktop-uninstall: CLI — удаление и финальный бэкап', () => {
  it('--delete-data: exit 0, JSON с удалённым/оставшимся; бэкапы целы', () => {
    const f = makeUninstallFixture({ label: 'cli-delete-data' });
    f.fillData();
    f.fillBackup();
    const result = f.runCli([
      '--app-dir',
      f.appDir,
      '--settings',
      f.settingsFile,
      '--delete-data',
    ]);
    expect(result.status).toBe(0);
    expect(result.lines).toHaveLength(1);
    expect(result.json).toMatchObject({
      ok: true,
      deletedData: [f.dataDir],
      keptBackups: [f.backupDir],
    });
    expect(result.json!.deletedBackups).toEqual([]);
    expect(result.json!.finalBackup).toBeNull();
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('--delete-backups без --settings и с финальным бэкапом: data целы, архив создан', () => {
    const f = makeUninstallFixture({ label: 'cli-backups' });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents');
    const result = f.runCli([
      '--app-dir',
      f.appDir,
      '--delete-backups',
      '--final-backup-dir',
      finalDir,
    ]);
    expect(result.status).toBe(0);
    expect(result.json).toMatchObject({
      ok: true,
      deletedData: [],
      deletedBackups: [f.backupDir],
      keptData: [f.dataDir],
      keptBackups: [],
    });
    expect(result.json!.finalBackup.path).toMatch(/dcs-backup-.*\.tar\.gz$/);
    expect(fs.existsSync(result.json!.finalBackup.path)).toBe(true);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(false);
  });
});

describe('desktop-uninstall: CLI — ошибки и exit 1', () => {
  it('ошибки аргументов: bad_request, одна JSON-строка, exit 1, ничего не удалено', () => {
    const f = makeUninstallFixture({ label: 'cli-args' });
    f.fillData();
    f.fillBackup();
    const badArgs: string[][] = [
      ['--inspect'],
      ['--app-dir'],
      [
        '--app-dir',
        f.appDir,
        '--settings',
        f.settingsFile,
        '--inspect',
        '--delete-data',
      ],
      [
        '--app-dir',
        f.appDir,
        '--settings',
        f.settingsFile,
        '--final-backup-dir',
        f.finalDir('Documents'),
      ],
      ['--app-dir', f.appDir, '--settings', f.settingsFile, '--unknown-flag'],
    ];
    for (const args of badArgs) {
      const result = f.runCli(args);
      expect(result.status, args.join(' ')).toBe(1);
      expect(result.lines, args.join(' ')).toHaveLength(1);
      expect(result.json, args.join(' ')).toMatchObject({
        ok: false,
        error: { code: 'bad_request' },
      });
      expect(typeof result.json!.error.message).toBe('string');
    }
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('небезопасный путь: invalid_path, exit 1, данные и бэкапы целы', () => {
    const f = makeUninstallFixture({ label: 'cli-unsafe' });
    fs.writeFileSync(path.join(f.appDir, 'marker.txt'), 'marker');
    f.fillBackup();
    f.writeSettings({ dataDir: f.appDir, backupDir: f.backupDir });
    const result = f.runCli([
      '--app-dir',
      f.appDir,
      '--settings',
      f.settingsFile,
      '--delete-data',
    ]);
    expect(result.status).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.json).toMatchObject({
      ok: false,
      error: { code: 'invalid_path' },
    });
    expect(result.json!.error.message).toMatch(/папку приложения/);
    expect(fs.existsSync(path.join(f.appDir, 'marker.txt'))).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('ошибка финального бэкапа: backup_failed, exit 1, ничего не удалено', () => {
    const f = makeUninstallFixture({ label: 'cli-backup-fail' });
    f.fillData();
    f.fillBackup();
    f.removeBackupScript();
    const result = f.runCli([
      '--app-dir',
      f.appDir,
      '--settings',
      f.settingsFile,
      '--delete-data',
      '--delete-backups',
      '--final-backup-dir',
      f.finalDir('Documents'),
    ]);
    expect(result.status).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.json).toMatchObject({
      ok: false,
      error: { code: 'backup_failed' },
    });
    expect(result.json!.error.message).toMatch(/не удалены/);
    expect(
      fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(f.backupDir, 'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz'),
      ),
    ).toBe(true);
  });
});
