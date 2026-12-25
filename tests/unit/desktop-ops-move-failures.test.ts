import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectOldStateKept,
  expectOpsError,
  makeOpsFixture,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { moveData } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS MOVE FAILURES ───────────────────────────────────
 * Сбои переноса до удаления старого: ошибка пре-бэкапа, копирования, сверки,
 * переключения desktop.json и частичное удаление старого. Инвариант до
 * удаления: старые данные не удалены, desktop.json возвращён на старые пути,
 * сервер возвращён (если работал), новая копия оставлена для диагностики.
 * Частичное удаление не откатывает уже работающий сервер, а возвращает
 * `cleanupPending` с остатками.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-ops: moveData — ошибки до переключения', () => {
  it('ошибка пре-бэкапа: backup_failed, перенос не стартует, сервер возвращён', async () => {
    for (const variant of ['exit', 'invalid-tar'] as const) {
      const f = makeOpsFixture({ label: `backup-${variant}` });
      const error = await expectOpsError(() =>
        moveData(
          f.options({
            backup: {
              spawn:
                variant === 'exit'
                  ? () => ({ status: 1, stdout: '', stderr: 'диск переполнен' })
                  : f.preBackupSpawn,
              tarList: variant === 'exit' ? () => './\n' : () => '',
            },
          }),
        ),
      );
      expect(error.code, variant).toBe('backup_failed');
      expect(fs.existsSync(f.targetDataDir), variant).toBe(false);
      expect(fs.existsSync(f.targetBackupDir), variant).toBe(false);
      expect(f.lifecycle, variant).toEqual(['stop', 'start', 'health']);
      expectOldStateKept(f);
      expect(f.readJournal().error).toMatchObject({ code: 'backup_failed' });
    }
  });

  it('ошибка копирования: copy_failed, частичная копия остаётся, старые данные целы', async () => {
    const f = makeOpsFixture({ label: 'copy' });
    const error = await expectOpsError(() =>
      moveData(
        f.options({
          copyFile: (source: string, destination: string) => {
            if (destination.endsWith('user.json')) {
              throw Object.assign(new Error('EACCES: нет доступа'), {
                code: 'EACCES',
              });
            }
            fs.copyFileSync(source, destination);
          },
        }),
      ),
    );
    expect(error.code).toBe('copy_failed');
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);
    expectOldStateKept(f);
    // Новая копия (даже частичная) не удаляется при откате.
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
    expect(fs.existsSync(path.join(f.targetDataDir, '.session-secret'))).toBe(
      true,
    );
    expect(fs.existsSync(f.targetBackupDir)).toBe(false);
    expect(error.details.leftoverTarget).toEqual([
      f.targetDataDir,
      f.targetBackupDir,
    ]);
  });

  it('ошибка сверки: verify_failed, desktop.json не переключён, старая копия не тронута', async () => {
    const f = makeOpsFixture({ label: 'verify' });
    const error = await expectOpsError(() =>
      moveData(
        f.options({
          copyFile: (source: string, destination: string) => {
            fs.copyFileSync(source, destination);
            if (destination.endsWith('user.json')) {
              fs.writeFileSync(destination, '{"login":"искажено"}');
            }
          },
        }),
      ),
    );
    expect(error.code).toBe('verify_failed');
    expect(error.message).toMatch(/не совпал с манифестом/);
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);
    expectOldStateKept(f);
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });

  it('символическая ссылка в источнике: unsupported_entry до остановки сервера', async () => {
    for (const where of ['data', 'backups'] as const) {
      const f = makeOpsFixture({ label: `link-${where}` });
      const root = where === 'data' ? f.dataDir : f.backupDir;
      fs.symlinkSync(
        path.join(root, where === 'data' ? '.session-secret' : PRE_BACKUP_NAME),
        path.join(root, 'ссылка'),
      );
      const error = await expectOpsError(() => moveData(f.options()));
      expect(error.code, where).toBe('unsupported_entry');
      expect(f.lifecycle, where).toEqual([]);
      expect(f.spawnCalls, where).toEqual([]);
      expect(fs.existsSync(f.journalFile), where).toBe(false);
      expect(f.oldDataIntact(), where).toBe(true);
      expect(f.readSettings(), where).toEqual(f.oldSettings);
    }
  });

  it('ошибка записи desktop.json: switch_failed, старый сервер возвращён', async () => {
    const f = makeOpsFixture({ label: 'switch' });
    const error = await expectOpsError(() =>
      moveData(
        f.options({
          writeSettings: () => {
            throw new Error('ENOSPC: нет места для desktop.json');
          },
        }),
      ),
    );
    expect(error.code).toBe('switch_failed');
    expect(error.message).toMatch(/desktop\.json/);
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);
    expectOldStateKept(f);
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });
});

describe('desktop-ops: moveData — частичное удаление старого', () => {
  it('частичное удаление не откатывает сервер: cleanupPending, остатки, журнал cleanup_pending', async () => {
    const f = makeOpsFixture({ label: 'cleanup' });
    let removeCalls = 0;
    const result = await moveData(
      f.options({
        removePath: (target: string) => {
          removeCalls += 1;
          if (target === f.dataDir) {
            // Часть старого каталога успела удалиться, затем файл занят.
            fs.rmSync(path.join(target, 'users'), {
              recursive: true,
              force: true,
            });
            throw Object.assign(new Error('EBUSY: каталог занят'), {
              code: 'EBUSY',
            });
          }
          fs.rmSync(target, { recursive: true, force: true });
        },
      }),
    );
    expect(removeCalls).toBe(2);
    expect(result).toMatchObject({
      dataDir: f.targetDataDir,
      backupDir: f.targetBackupDir,
      restarted: true,
      state: 'running',
      cleanupPending: true,
      remainingOldPaths: [f.dataDir],
    });
    expect(result.cleanupErrors?.[0]?.message).toMatch(/EBUSY/);
    // Сервер остался работать на новом пути, отката нет.
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);
    expect(f.isRunning()).toBe(true);
    expect(f.readSettings().dataDir).toBe(f.targetDataDir);
    // Старый backup удалён, старый data-dir остался (частично).
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(f.newDataIntact()).toBe(true);
    const journal = f.readJournal();
    expect(journal.phase).toBe('cleanup_pending');
    expect(journal.cleanup).toMatchObject({
      removed: [f.backupDir],
      remaining: [f.dataDir],
    });
    expect(journal.error).toMatchObject({ code: 'delete_failed' });
    expect(journal.steps[journal.steps.length - 1]).toMatchObject({
      step: 'cleanup_pending',
      ok: false,
    });
  });
});
