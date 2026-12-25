import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectRecoveryRolledBack,
  makeOpsFixture,
} from '@tests/support/desktop-ops';

import { recoverInterruptedMove } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS RECOVERY ────────────────────────────────────────
 * `recoverInterruptedMove`: обрыв до переключения откатывается, после
 * переключения/health доводит удаление старого, битые данные возвращают старые.
 */

afterAll(cleanupLauncherTemps);

const HEALTH_OK = { ok: true, state: 'running', port: 3456, version: '0.60.0' };

describe('desktop-ops: recoverInterruptedMove — обрыв до переключения', () => {
  it('активны старые пути: rolled_back, новые копии оставлены, повтор идемпотентен', async () => {
    const f = makeOpsFixture({ label: 'before' });
    f.copyToTarget({ backup: false });
    f.writeJournal({ phase: 'copying', manifest: null, active: 'old' });

    const result = await recoverInterruptedMove(f.options());
    expectRecoveryRolledBack(result as unknown as Record<string, unknown>, f, {
      settingsChanged: false,
    });
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(f.oldDataIntact()).toBe(true);
    // Новые копии не удаляются: они остаются для диагностики/ручной уборки.
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
    expect(fs.existsSync(f.dataDir)).toBe(true);
    expect(f.readJournal().phase).toBe('rolled_back');
    expect(
      (f.readJournal().steps as Array<{ step: string }>).some(
        (step) => step.step === 'recover:rolled_back',
      ),
    ).toBe(true);

    const again = await recoverInterruptedMove(f.options());
    expect(again).toMatchObject({
      action: 'rolled_back',
      changedJournal: false,
      restoredOld: true,
      activeDataDir: f.dataDir,
    });
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
  });
});

describe('desktop-ops: recoverInterruptedMove — переключение и health', () => {
  it('активны новые пути после переключения (health не подтверждён): завершает удаление старого', async () => {
    const f = makeOpsFixture({ label: 'after-switch' });
    f.copyToTarget();
    f.writeJournal({ phase: 'starting', health: null, active: 'new' });

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'completed',
      changedJournal: true,
      switchedToNew: true,
      settingsChanged: false,
      cleanupPending: false,
      remainingOldPaths: [],
      activeDataDir: f.targetDataDir,
      activeBackupDir: f.targetBackupDir,
      targetIntact: true,
      targetLeft: [],
    });
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(f.newDataIntact()).toBe(true);
    const journal = f.readJournal();
    expect(journal.phase).toBe('done');
    expect(journal.manifest).toBeNull();
    expect(journal.manifestSummary?.data?.fileCount).toBeGreaterThan(0);
    expect(journal.error).toBeNull();
    expect(
      (journal.steps as Array<{ step: string }>).some(
        (step) => step.step === 'recover:completed',
      ),
    ).toBe(true);
  });

  it('после health: изменения launcher.json/logs и .instance.lock не считаются порчей данных', async () => {
    const f = makeOpsFixture({ label: 'after-health' });
    f.copyToTarget();
    f.writeJournal({ phase: 'deleting', health: HEALTH_OK, active: 'new' });
    // Сервер успел обновить launcher.json, дописать лог и создать lock.
    fs.writeFileSync(
      path.join(f.targetDataDir, 'launcher.json'),
      '{"port":3456,"updatedAt":"2026-12-25T00:01:00.000Z"}',
    );
    fs.writeFileSync(
      path.join(f.targetDataDir, 'logs', 'server.log'),
      'log\nnew line\n',
    );
    fs.writeFileSync(
      path.join(f.targetDataDir, '.instance.lock'),
      '{"pid":111}',
    );
    fs.writeFileSync(path.join(f.targetDataDir, 'logs', 'extra.log'), 'extra');

    const result = await recoverInterruptedMove(f.options());
    expect(result.action).toBe('completed');
    expect(result.switchedToNew).toBe(true);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(f.readJournal().phase).toBe('done');
    expect(
      fs.readFileSync(path.join(f.targetDataDir, 'launcher.json'), 'utf8'),
    ).toContain('3456');
  });

  it('частичное удаление в журнале cleanup_pending: добивает остаток старого', async () => {
    const f = makeOpsFixture({ label: 'partial-done' });
    f.copyToTarget();
    f.writeJournal({
      phase: 'cleanup_pending',
      health: HEALTH_OK,
      active: 'new',
    });
    // Старый data-dir уже удалён, старый backup-dir остался.
    fs.rmSync(f.dataDir, { recursive: true, force: true });
    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'completed',
      changedJournal: true,
      cleanupPending: false,
      remainingOldPaths: [],
      activeDataDir: f.targetDataDir,
      targetIntact: true,
    });
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(f.readJournal().phase).toBe('done');
    expect(f.readSettings()).toEqual(f.newSettings);
  });

  it('повторное удаление не удалось: cleanup_pending с остатками, сервер/настройки не откатываются', async () => {
    const f = makeOpsFixture({ label: 'partial-fail' });
    f.copyToTarget();
    f.writeJournal({
      phase: 'cleanup_pending',
      health: HEALTH_OK,
      active: 'new',
    });
    const result = await recoverInterruptedMove(
      f.options({
        removePath: (target: string) => {
          if (target === f.backupDir) {
            throw Object.assign(new Error('EBUSY: архив занят'), {
              code: 'EBUSY',
            });
          }
          fs.rmSync(target, { recursive: true, force: true });
        },
      }),
    );
    expect(result).toMatchObject({
      action: 'cleanup_pending',
      changedJournal: true,
      cleanupPending: true,
      remainingOldPaths: [f.backupDir],
      activeDataDir: f.targetDataDir,
      activeBackupDir: f.targetBackupDir,
      error: { code: 'delete_failed' },
    });
    expect(result.error?.message ?? '').toMatch(/EBUSY/);
    // Настройки остаются новыми, старый backup не удалён, новая копия цела.
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(fs.existsSync(f.backupDir)).toBe(true);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(f.newDataIntact()).toBe(true);
    const journal = f.readJournal();
    expect(journal.phase).toBe('cleanup_pending');
    expect(journal.cleanup).toMatchObject({ remaining: [f.backupDir] });
    expect(journal.error).toMatchObject({ code: 'delete_failed' });
  });
});

describe('desktop-ops: recoverInterruptedMove — битые новые данные', () => {
  it('новые данные битые, старые целы: возвращает старые пути, новую копию не удаляет', async () => {
    const f = makeOpsFixture({ label: 'broken' });
    f.copyToTarget();
    f.writeJournal({ phase: 'deleting', health: HEALTH_OK, active: 'new' });
    fs.rmSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json'));

    const result = await recoverInterruptedMove(f.options());
    expectRecoveryRolledBack(result as unknown as Record<string, unknown>, f, {
      settingsChanged: true,
    });
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(f.oldDataIntact()).toBe(true);
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
    expect(f.readJournal().phase).toBe('rolled_back');
  });
});
