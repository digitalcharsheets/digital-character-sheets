import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectOpsError,
  makeOpsFixture,
} from '@tests/support/desktop-ops';

import { recoverInterruptedMove } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS RECOVERY EDGE ───────────────────────────────────
 * Краевые состояния `recoverInterruptedMove`: живой lock старого сервера,
 * ручной возврат desktop.json, завершённый/откатанный/битый журнал, битые
 * новые данные при неподтверждённом health.
 */

afterAll(cleanupLauncherTemps);

const HEALTH_OK = { ok: true, state: 'running', port: 3456, version: '0.60.0' };

describe('desktop-ops: recoverInterruptedMove — lock и ручной откат', () => {
  it('живой .instance.lock старого data-dir: старые каталоги не удаляются, cleanup_pending', async () => {
    const f = makeOpsFixture({ label: 'lock' });
    f.copyToTarget();
    f.writeJournal({ phase: 'deleting', health: HEALTH_OK, active: 'new' });
    const startedAt = '2026-12-25T00:00:00.000Z';
    fs.writeFileSync(
      path.join(f.dataDir, '.instance.lock'),
      JSON.stringify({ pid: process.pid, startedAt }),
    );

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'cleanup_pending',
      changedJournal: true,
      cleanupPending: true,
      remainingOldPaths: [f.dataDir, f.backupDir],
      oldServerLock: { pid: process.pid, startedAt },
      error: { code: 'delete_failed' },
      activeDataDir: f.targetDataDir,
    });
    // Не откатываем: сервер на новых путях рабочий, старые каталоги заняты.
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(f.oldDataIntact()).toBe(true);
    expect(fs.existsSync(f.backupDir)).toBe(true);
    expect(f.newDataIntact()).toBe(true);
    const journal = f.readJournal();
    expect(journal.phase).toBe('cleanup_pending');
    expect(journal.cleanup).toMatchObject({
      skipped: 'busy',
      remaining: [f.dataDir, f.backupDir],
    });
    expect(journal.error).toMatchObject({ code: 'delete_failed' });
  });

  it('desktop.json вручную вернули на старые пути после health: доводит перенос до новых, старые удаляет', async () => {
    const f = makeOpsFixture({ label: 'manual-old' });
    f.copyToTarget();
    f.writeJournal({ phase: 'deleting', health: HEALTH_OK, active: 'old' });

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'completed',
      changedJournal: true,
      switchedToNew: true,
      settingsChanged: true,
      cleanupPending: false,
      activeDataDir: f.targetDataDir,
      activeBackupDir: f.targetBackupDir,
      targetIntact: true,
      oldIntact: true,
    });
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(fs.existsSync(f.backupDir)).toBe(false);
    expect(f.newDataIntact()).toBe(true);
    expect(f.readJournal().phase).toBe('done');
  });

  it('журнал уже rolled_back, старые пути активны: ничего не меняет, копии остаются', async () => {
    const f = makeOpsFixture({ label: 'already-rolled' });
    f.copyToTarget();
    f.writeJournal({ phase: 'rolled_back', active: 'old' });

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'rolled_back',
      changedJournal: false,
      restoredOld: true,
      settingsChanged: false,
      cleanupPending: false,
      activeDataDir: f.dataDir,
      activeBackupDir: f.backupDir,
      targetLeft: [f.targetDataDir, f.targetBackupDir],
    });
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
    expect(f.oldDataIntact()).toBe(true);
    expect(f.readJournal().phase).toBe('rolled_back');
    expect(f.readJournal().steps).toEqual([]);
  });
});

