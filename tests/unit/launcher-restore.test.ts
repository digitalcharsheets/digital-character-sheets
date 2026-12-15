import { spawnSync } from 'node:child_process';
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
 * ─── LANDMARK: LAUNCHER RESTORE ────────────────────────────────────────────
 * `restoreBackup`: проверка sidecar и путей tar, перенос старого data-dir в
 * `.before-restore-*` без удаления, распаковка в чистый каталог, возврат
 * старого каталога при ошибке распаковки. Happy-path дополнительно
 * проверяется настоящим tar (если он есть в PATH).
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

const sha256 = (file: string): string =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tarProbe = spawnSync('tar', ['--version'], { encoding: 'utf8' });
const hasTar = !tarProbe.error && tarProbe.status === 0;
if (!hasTar) {
  console.warn(
    'launcher-restore.test.ts: tar недоступен — happy-path восстановления пропущен',
  );
}

describe('launcher: восстановление data-dir', () => {
  it('restoreBackup: старый каталог переносится, новый распаковывается, лок снимается', async () => {
    const root = tempDir();
    const dataDir = path.join(root, 'data');
    const archive = path.join(root, 'backups', 'dcs-backup-x.tar.gz');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(path.dirname(archive), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'old.txt'), 'old');
    fs.writeFileSync(archive, 'archive');
    const calls: string[] = [];
    const result = await launcher.restoreBackup({
      archivePath: archive,
      dataDir,
      exists: fs.existsSync,
      now: new Date('2026-12-15T16:45:00.000Z'),
      checksum: () => ({ status: 'missing' }),
      tarList: () => './\n./users/u1.json\n./.instance.lock\n',
      tarExtract: (_archive, target) => {
        calls.push(target);
        fs.mkdirSync(path.join(target, 'users'), { recursive: true });
        fs.writeFileSync(path.join(target, 'users', 'u1.json'), 'new');
        fs.writeFileSync(path.join(target, '.instance.lock'), '{"pid":1}');
      },
    });
    expect(calls).toEqual([dataDir]);
    expect(result.beforeRestore).toBe(
      path.join(root, 'data.before-restore-20261215-164500'),
    );
    expect(
      fs.readFileSync(path.join(result.beforeRestore!, 'old.txt'), 'utf8'),
    ).toBe('old');
    expect(
      fs.readFileSync(path.join(dataDir, 'users', 'u1.json'), 'utf8'),
    ).toBe('new');
    expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
    expect(result.entries).toBe(3);
    expect(result.checksum).toBe('missing');
  });

  it('restoreBackup: ошибка распаковки возвращает старый каталог на место', async () => {
    const root = tempDir();
    const dataDir = path.join(root, 'data');
    const archive = path.join(root, 'b.tar.gz');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'old.txt'), 'old');
    fs.writeFileSync(archive, 'archive');
    await expect(
      launcher.restoreBackup({
        archivePath: archive,
        dataDir,
        exists: fs.existsSync,
        checksum: () => ({ status: 'ok' }),
        tarList: () => './users/u1.json\n',
        tarExtract: (_archive, target) => {
          fs.mkdirSync(target, { recursive: true });
          fs.writeFileSync(path.join(target, 'partial.txt'), 'partial');
          throw new Error('tar failed');
        },
      }),
    ).rejects.toThrow(
      /не удалось распаковать архив[\s\S]*старый каталог возвращён на место/,
    );
    expect(fs.readFileSync(path.join(dataDir, 'old.txt'), 'utf8')).toBe('old');
    expect(fs.existsSync(path.join(dataDir, 'partial.txt'))).toBe(false);
    const leftovers = fs
      .readdirSync(root)
      .filter((name) => name.includes('.before-restore-'));
    expect(leftovers).toEqual([]);
  });

  it('restoreBackup: mismatch/небезопасный tar/архив внутри data-dir не трогают данные', async () => {
    const root = tempDir();
    const dataDir = path.join(root, 'data');
    const archive = path.join(root, 'b.tar.gz');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'old.txt'), 'old');
    fs.writeFileSync(archive, 'archive');
    const base = {
      archivePath: archive,
      dataDir,
      exists: fs.existsSync,
      tarExtract: () => {
        throw new Error('extract must not run');
      },
    };
    await expect(
      launcher.restoreBackup({
        ...base,
        checksum: () => ({ status: 'mismatch', expected: 'a', actual: 'b' }),
        tarList: () => './x\n',
      }),
    ).rejects.toThrow(/контрольная сумма не совпадает/);
    let listed = false;
    await expect(
      launcher.restoreBackup({
        ...base,
        checksum: () => ({ status: 'missing' }),
        tarList: () => {
          listed = true;
          return '../evil\n';
        },
      }),
    ).rejects.toThrow(/небезопасные пути/);
    expect(listed).toBe(true);
    expect(fs.readFileSync(path.join(dataDir, 'old.txt'), 'utf8')).toBe('old');
    expect(
      fs.readdirSync(root).filter((name) => name.includes('.before-restore-')),
    ).toEqual([]);

    const inside = path.join(dataDir, 'inside.tar.gz');
    fs.writeFileSync(inside, 'archive');
    await expect(
      launcher.restoreBackup({
        archivePath: inside,
        dataDir,
        checksum: () => ({ status: 'missing' }),
        tarList: () => './x\n',
      }),
    ).rejects.toThrow(/архив лежит внутри каталога данных/);
  });

  it.skipIf(!hasTar)(
    'restoreBackup (tar): распаковывает настоящий tar.gz и сохраняет старый data-dir',
    async () => {
      const root = tempDir();
      const source = path.join(root, 'backup-source');
      fs.mkdirSync(path.join(source, 'users', 'u1'), { recursive: true });
      fs.writeFileSync(
        path.join(source, 'users', 'u1', 'user.json'),
        '{"uid":"u1"}',
      );
      fs.writeFileSync(path.join(source, '.session-secret'), 'secret');
      fs.writeFileSync(path.join(source, '.instance.lock'), '{"pid":1}');
      const backups = path.join(root, 'backups');
      fs.mkdirSync(backups, { recursive: true });
      const archive = path.join(
        backups,
        'dcs-backup-2026-12-15T00-00-00-000Z.tar.gz',
      );
      const created = spawnSync('tar', ['-czf', archive, '-C', source, '.'], {
        encoding: 'utf8',
      });
      expect(created.status, created.stderr).toBe(0);
      fs.writeFileSync(
        `${archive}.sha256`,
        `${sha256(archive)}  ${path.basename(archive)}\n`,
      );

      const dataDir = path.join(root, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'old.txt'), 'old');

      const result = await launcher.restoreBackup({
        archivePath: archive,
        dataDir,
        now: new Date('2026-12-15T16:45:00.000Z'),
      });
      expect(result.checksum).toBe('ok');
      expect(result.beforeRestore).toBe(
        path.join(root, 'data.before-restore-20261215-164500'),
      );
      expect(
        fs.readFileSync(path.join(dataDir, 'users', 'u1', 'user.json'), 'utf8'),
      ).toBe('{"uid":"u1"}');
      expect(
        fs.readFileSync(path.join(dataDir, '.session-secret'), 'utf8'),
      ).toBe('secret');
      expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
      expect(
        fs.readFileSync(path.join(result.beforeRestore!, 'old.txt'), 'utf8'),
      ).toBe('old');
    },
  );
});
