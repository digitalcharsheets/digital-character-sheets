import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  baseEnv,
  cleanupLauncherTemps,
  FAKE_PASSWORD,
  freePort,
  makeFakeApp,
  portBusy,
  runLauncher,
  startLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
  waitForOutput,
  waitUntil,
  type Launcher,
} from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER BACKUP REMINDER ────────────────────────────────────
 * Счётчик успешных запусков и напоминание о бэкапе в `<data-dir>/launcher.json`
 * (блок `backup`): старый формат `{port, version, updatedAt}` читается,
 * launches растёт только на новом старте (не при существующем экземпляре),
 * напоминание — на каждом N-м запуске и только без свежего бэкапа, без
 * секретов в файле. Меню «Бэкап»/«Восстановить» проверяется в
 * `launcher-menu.test.ts`, `--open-connect` — в `launcher-open-connect.test.ts`.
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

const DAY_MS = 24 * 60 * 60 * 1000;
const statePath = (dataDir: string): string =>
  path.join(dataDir, 'launcher.json');
const iso = (date: Date): string => date.toISOString();
const daysAgo = (days: number): string =>
  new Date(Date.now() - days * DAY_MS).toISOString();

function writeStateFile(dataDir: string, state: unknown): void {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(statePath(dataDir), `${JSON.stringify(state, null, 2)}\n`);
}

function readState(dataDir: string): {
  port: number;
  version: string;
  updatedAt: string;
  backup: {
    launches: number;
    lastReminderAt?: string;
    lastBackupAt?: string;
  };
} {
  return JSON.parse(fs.readFileSync(statePath(dataDir), 'utf8'));
}

function readRawState(dataDir: string): string {
  return fs.readFileSync(statePath(dataDir), 'utf8');
}

/** Один headless-запуск: дождаться health и нужного счётчика, погасить. */
async function runHeadlessOnce(
  launcherPath: string,
  dataDir: string,
  port: number,
  expectedLaunches: number,
  options: { passPort?: boolean; env?: NodeJS.ProcessEnv } = {},
): Promise<string> {
  const args = ['--headless', '--data-dir', dataDir];
  if (options.passPort !== false) args.push('--port', String(port));
  const proc = startLauncher(launcherPath, args, {
    env: options.env ?? baseEnv({ FAKE_PASSWORD }),
  });
  try {
    await waitForHealth(port, 200);
    // Строка после напоминания: её наличие гарантирует, что весь блок старта
    // (сводка, креды, напоминание) уже в stdout.
    await waitForOutput(proc, 'Сервер работает в foreground');
    await waitUntil(() => {
      try {
        return readState(dataDir).backup?.launches === expectedLaunches;
      } catch {
        return false;
      }
    }, `launches ${expectedLaunches}`);
    return proc.stdout();
  } finally {
    proc.child.kill('SIGTERM');
    const result = await proc.wait();
    expect(result.status).toBe(0);
    stopQuietly(proc.child);
  }
}