describe('desktop-ops: recoverInterruptedMove — done, битый и отсутствующий журнал', () => {
  it('успешный перенос (done) и активные новые пути: action none, журнал не трогается', async () => {
    const f = makeOpsFixture({ label: 'done' });
    f.copyToTarget();
    fs.rmSync(f.dataDir, { recursive: true, force: true });
    fs.rmSync(f.backupDir, { recursive: true, force: true });
    f.writeJournal({ phase: 'done', manifest: null, active: 'new' });
    const before = fs.readFileSync(f.journalFile, 'utf8');

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'none',
      changedJournal: false,
      reason: 'already_done',
      cleanupPending: false,
      remainingOldPaths: [],
      activeDataDir: f.targetDataDir,
      activeBackupDir: f.targetBackupDir,
      error: null,
    });
    expect(fs.readFileSync(f.journalFile, 'utf8')).toBe(before);
    expect(f.readSettings()).toEqual(f.newSettings);
  });

  it('done, но desktop.json вернули на старые пути: настройки возвращаются на новые', async () => {
    const f = makeOpsFixture({ label: 'done-old' });
    f.copyToTarget();
    f.writeJournal({ phase: 'done', manifest: null, active: 'old' });

    const result = await recoverInterruptedMove(f.options());
    expect(result.action).toBe('completed');
    expect(result.switchedToNew).toBe(true);
    expect(result.settingsChanged).toBe(true);
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(f.newDataIntact()).toBe(true);
    expect(f.readJournal().phase).toBe('done');
  });

  it('битый журнал: action none, journalCorrupt, данные и настройки не меняются', async () => {
    const f = makeOpsFixture({ label: 'corrupt' });
    f.copyToTarget();
    f.writeSettings(f.oldSettings);
    fs.writeFileSync(f.journalFile, '{не json');

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'none',
      journalCorrupt: true,
      changedJournal: false,
      error: { code: 'move_failed' },
      activeDataDir: null,
      activeBackupDir: null,
    });
    expect(result.message ?? '').toMatch(/повреждён/);
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(fs.readFileSync(f.journalFile, 'utf8')).toBe('{не json');
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
    expect(f.oldDataIntact()).toBe(true);
  });

  it('журнала нет: action none, reason no_journal, ничего не читает и не пишет', async () => {
    const f = makeOpsFixture({ label: 'no-journal' });
    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'none',
      changedJournal: false,
      reason: 'no_journal',
      journalFile: f.journalFile,
      cleanupPending: false,
      remainingOldPaths: [],
      error: null,
      activeDataDir: null,
      activeBackupDir: null,
    });
    expect(fs.existsSync(f.journalFile)).toBe(false);
    expect(f.readSettings()).toEqual(f.oldSettings);
  });
});

describe('desktop-ops: recoverInterruptedMove — битые новые данные', () => {
  it('health не подтверждён, а новая копия разошлась с манифестом: откат на старые пути', async () => {
    const f = makeOpsFixture({ label: 'unconfirmed' });
    f.copyToTarget();
    f.writeJournal({ phase: 'starting', health: null, active: 'new' });
    // До подтверждения health сервер уже переписал launcher.json: строгая
    // сверка с манифестом не проходит — безопаснее вернуться на старые пути.
    fs.writeFileSync(
      path.join(f.targetDataDir, 'launcher.json'),
      '{"port":3456,"launches":2}',
    );

    const result = await recoverInterruptedMove(f.options());
    expect(result).toMatchObject({
      action: 'rolled_back',
      restoredOld: true,
      settingsChanged: true,
      activeDataDir: f.dataDir,
      targetIntact: false,
      oldIntact: true,
    });
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(f.oldDataIntact()).toBe(true);
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
  });

  it('оба каталога битые: rollback_failed, настройки не меняются, данные не трогаются', async () => {
    const f = makeOpsFixture({ label: 'both-broken' });
    f.copyToTarget();
    f.writeJournal({ phase: 'deleting', health: HEALTH_OK, active: 'new' });
    fs.rmSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json'));
    fs.rmSync(path.join(f.dataDir, 'users', 'u1', 'user.json'));

    const error = await expectOpsError(() =>
      recoverInterruptedMove(f.options()),
    );
    expect(error.code).toBe('rollback_failed');
    expect(error.message).toMatch(/ручное вмешательство/);
    expect(error.details).toMatchObject({
      oldIntact: false,
      targetIntact: false,
    });
    expect(f.readSettings()).toEqual(f.newSettings);
    expect(f.readJournal().phase).toBe('rollback_failed');
    expect(fs.existsSync(f.targetDataDir)).toBe(true);
  });
});
