import crypto from 'node:crypto';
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
 * ─── LANDMARK: LAUNCHER BACKUP HELPERS ─────────────────────────────────────
 * Каталог бэкапов вне data-dir, поиск `ops/dcs-backup.mjs`, имена и
 * сортировка архивов, sidecar SHA-256, безопасность путей tar и путь
 * `.before-restore-*`. Восстановление — в `launcher-restore.test.ts`.
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

const sha256 = (file: string): string =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

describe('launcher: бэкап (помощники)', () => {
  it('resolveBackupDir: <data-dir>/../backups, DCS_BACKUP_DIR главнее, внутри data-dir — ошибка', () => {
    expect(
      launcher.resolveBackupDir({
        dataDir: '/var/lib/dcs/data',
        env: {},
        invocationCwd: '/work',
      }),
    ).toBe('/var/lib/dcs/backups');
    expect(
      launcher.resolveBackupDir({
        dataDir: '/var/lib/dcs/data',
        env: { DCS_BACKUP_DIR: './backups-offsite' },
        invocationCwd: '/work',
      }),
    ).toBe('/work/backups-offsite');
    expect(() =>
      launcher.resolveBackupDir({
        dataDir: '/var/lib/dcs/data',
        env: { DCS_BACKUP_DIR: '/var/lib/dcs/data/backups' },
        invocationCwd: '/work',
      }),
    ).toThrow(/не должен лежать внутри каталога данных/);
  });

  it('findBackupScript: ops/ в архиве, scripts/ в чекауте, иначе null', () => {
    const ops = path.join('/app', 'ops', 'dcs-backup.mjs');
    const repo = path.join('/app', 'scripts', 'dcs-backup.mjs');
    expect(
      launcher.findBackupScript(
        '/app',
        (file) => file === ops || file === repo,
      ),
    ).toBe(ops);
    expect(launcher.findBackupScript('/app', (file) => file === repo)).toBe(
      repo,
    );
    expect(launcher.findBackupScript('/app', () => false)).toBeNull();
    expect(
      launcher.buildBackupArgs({ dataDir: '/data', backupDir: '/backups' }),
    ).toEqual(['--data-dir', '/data', '--out', '/backups']);
  });

  it('selectBackupArchives: только dcs-backup-*.tar.gz, новые первыми', () => {
    expect(
      launcher.isBackupArchiveName(
        'dcs-backup-2026-12-15T10-00-00-000Z.tar.gz',
      ),
    ).toBe(true);
    expect(launcher.isBackupArchiveName('notes.txt')).toBe(false);
    expect(launcher.isBackupArchiveName('dcs-backup-2026.zip')).toBe(false);
    expect(
      launcher.selectBackupArchives([
        'dcs-backup-2026-12-14T00-00-00-000Z.tar.gz',
        'foreign.tar.gz',
        'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz',
      ]),
    ).toEqual([
      'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz',
      'dcs-backup-2026-12-14T00-00-00-000Z.tar.gz',
    ]);
    expect(launcher.formatBytes(512)).toBe('512 Б');
    expect(launcher.formatBytes(1024)).toBe('1.00 КБ');
  });

  it('listBackupArchives: сортировка, размеры, отсутствие каталога — пустой список', () => {
    const dir = tempDir();
    fs.writeFileSync(
      path.join(dir, 'dcs-backup-2026-12-14T00-00-00-000Z.tar.gz'),
      'old',
    );
    fs.writeFileSync(
      path.join(dir, 'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz'),
      'newer',
    );
    fs.writeFileSync(path.join(dir, 'readme.txt'), 'x');
    fs.mkdirSync(path.join(dir, 'dcs-backup-dir.tar.gz'));
    const backups = launcher.listBackupArchives(dir);
    expect(backups.map((item) => item.name)).toEqual([
      'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz',
      'dcs-backup-2026-12-14T00-00-00-000Z.tar.gz',
    ]);
    expect(backups[0].size).toBe(5);
    expect(backups[0].path).toBe(
      path.join(dir, 'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz'),
    );
    expect(launcher.listBackupArchives(path.join(dir, 'missing'))).toEqual([]);
  });

  it('parseSha256Sidecar и verifyArchiveChecksum: ok, mismatch, missing, invalid', () => {
    const hash = 'a'.repeat(64);
    expect(launcher.parseSha256Sidecar(`${hash}  backup.tar.gz\n`)).toEqual({
      hash,
      fileName: 'backup.tar.gz',
    });
    expect(launcher.parseSha256Sidecar(`${hash} *backup.tar.gz`)).toEqual({
      hash,
      fileName: 'backup.tar.gz',
    });
    expect(launcher.parseSha256Sidecar(hash)).toEqual({
      hash,
      fileName: null,
    });
    expect(launcher.parseSha256Sidecar('not-a-hash  x')).toBeNull();

    const dir = tempDir();
    const archive = path.join(dir, 'dcs-backup-test.tar.gz');
    fs.writeFileSync(archive, 'payload');
    const actual = sha256(archive);
    expect(launcher.sha256File(archive)).toBe(actual);
    fs.writeFileSync(
      `${archive}.sha256`,
      `${actual}  ${path.basename(archive)}\n`,
    );
    expect(launcher.verifyArchiveChecksum(archive).status).toBe('ok');
    fs.writeFileSync(
      `${archive}.sha256`,
      `${'0'.repeat(64)}  ${path.basename(archive)}\n`,
    );
    expect(launcher.verifyArchiveChecksum(archive)).toMatchObject({
      status: 'mismatch',
      expected: '0'.repeat(64),
      actual,
    });
    fs.writeFileSync(`${archive}.sha256`, 'garbage\n');
    expect(launcher.verifyArchiveChecksum(archive).status).toBe('invalid');
    fs.rmSync(`${archive}.sha256`);
    expect(launcher.verifyArchiveChecksum(archive).status).toBe('missing');
  });

  it('isSafeTarEntry/validateTarListing: отклоняют абсолютные пути, .. и диск Windows', () => {
    for (const safe of [
      './',
      './users/u1.json',
      'users/u1.json',
      './a b/файл.json',
    ]) {
      expect(launcher.isSafeTarEntry(safe), safe).toBe(true);
    }
    for (const unsafe of [
      '../evil',
      './a/../../evil',
      '/etc/passwd',
      '\\\\server\\share',
      'C:\\evil',
      'C:evil',
      '',
    ]) {
      expect(launcher.isSafeTarEntry(unsafe), unsafe).toBe(false);
    }
    const ok = launcher.validateTarListing('./\n./users/a.json\n');
    expect(ok.ok).toBe(true);
    expect(ok.entries).toHaveLength(2);
    const bad = launcher.validateTarListing('./a.json\n../evil\n');
    expect(bad.ok).toBe(false);
    expect(bad.unsafe).toEqual(['../evil']);
    expect(launcher.validateTarListing('').ok).toBe(false);
  });

  it('buildBeforeRestorePath: UTC-метка, суффикс при коллизии, рядом с data-dir', () => {
    const now = new Date('2026-12-15T16:45:00.000Z');
    expect(
      launcher.buildBeforeRestorePath({
        dataDir: '/var/lib/dcs/data',
        now,
        exists: () => false,
      }),
    ).toBe('/var/lib/dcs/data.before-restore-20261215-164500');
    expect(
      launcher.buildBeforeRestorePath({
        dataDir: '/var/lib/dcs/data',
        now,
        exists: (file) => file.endsWith('20261215-164500'),
      }),
    ).toBe('/var/lib/dcs/data.before-restore-20261215-164500-2');
  });
});