describe('launcher: launcher.json backup и напоминание (чистые правила)', () => {
  it('applyLaunchToBackup: N-й запуск напоминает только без свежего бэкапа', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    const every = launcher.BACKUP_REMINDER_EVERY;
    const maxAge = launcher.BACKUP_REMINDER_MAX_AGE_DAYS;
    // Без бэкапа: на N-1 тихо, на N — напоминание и lastReminderAt.
    const notYet = launcher.applyLaunchToBackup({
      backup: { launches: every - 2 },
      now,
    });
    expect(notYet).toEqual({
      backup: { launches: every - 1, lastReminderAt: null, lastBackupAt: null },
      showReminder: false,
    });
    const due = launcher.applyLaunchToBackup({
      backup: notYet.backup,
      now,
    });
    expect(due).toEqual({
      backup: {
        launches: every,
        lastReminderAt: now.toISOString(),
        lastBackupAt: null,
      },
      showReminder: true,
    });
    // Свежий бэкап (13 дней): на N-м запуске тихо, lastReminderAt не ставится.
    const fresh = launcher.applyLaunchToBackup({
      backup: {
        launches: every - 1,
        lastBackupAt: iso(new Date(now.getTime() - (maxAge - 1) * DAY_MS)),
      },
      now,
    });
    expect(fresh.showReminder).toBe(false);
    expect(fresh.backup.launches).toBe(every);
    expect(fresh.backup.lastReminderAt).toBeNull();
    // Бэкап старше 14 дней: напоминание возвращается.
    const stale = launcher.applyLaunchToBackup({
      backup: {
        launches: every - 1,
        lastBackupAt: iso(new Date(now.getTime() - (maxAge + 1) * DAY_MS)),
      },
      now,
    });
    expect(stale.showReminder).toBe(true);
    expect(stale.backup.lastReminderAt).toBe(now.toISOString());
    // Не N-й запуск: даже без бэкапа тихо.
    expect(
      launcher.applyLaunchToBackup({ backup: { launches: every }, now })
        .showReminder,
    ).toBe(false);
  });

  it('isBackupStale и buildBackupResetState: граница 14 дней и сброс счётчика', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    expect(launcher.isBackupStale(null, { now })).toBe(true);
    expect(launcher.isBackupStale('', { now })).toBe(true);
    expect(launcher.isBackupStale('not-a-date', { now })).toBe(true);
    expect(
      launcher.isBackupStale(iso(new Date(now.getTime() - 13 * DAY_MS)), {
        now,
      }),
    ).toBe(false);
    expect(
      launcher.isBackupStale(iso(new Date(now.getTime() - 14 * DAY_MS)), {
        now,
      }),
    ).toBe(true);
    const reset = launcher.buildBackupResetState({ now });
    expect(reset).toEqual({
      launches: 0,
      lastReminderAt: null,
      lastBackupAt: now.toISOString(),
    });
    const built = launcher.buildLauncherState({
      port: 3000,
      version: '0.49.0',
      now,
      backup: reset,
    });
    expect(built.backup).toEqual({
      launches: 0,
      lastBackupAt: now.toISOString(),
    });
  });

  it('formatBackupReminder: в меню — пункт 4, в --headless — команда и data-dir', () => {
    const menu = launcher.formatBackupReminder();
    expect(menu).toContain('пора сделать бэкап');
    expect(menu).toContain('меню → 4) Бэкап');
    const headless = launcher.formatBackupReminder({
      headless: true,
      dataDir: '/srv/dcs data',
      scriptName: 'ops/dcs-backup.mjs',
    });
    expect(headless).toContain('пора сделать бэкап');
    expect(headless).toContain('ops/dcs-backup.mjs --data-dir /srv/dcs data');
    expect(headless).toContain('4) Бэкап');
  });
});

