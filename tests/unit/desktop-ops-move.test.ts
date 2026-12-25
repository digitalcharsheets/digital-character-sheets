import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  APP_VERSION,
  cleanupLauncherTemps,
  makeOpsFixture,
  OLD_ARCHIVE_NAME,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { moveData } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS MOVE ────────────────────────────────────────────
 * Успешный перенос data-dir + backup-dir (этап 9): preflight, обязательный
 * пре-бэкап в текущий backupDir, копирование без транзитных записей, манифест
 * SHA-256, переключение desktop.json, health на новом пути и удаление старого.
 * Сервер и `dcs-backup` инжектируются: агент даёт свои callback-и, тест —
 * фейковый запуск скрипта. Пути содержат пробелы и кириллицу.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-ops: moveData — успешный перенос', () => {
  it('копирует data+backups, сверяет манифест, переключает desktop.json и удаляет старое', async () => {
    const f = makeOpsFixture();
    const result = await moveData(f.options());
    const preBackupSource = path.join(f.backupDir, PRE_BACKUP_NAME);
    expect(result).toMatchObject({
      dataDir: f.targetDataDir,
      backupDir: f.targetBackupDir,
      effectiveDataDir: f.targetDataDir,
      effectiveBackupDir: f.targetBackupDir,
      previousDataDir: f.dataDir,
      previousBackupDir: f.backupDir,
      restarted: true,
      state: 'running',
      cleanupPending: false,
      remainingOldPaths: [],
      preBackupPath: path.join(f.targetBackupDir, PRE_BACKUP_NAME),
      preBackupSourcePath: preBackupSource,
      journalFile: f.journalFile,
      warnings: [],
    });
    expect(result.preBackupSha256).toBe(
      crypto
        .createHash('sha256')
        .update('fake pre-backup archive')
        .digest('hex'),
    );

    // Старые каталоги удалены только после health.
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(f.isRunning()).toBe(true);
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);

    // Скрытые файлы и секреты сохранены, транзитные записи не скопированы.
    const target = f.targetDataDir;
    expect(fs.readFileSync(path.join(target, '.session-secret'), 'utf8')).toBe(
      'секрет',
    );
    expect(fs.statSync(path.join(target, '.session-secret')).mode & 0o777).toBe(
      0o600,
    );
    expect(fs.readFileSync(path.join(target, '.hidden-file'), 'utf8')).toBe(
      'hidden',
    );
    expect(fs.existsSync(path.join(target, 'empty'))).toBe(true);
    expect(fs.readFileSync(path.join(target, 'launcher.json'), 'utf8')).toBe(
      '{"port":3222}',
    );
    expect(
      fs.readFileSync(path.join(target, 'users', 'u1', 'user.json'), 'utf8'),
    ).toBe('{"login":"иван"}');
    for (const transient of [
      '.instance.lock',
      '.lock',
      '.data.lock',
      'x.tmp',
      'y.partial',
    ]) {
      expect(fs.existsSync(path.join(target, transient)), transient).toBe(
        false,
      );
    }

    // Бэкапы перенесены вместе с данными; пре-бэкап лежит в новом backupDir.
    expect(
      fs.readFileSync(path.join(f.targetBackupDir, OLD_ARCHIVE_NAME), 'utf8'),
    ).toBe('old archive');
    expect(
      fs.existsSync(path.join(f.targetBackupDir, `${PRE_BACKUP_NAME}.sha256`)),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(f.targetBackupDir, '.dcs-backup.lock')),
    ).toBe(false);
    expect(fs.existsSync(path.join(f.targetBackupDir, 'broken.partial'))).toBe(
      false,
    );

    // desktop.json: явные новые пути и effective-снимок; прочие поля сохранены.
    expect(f.readSettings()).toEqual(f.newSettings);

    // Журнал: done, полный манифест свёрнут, шаги и пре-бэкап записаны.
    const journal = f.readJournal();
    expect(journal.phase).toBe('done');
    expect(journal.manifest).toBeNull();
    expect(journal.error).toBeNull();
    expect(journal.manifestSummary.data).toMatchObject({
      fileCount: 6,
      dirCount: 5,
    });
    expect(journal.manifestSummary.backup).toMatchObject({ fileCount: 3 });
    expect(journal.backup).toMatchObject({
      sourcePath: preBackupSource,
      targetPath: path.join(f.targetBackupDir, PRE_BACKUP_NAME),
    });
    expect(journal.server).toMatchObject({
      wasRunning: true,
      finalState: 'running',
    });
    const stepNames = (journal.steps as Array<{ step: string }>).map(
      (step) => step.step,
    );
    for (const expected of [
      'preflight',
      'backup_verified',
      'verify',
      'switch',
      'health',
      'delete',
      'done',
    ]) {
      expect(stepNames, expected).toContain(expected);
    }
    expect(
      (journal.steps as Array<{ ok: boolean }>).every((step) => step.ok),
    ).toBe(true);

    // Пре-бэкап запускался в текущий backupDir до копирования.
    expect(f.spawnCalls).toHaveLength(1);
    expect(f.spawnCalls[0].command).toBe(process.execPath);
    expect(f.spawnCalls[0].args).toEqual([
      path.join(f.appDir, 'scripts', 'dcs-backup.mjs'),
      '--data-dir',
      f.dataDir,
      '--out',
      f.backupDir,
    ]);
  });

  it('wasRunning=false: сервер поднимается для health и останавливается, restarted=false', async () => {
    const f = makeOpsFixture({ wasRunning: false, label: 'stopped' });
    // Существующая пустая цель допустима (не только отсутствующая).
    fs.mkdirSync(f.targetDataDir, { recursive: true });
    fs.mkdirSync(f.targetBackupDir, { recursive: true });
    const result = await moveData(f.options());
    expect(result).toMatchObject({ restarted: false, state: 'stopped' });
    expect(f.lifecycle).toEqual(['start', 'health', 'stop']);
    expect(f.isRunning()).toBe(false);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    const journal = f.readJournal();
    expect(journal.phase).toBe('done');
    expect(journal.server).toMatchObject({
      wasRunning: false,
      finalState: 'stopped',
    });
    expect(f.readSettings().dataDir).toBe(f.targetDataDir);
  });

  it('разные диски (инъекция): data на D:, backups на E:, копирование идёт, а не rename', async () => {
    const f = makeOpsFixture({ label: 'volumes' });
    const targetBackupDir = path.join(f.root, 'другой том', 'backups');
    const inspected: string[] = [];
    const result = await moveData(
      f.options({
        targetBackupDir,
        inspectTargetVolume: (target: string) => {
          inspected.push(target);
          return {
            ok: true,
            kind: 'fixed',
            root: target.includes('другой том') ? 'E:\\' : 'D:\\',
          };
        },
        freeBytes: (target: string) =>
          target.includes('другой том') ? 10 * 1024 * 1024 : 20 * 1024 * 1024,
      }),
    );
    expect(result.backupDir).toBe(targetBackupDir);
    expect(inspected).toEqual([f.targetDataDir, targetBackupDir]);
    expect(fs.existsSync(path.join(targetBackupDir, PRE_BACKUP_NAME))).toBe(
      true,
    );
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(result.state).toBe('running');
    expect(result.preBackupPath).toBe(
      path.join(targetBackupDir, PRE_BACKUP_NAME),
    );
    expect(result.state).toBe('running');
    expect(APP_VERSION).toBe('0.60.0');
  });
});
