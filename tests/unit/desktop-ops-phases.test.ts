import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectOpsError,
  makeOpsFixture,
  makePhaseRecorder,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { moveData } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS PHASES ──────────────────────────────────────────
 * `onPhase(phase, details)` — мост к событиям `event:"operation"` трея:
 * вызывается при смене фазы переноса, получает детали для UI и не ломает
 * перенос, даже если callback бросил исключение. Проверяем успешный путь,
 * preflight-отказ, откат после health и частичное удаление.
 */

afterAll(cleanupLauncherTemps);

const SUCCESS_PHASES = [
  'preflight',
  'backup',
  'copying',
  'verifying',
  'switching',
  'starting',
  'health',
  'deleting',
  'done',
];

describe('desktop-ops: onPhase — последовательность фаз', () => {
  it('успешный перенос: preflight→…→health→deleting→done с деталями', async () => {
    const f = makeOpsFixture({ label: 'ok' });
    const rec = makePhaseRecorder();
    const result = await moveData(f.options({ onPhase: rec.onPhase }));
    expect(result.cleanupPending).toBe(false);
    expect(rec.phases()).toEqual(SUCCESS_PHASES);
    const byPhase = (phase: string) =>
      rec.events.find((event) => event.phase === phase)?.details ?? {};
    expect(byPhase('preflight')).toMatchObject({
      targetDataDir: f.targetDataDir,
      targetBackupDir: f.targetBackupDir,
    });
    expect(byPhase('switching')).toMatchObject({
      targetDataDir: f.targetDataDir,
      targetBackupDir: f.targetBackupDir,
    });
    expect(byPhase('health')).toMatchObject({
      port: 3456,
      version: '0.60.0',
      healthStatus: 200,
    });
    expect(byPhase('done')).toMatchObject({
      dataDir: f.targetDataDir,
      backupDir: f.targetBackupDir,
      preBackupPath: path.join(f.targetBackupDir, PRE_BACKUP_NAME),
    });
  });

  it('исключение в onPhase не ломает перенос: фазы продолжают приходить', async () => {
    const f = makeOpsFixture({ label: 'throwing' });
    const seen: string[] = [];
    const result = await moveData(
      f.options({
        onPhase: (phase: string) => {
          seen.push(phase);
          throw new Error('UI/pipe закрыт');
        },
      }),
    );
    expect(result).toMatchObject({
      state: 'running',
      cleanupPending: false,
      dataDir: f.targetDataDir,
    });
    expect(seen).toEqual(SUCCESS_PHASES);
    expect(fs.existsSync(f.dataDir)).toBe(false);
    expect(f.newDataIntact()).toBe(true);
  });

  it('отказ preflight: preflight→failed с кодом, без остановки сервера и журнала', async () => {
    const f = makeOpsFixture({ label: 'busy' });
    fs.mkdirSync(f.targetDataDir, { recursive: true });
    fs.writeFileSync(path.join(f.targetDataDir, 'чужой.txt'), 'x');
    const rec = makePhaseRecorder();
    const error = await expectOpsError(() =>
      moveData(f.options({ onPhase: rec.onPhase })),
    );
    expect(error.code).toBe('target_not_empty');
    expect(rec.phases()).toEqual(['preflight', 'failed']);
    expect(rec.events[1].details).toMatchObject({ code: 'target_not_empty' });
    expect(rec.events[1].details.message).toMatch(/пустым/);
    expect(f.lifecycle).toEqual([]);
    expect(fs.existsSync(f.journalFile)).toBe(false);
  });

  it('отказ health: rollback→rolled_back вместо failed, код причины в деталях', async () => {
    const f = makeOpsFixture({ label: 'health', healthMode: 'fail-first' });
    const rec = makePhaseRecorder();
    const error = await expectOpsError(() =>
      moveData(f.options({ onPhase: rec.onPhase })),
    );
    expect(error.code).toBe('health_failed');
    expect(rec.phases()).toEqual([
      'preflight',
      'backup',
      'copying',
      'verifying',
      'switching',
      'starting',
      'rollback',
      'rolled_back',
    ]);
    expect(rec.events.at(-1)?.details).toMatchObject({ code: 'health_failed' });
    expect(f.lifecycle).toEqual([
      'stop',
      'start',
      'health',
      'stop',
      'start',
      'health',
    ]);
    expect(f.readSettings()).toEqual(f.oldSettings);
  });

  it('частичное удаление: терминальная фаза cleanup_pending с остатками', async () => {
    const f = makeOpsFixture({ label: 'cleanup' });
    const rec = makePhaseRecorder();
    const result = await moveData(
      f.options({
        onPhase: rec.onPhase,
        removePath: (target: string) => {
          if (target === f.backupDir) {
            throw new Error('EBUSY: архив занят');
          }
          fs.rmSync(target, { recursive: true, force: true });
        },
      }),
    );
    expect(result.cleanupPending).toBe(true);
    expect(result.remainingOldPaths).toEqual([f.backupDir]);
    expect(rec.phases().at(-1)).toBe('cleanup_pending');
    expect(rec.events.at(-1)?.details).toMatchObject({
      cleanupPending: true,
      remainingOldPaths: [f.backupDir],
    });
    expect(f.readSettings().dataDir).toBe(f.targetDataDir);
  });
});
