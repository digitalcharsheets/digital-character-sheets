import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  archiveListing,
  cleanupLauncherTemps,
  makeUninstallFixture,
} from '@tests/support/desktop-uninstall';

import {
  inspectUninstall,
  OpsError,
  runUninstall,
} from '../../scripts/desktop-uninstall.mjs';

/** LANDMARK: DESKTOP UNINSTALL — inspect, удаление выбранных целей, финальный бэкап до удаления. */

afterAll(cleanupLauncherTemps);

async function expectOpsError(run: () => Promise<unknown>): Promise<OpsError> {
  let caught: unknown = null;
  try {
    await run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(OpsError);
  return caught as OpsError;
}

const OLD_ARCHIVE = 'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz';

describe('desktop-uninstall: inspect', () => {
  it('кастомные dataDir/backupDir + portable appDir/data: пути, exists, bytes, флаги', () => {
    const f = makeUninstallFixture({ label: 'inspect', portable: true });
    f.fillData();
    f.fillBackup();
    const result = inspectUninstall(f.options());
    expect(result).toMatchObject({
      ok: true,
      appDir: f.appDir,
      hasData: true,
      hasBackups: true,
    });
    expect(result.dataDirs.map((entry) => entry.path)).toEqual([
      f.dataDir,
      f.portableDataDir,
    ]);
    expect(result.backupDirs.map((entry) => entry.path)).toEqual([f.backupDir]);
    expect(result.dataDirs[0]).toMatchObject({ path: f.dataDir, exists: true });
    expect(result.dataDirs[0].bytes).toBeGreaterThan(0);
    expect(result.dataDirs[1]).toMatchObject({
      path: f.portableDataDir,
      exists: true,
    });
    expect(result.backupDirs[0].bytes).toBeGreaterThan(0);
    // inspect ничего не удаляет.
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });

  it('без desktop.json: дефолтные пути из окружения + portable appDir/data', () => {
    const f = makeUninstallFixture({
      label: 'defaults',
      withSettings: false,
      portable: true,
    });
    f.fillData(f.defaultDataDir);
    f.fillBackup(f.defaultBackupDir);
    const result = inspectUninstall(f.options());
    expect(result.dataDirs.map((entry) => entry.path)).toEqual([
      f.defaultDataDir,
      f.portableDataDir,
    ]);
    expect(result.backupDirs.map((entry) => entry.path)).toEqual([
      f.defaultBackupDir,
    ]);
    expect(result).toMatchObject({ hasData: true, hasBackups: true });
  });

  it('нет данных/бэкапов: hasData/hasBackups=false, execute ничего не удаляет', async () => {
    const f = makeUninstallFixture({ label: 'absent', withSettings: false });
    const inspected = inspectUninstall(f.options());
    expect(inspected).toMatchObject({ hasData: false, hasBackups: false });
    expect(inspected.dataDirs).toEqual([
      { path: f.defaultDataDir, exists: false },
    ]);
    expect(inspected.backupDirs).toEqual([
      { path: f.defaultBackupDir, exists: false },
    ]);
    const result = await runUninstall({
      ...f.options(),
      deleteData: true,
      deleteBackups: true,
    });
    expect(result).toMatchObject({
      ok: true,
      finalBackup: null,
      finalBackups: [],
      deletedData: [],
      deletedBackups: [],
      keptData: [],
      keptBackups: [],
      warnings: [],
    });
  });
});

describe('desktop-uninstall: выбор целей удаления', () => {
  it('--delete-data: данные удалены, бэкапы и соседи (.before-restore-*, appDir) целы', async () => {
    const f = makeUninstallFixture({ label: 'data-only' });
    f.fillData();
    f.fillBackup();
    const beforeRestore = path.join(
      path.dirname(f.dataDir),
      'data.before-restore-20261225-000000',
    );
    fs.mkdirSync(beforeRestore, { recursive: true });
    fs.writeFileSync(path.join(beforeRestore, 'old.txt'), 'old');
    fs.writeFileSync(path.join(f.appDir, 'keep.txt'), 'keep');

    const result = await runUninstall({ ...f.options(), deleteData: true });
    expect(result).toMatchObject({
      ok: true,
      finalBackup: null,
      finalBackups: [],
      deletedData: [f.dataDir],
      deletedBackups: [],
      keptData: [],
      keptBackups: [f.backupDir],
      warnings: [],
    });
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(true);
    expect(fs.existsSync(path.join(f.backupDir, OLD_ARCHIVE))).toBe(true);
    // `.before-restore-*` — сосед, а не цель: не удаляется.
    expect(fs.existsSync(path.join(beforeRestore, 'old.txt'))).toBe(true);
    expect(fs.existsSync(path.join(f.appDir, 'keep.txt'))).toBe(true);
  });

  it('--delete-backups: бэкапы удалены, данные и portable appDir/data целы', async () => {
    const f = makeUninstallFixture({ label: 'backup-only', portable: true });
    f.fillData();
    f.fillBackup();
    const result = await runUninstall({ ...f.options(), deleteBackups: true });
    expect(result).toMatchObject({
      ok: true,
      finalBackup: null,
      finalBackups: [],
      deletedData: [],
      deletedBackups: [f.backupDir],
      keptData: [f.dataDir, f.portableDataDir],
      keptBackups: [],
    });
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(
      fs.existsSync(path.join(f.portableDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });

  it('--delete-data --delete-backups: удалены оба каталога', async () => {
    const f = makeUninstallFixture({ label: 'both' });
    f.fillData();
    f.fillBackup();
    const result = await runUninstall({
      ...f.options(),
      deleteData: true,
      deleteBackups: true,
    });
    expect(result).toMatchObject({
      deletedData: [f.dataDir],
      deletedBackups: [f.backupDir],
      keptData: [],
      keptBackups: [],
    });
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
  });

  it('portable appDir/data: удаляется вместе с effective data, но appDir/backups и прочее в app целы', async () => {
    const f = makeUninstallFixture({ label: 'portable', portable: true });
    f.fillData();
    f.fillBackup();
    fs.mkdirSync(path.join(f.appDir, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(f.appDir, 'backups', 'portable-old.bin'), 'x');
    fs.writeFileSync(path.join(f.appDir, 'keep.txt'), 'keep');
    const result = await runUninstall({ ...f.options(), deleteData: true });
    expect(result.deletedData).toEqual([f.dataDir, f.portableDataDir]);
    expect(result.keptBackups).toEqual([f.backupDir]);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.portableDataDir)).toBe(false);
    // appDir/backups не кандидат и не удаляется; appDir и его файлы целы.
    expect(
      fs.existsSync(path.join(f.appDir, 'backups', 'portable-old.bin')),
    ).toBe(true);
    expect(fs.existsSync(path.join(f.appDir, 'keep.txt'))).toBe(true);
    expect(fs.existsSync(f.appDir)).toBe(true);
  });
});

describe('desktop-uninstall: финальный бэкап', () => {
  it('создаётся до удаления: архив с данными, sidecar, старые архивы в папке не ротируются', async () => {
    const f = makeUninstallFixture({ label: 'final' });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents', 'DCS финал');
    fs.mkdirSync(finalDir, { recursive: true });
    for (let i = 1; i <= 8; i += 1) {
      fs.writeFileSync(
        path.join(finalDir, `dcs-backup-2020-01-0${i}T00-00-00-000Z.tar.gz`),
        `old-${i}`,
      );
    }
    const result = await runUninstall({
      ...f.options(),
      deleteData: true,
      deleteBackups: true,
      finalBackupDir: finalDir,
    });
    expect(result.finalBackups).toHaveLength(1);
    expect(result.finalBackups[0]).toMatchObject({ dataDir: f.dataDir });
    expect(result.finalBackup).toEqual({
      path: result.finalBackups[0].path,
      sha256: result.finalBackups[0].sha256,
      entries: result.finalBackups[0].entries,
    });
    const archive = result.finalBackup!.path;
    expect(path.dirname(archive)).toBe(finalDir);
    expect(path.basename(archive)).toMatch(/^dcs-backup-.*\.tar\.gz$/);
    expect(result.finalBackup!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.finalBackup!.entries).toBeGreaterThan(0);
    expect(fs.existsSync(archive)).toBe(true);
    const sidecar = fs.readFileSync(`${archive}.sha256`, 'utf8');
    expect(sidecar).toContain(result.finalBackup!.sha256);
    expect(sidecar).toContain(path.basename(archive));
    // Содержимое архива: данные и секреты на месте.
    const tar = archiveListing(archive);
    expect(tar.status).toBe(0);
    expect(tar.listing).toContain('users/u1/user.json');
    expect(tar.listing).toContain('.session-secret');
    // Ротация в пользовательской папке отключена: старые архивы целы.
    const old = fs
      .readdirSync(finalDir)
      .filter((name) => name.startsWith('dcs-backup-2020-'));
    expect(old).toHaveLength(8);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(result.deletedData).toEqual([f.dataDir]);
    expect(result.deletedBackups).toEqual([f.backupDir]);
  });

  it('два существующих data-каталога (effective + portable): два архива, основной — effective', async () => {
    const f = makeUninstallFixture({ label: 'final-two', portable: true });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents');
    const result = await runUninstall({
      ...f.options(),
      deleteData: true,
      deleteBackups: true,
      finalBackupDir: finalDir,
    });
    expect(result.finalBackups.map((entry) => entry.dataDir)).toEqual([
      f.dataDir,
      f.portableDataDir,
    ]);
    expect(result.finalBackup?.path).toBe(result.finalBackups[0].path);
    expect(result.finalBackups[0].path).not.toBe(result.finalBackups[1].path);
    expect(fs.existsSync(result.finalBackups[0].path)).toBe(true);
    expect(fs.existsSync(result.finalBackups[1].path)).toBe(true);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/2 каталогов данных/);
    expect(result.deletedData).toEqual([f.dataDir, f.portableDataDir]);
  });

  it('финальный бэкап при удалении только бэкапов: данные остаются, архив создан', async () => {
    const f = makeUninstallFixture({ label: 'final-backup-only' });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents');
    const result = await runUninstall({
      ...f.options(),
      deleteBackups: true,
      finalBackupDir: finalDir,
    });
    expect(result.finalBackup).not.toBeNull();
    expect(fs.existsSync(result.finalBackup!.path)).toBe(true);
    expect(result.deletedBackups).toEqual([f.backupDir]);
    expect(result.deletedData).toEqual([]);
    expect(result.keptData).toEqual([f.dataDir]);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(false);
  });

  it('ошибка финального бэкапа: backup_failed, ничего не удалено', async () => {
    const f = makeUninstallFixture({ label: 'backup-fail' });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents');
    f.removeBackupScript();
    let removed = 0;
    const error = await expectOpsError(() =>
      runUninstall({
        ...f.options({
          removePath: (target: string) => {
            removed += 1;
            fs.rmSync(target, { recursive: true, force: true });
          },
        }),
        deleteData: true,
        deleteBackups: true,
        finalBackupDir: finalDir,
      }),
    );
    expect(error.code).toBe('backup_failed');
    expect(error.message).toMatch(/не удалены/);
    expect(removed).toBe(0);
    expect(
      fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(fs.existsSync(path.join(f.backupDir, OLD_ARCHIVE))).toBe(true);
  });

  it('ошибка финального бэкапа при инъекции: до удаления не доходит', async () => {
    const f = makeUninstallFixture({ label: 'backup-inject' });
    f.fillData();
    f.fillBackup();
    let removed = 0;
    let backups = 0;
    const error = await expectOpsError(() =>
      runUninstall({
        ...f.options({
          createBackupImpl: async () => {
            backups += 1;
            throw new Error('диск переполнен');
          },
          removePath: (target: string) => {
            removed += 1;
            fs.rmSync(target, { recursive: true, force: true });
          },
        }),
        deleteData: true,
        deleteBackups: true,
        finalBackupDir: f.finalDir('Documents'),
      }),
    );
    expect(error.code).toBe('backup_failed');
    expect(error.message).toMatch(/диск переполнен/);
    expect(error.details.dataDir).toBe(f.dataDir);
    expect(backups).toBe(1);
    expect(removed).toBe(0);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
  });
});

describe('desktop-uninstall: частичное удаление', () => {
  it('ошибка удаления бэкапов: delete_failed с остатками и уже удалённым, финальный архив цел', async () => {
    const f = makeUninstallFixture({ label: 'partial' });
    f.fillData();
    f.fillBackup();
    const finalDir = f.finalDir('Documents');
    const error = await expectOpsError(() =>
      runUninstall({
        ...f.options({
          removePath: (target: string) => {
            if (target === f.backupDir) {
              fs.rmSync(path.join(target, OLD_ARCHIVE), { force: true });
              throw Object.assign(new Error('EBUSY: файл занят'), {
                code: 'EBUSY',
              });
            }
            fs.rmSync(target, { recursive: true, force: true });
          },
        }),
        deleteData: true,
        deleteBackups: true,
        finalBackupDir: finalDir,
      }),
    );
    expect(error.code).toBe('delete_failed');
    expect(error.details).toMatchObject({
      deletedData: [f.dataDir],
      deletedBackups: [],
      remainingData: [],
      remainingBackups: [f.backupDir],
    });
    const errors = error.details.errors as Array<{ message: string }>;
    expect(errors[0].message).toMatch(/EBUSY/);
    // Данные удалены, старый backup остался (частично), финальный архив на месте.
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(true);
    expect(
      fs.readdirSync(finalDir).filter((name) => name.endsWith('.tar.gz')),
    ).toHaveLength(1);
  });
});
