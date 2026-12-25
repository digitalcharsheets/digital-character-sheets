import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  APP_VERSION,
  cleanupLauncherTemps,
  expectOldStateKept,
  expectOpsError,
  makeOpsFixture,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { moveData } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS MOVE ROLLBACK ───────────────────────────────────
 * Сбои после переключения desktop.json: health на новом пути (503, degraded,
 * чужая версия, сервер не на том каталоге), неудачный откат и отсутствие
 * desktop.json до переноса. Инвариант: старые данные не удалены, настройки
 * возвращены (или файл удалён, если его не было), сервер возвращён, новая
 * копия оставлена.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-ops: moveData — ошибки health и откат', () => {
  it('health не подтвердил новый путь: health_failed, desktop.json возвращён, копия оставлена', async () => {
    const f = makeOpsFixture({ label: 'health', healthMode: 'fail-first' });
    const error = await expectOpsError(() => moveData(f.options()));
    expect(error.code).toBe('health_failed');
    expect(error.message).toMatch(/старый сервер возвращён/);
    // stop старого → start+health нового → stop нового → start+health старого.
    expect(f.lifecycle).toEqual([
      'stop',
      'start',
      'health',
      'stop',
      'start',
      'health',
    ]);
    expect(f.isRunning()).toBe(true);
    expectOldStateKept(f);
    expect(f.readJournal().error).toMatchObject({ code: 'health_failed' });
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
    expect(fs.existsSync(path.join(f.targetBackupDir, PRE_BACKUP_NAME))).toBe(
      true,
    );
  });

  it('health вернул чужую версию или degraded-состояние: health_failed и откат', async () => {
    const wrongVersion = makeOpsFixture({
      label: 'version',
      healthMode: 'wrong-version-first',
    });
    const errorVersion = await expectOpsError(() =>
      moveData(wrongVersion.options()),
    );
    expect(errorVersion.code).toBe('health_failed');
    expect(errorVersion.message).toMatch(/версию 0\.59\.0/);
    expectOldStateKept(wrongVersion);

    const degraded = makeOpsFixture({
      label: 'degraded',
      healthMode: 'degraded-first',
    });
    const errorDegraded = await expectOpsError(() =>
      moveData(degraded.options()),
    );
    expect(errorDegraded.code).toBe('health_failed');
    expect(errorDegraded.message).toMatch(/degraded|disk low/);
    expectOldStateKept(degraded);
  });

  it('startServer поднял сервер на старом каталоге после переключения: health_failed и откат', async () => {
    const f = makeOpsFixture({ label: 'wrong-dir' });
    const baseStart = f.server.startServer;
    let manualStarts = 0;
    f.server.startServer = async () => {
      manualStarts += 1;
      // Имитируем агента, который не перечитал desktop.json: сервер остался
      // на старом data-dir, хотя переключение уже записано.
      if (manualStarts === 1) {
        f.lifecycle.push('start');
        return {
          state: 'running',
          port: 3456,
          version: APP_VERSION,
          effectiveDataDir: f.dataDir,
          effectiveBackupDir: f.backupDir,
        };
      }
      return baseStart();
    };
    const error = await expectOpsError(() => moveData(f.options()));
    expect(error.code).toBe('health_failed');
    expect(error.message).toMatch(/не на ожидаемом каталоге данных/);
    // Первая попытка не дошла до checkHealth; health проверен только на старом.
    expect(f.lifecycle).toEqual(['stop', 'start', 'stop', 'start', 'health']);
    expectOldStateKept(f);
  });

  it('откат не удался (старый сервер не поднялся): rollback_failed с причиной, данные целы', async () => {
    const f = makeOpsFixture({ label: 'rollback', healthMode: 'fail-first' });
    const baseStart = f.server.startServer;
    f.server.startServer = async () => {
      if (f.startCalls() >= 1) throw new Error('старый сервер не стартует');
      return baseStart();
    };
    const error = await expectOpsError(() => moveData(f.options()));
    expect(error.code).toBe('rollback_failed');
    expect(error.details.causeCode).toBe('health_failed');
    expect(error.details.rollback).toMatchObject({ ok: false });
    expect(error.message).toMatch(/старый сервер не стартует/);
    expect(f.oldDataIntact()).toBe(true);
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(f.readJournal().phase).toBe('rollback_failed');
    expect(
      fs.existsSync(path.join(f.targetDataDir, 'users', 'u1', 'user.json')),
    ).toBe(true);
  });

  it('desktop.json отсутствовал до переноса: при ошибке health файл удаляется, старые пути остаются', async () => {
    const f = makeOpsFixture({
      label: 'no-settings',
      wasRunning: false,
      healthMode: 'fail-first',
    });
    fs.rmSync(f.settingsFile);
    const env = { DCS_DATA_DIR: f.dataDir, DCS_BACKUP_DIR: f.backupDir };
    const baseStart = f.server.startServer;
    f.server.startServer = async () => {
      if (!fs.existsSync(f.settingsFile)) {
        f.lifecycle.push('start');
        return {
          state: 'running',
          port: 3456,
          version: APP_VERSION,
          effectiveDataDir: env.DCS_DATA_DIR,
          effectiveBackupDir: env.DCS_BACKUP_DIR,
        };
      }
      return baseStart();
    };
    const error = await expectOpsError(() => moveData(f.options({ env })));
    expect(error.code).toBe('health_failed');
    // Файл создавался переключением, при откате удалён: старые пути из env.
    expect(fs.existsSync(f.settingsFile)).toBe(false);
    expect(f.readJournal().previous.settingsFileExisted).toBe(false);
    expect(f.oldDataIntact()).toBe(true);
    // Сервер не работал: после сбоя health его останавливают, старый не поднимают.
    expect(f.lifecycle).toEqual(['start', 'health', 'stop']);
    expect(f.isRunning()).toBe(false);
  });
});