describe('launcher: счётчик запусков и напоминание (процесс)', () => {
  it('старый launcher.json: совместимость, счётчик 1 и никаких секретов', async () => {
    const { launcher: launcherPath } = makeFakeApp();
    const dataDir = tempDir('dcs old state-');
    const port = await freePort();
    writeStateFile(dataDir, {
      port,
      version: '0.48.0',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });
    // Без --port: сохранённый старый порт должен подхватиться из файла.
    const stdout = await runHeadlessOnce(launcherPath, dataDir, port, 1, {
      passPort: false,
    });
    expect(stdout).toContain('Digital Character Sheets запущен');
    expect(stdout).not.toContain('пора сделать бэкап');
    const state = readState(dataDir);
    expect(state.port).toBe(port);
    expect(state.version).toBe('9.9.9');
    expect(state.backup).toEqual({ launches: 1 });
    const raw = readRawState(dataDir);
    expect(raw).not.toContain(FAKE_PASSWORD);
    expect(raw).not.toContain('password');
    expect(raw).not.toContain('Password');
  });

  it('launches растёт только на новом старте: N-1 без напоминания, существующий не считается, N-й напоминает', async () => {
    const EVERY = launcher.BACKUP_REMINDER_EVERY;
    const { launcher: launcherPath } = makeFakeApp();
    const dataDir = tempDir('dcs launches-');
    const port = await freePort();
    writeStateFile(dataDir, {
      port,
      version: '9.9.9',
      updatedAt: iso(new Date()),
      backup: { launches: EVERY - 2 },
    });
    const env = baseEnv({ FAKE_PASSWORD });

    // 1) Новый старт: (N-2) → (N-1), напоминания ещё нет.
    const first = startLauncher(
      launcherPath,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(first, 'Сервер работает в foreground');
      await waitUntil(() => {
        try {
          return readState(dataDir).backup?.launches === EVERY - 1;
        } catch {
          return false;
        }
      }, 'launches N-1');
      expect(first.stdout()).toContain('Digital Character Sheets запущен');
      expect(first.stdout()).not.toContain('пора сделать бэкап');
      expect(readState(dataDir).backup.lastReminderAt).toBeUndefined();

      // 2) Второй запуск при живом экземпляре: exit 0, счётчик не растёт.
      const second = await runLauncher(
        launcherPath,
        ['--headless', '--data-dir', dataDir],
        { env, timeoutMs: 10_000 },
      );
      expect(second.status).toBe(0);
      expect(second.stdout).toContain('уже запущен');
      expect(second.stdout).not.toContain('пора сделать бэкап');
      expect(readState(dataDir).backup.launches).toBe(EVERY - 1);
    } finally {
      first.child.kill('SIGTERM');
      const result = await first.wait();
      expect(result.status).toBe(0);
      stopQuietly(first.child);
    }
    await waitUntil(async () => !(await portBusy(port)), 'port free');

    // 3) Следующий новый старт: (N-1) → N, напоминание и lastReminderAt.
    // Без --port: порт берётся из launcher.json.
    const third = startLauncher(
      launcherPath,
      ['--headless', '--data-dir', dataDir],
      {
        env,
      },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(third, 'Сервер работает в foreground');
      await waitUntil(() => {
        try {
          return readState(dataDir).backup?.launches === EVERY;
        } catch {
          return false;
        }
      }, 'launches N');
      expect(third.stdout()).toContain('пора сделать бэкап');
      expect(third.stdout()).toContain(`:${port}`);
      expect(third.stdout()).toContain('4) Бэкап');
      const state = readState(dataDir);
      expect(state.backup.launches).toBe(EVERY);
      expect(state.backup.lastReminderAt).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
      expect(state.backup.lastBackupAt).toBeUndefined();
      expect(readRawState(dataDir)).not.toContain(FAKE_PASSWORD);
    } finally {
      third.child.kill('SIGTERM');
      const result = await third.wait();
      expect(result.status).toBe(0);
      stopQuietly(third.child);
    }
  });

  it('свежий lastBackupAt подавляет напоминание на N-м запуске', async () => {
    const EVERY = launcher.BACKUP_REMINDER_EVERY;
    const { launcher: launcherPath } = makeFakeApp();
    const dataDir = tempDir('dcs fresh backup-');
    const port = await freePort();
    const lastBackupAt = daysAgo(1);
    writeStateFile(dataDir, {
      port,
      version: '9.9.9',
      updatedAt: iso(new Date()),
      backup: { launches: EVERY - 1, lastBackupAt },
    });
    const stdout = await runHeadlessOnce(launcherPath, dataDir, port, EVERY);
    expect(stdout).toContain('Digital Character Sheets запущен');
    expect(stdout).not.toContain('пора сделать бэкап');
    const state = readState(dataDir);
    expect(state.backup.launches).toBe(EVERY);
    expect(state.backup.lastBackupAt).toBe(lastBackupAt);
    expect(state.backup.lastReminderAt).toBeUndefined();
  });

  it('бэкап старше 14 дней снова включает напоминание на N-м запуске', async () => {
    const EVERY = launcher.BACKUP_REMINDER_EVERY;
    const { launcher: launcherPath } = makeFakeApp();
    const dataDir = tempDir('dcs stale backup-');
    const port = await freePort();
    const lastBackupAt = daysAgo(launcher.BACKUP_REMINDER_MAX_AGE_DAYS + 1);
    writeStateFile(dataDir, {
      port,
      version: '9.9.9',
      updatedAt: iso(new Date()),
      backup: { launches: EVERY - 1, lastBackupAt },
    });
    const stdout = await runHeadlessOnce(launcherPath, dataDir, port, EVERY);
    expect(stdout).toContain('пора сделать бэкап');
    expect(stdout).toContain('4) Бэкап');
    const state = readState(dataDir);
    expect(state.backup.launches).toBe(EVERY);
    expect(state.backup.lastBackupAt).toBe(lastBackupAt);
    expect(state.backup.lastReminderAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
  });
});
