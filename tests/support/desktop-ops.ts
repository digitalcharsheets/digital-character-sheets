import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { expect } from 'vitest';

import {
  collectManifest,
  isTransientEntry,
  OpsError,
} from '../../scripts/desktop-ops.mjs';
import { writeDesktopSettings } from '../../scripts/desktop-settings.mjs';
import { cleanupLauncherTemps, tempDir } from './launcher';

/**
 * ─── LANDMARK: DESKTOP OPS TEST SUPPORT ────────────────────────────────────
 * Общая фикстура операций WINTRAY (этапы 8–9): временные source/target
 * каталоги с пробелами и кириллицей, desktop.json, фейковый `dcs-backup`,
 * серверные callback-и с инжекцией сбоев health/start, журнал `data-move` и
 * помощники проверок. Вынесено из `desktop-ops-*.test.ts`, чтобы тесты не
 * дублировали один и тот же boilerplate (dedupe-храповик).
 *
 * `readJournal()` намеренно возвращает `Record<string, any>`: тесты
 * проверяют динамический JSON журнала (фазы, шаги, манифест) без ручного
 * описания всей его формы.
 */

export { cleanupLauncherTemps, tempDir };

export const APP_VERSION = '0.60.0';
export const PRE_BACKUP_NAME = 'dcs-backup-2026-12-25T00-00-00-000Z.tar.gz';
export const OLD_ARCHIVE_NAME = 'dcs-backup-2026-12-24T00-00-00-000Z.tar.gz';

export type HealthMode =
  'ok' | 'fail-first' | 'wrong-version-first' | 'degraded-first';

export interface OpsSettings {
  [key: string]: unknown;
  version: number;
  dataDir: string;
  backupDir: string;
  port: number;
  language: string;
  firstRunSeen: boolean;
  effectiveDataDir: string;
  effectiveBackupDir: string;
}

export interface OpsServer {
  wasRunning: boolean;
  stopServer: () => Promise<Record<string, unknown>>;
  startServer: () => Promise<Record<string, unknown>>;
  checkHealth?: () => Promise<Record<string, unknown>>;
}

export interface JournalInput {
  phase: string;
  health?: Record<string, unknown> | null;
  manifest?: 'auto' | null | { data: unknown; backup: unknown };
  active?: 'new' | 'old';
  previous?: {
    settings: Record<string, unknown>;
    settingsFileExisted: boolean;
  };
  wasRunning?: boolean;
  steps?: Array<Record<string, unknown>>;
}

export interface OpsFixture {
  root: string;
  appDir: string;
  dataDir: string;
  backupDir: string;
  targetDataDir: string;
  targetBackupDir: string;
  desktopDir: string;
  settingsFile: string;
  journalFile: string;
  oldSettings: OpsSettings;
  newSettings: OpsSettings;
  spawnCalls: Array<{ command: string; args: string[] }>;
  preBackupSpawn: (
    command: string,
    args: string[],
  ) => { status: number; stdout: string; stderr: string };
  lifecycle: string[];
  server: OpsServer;
  isRunning: () => boolean;
  setRunning: (value: boolean) => void;
  startCalls: () => number;
  readSettings: () => Record<string, unknown>;
  /** JSON журнала намеренно динамический: см. комментарий в шапке файла. */
  readJournal: () => Record<string, any>;
  oldDataIntact: () => boolean;
  newDataIntact: () => boolean;
  manifest: () => {
    data: ReturnType<typeof collectManifest>;
    backup: ReturnType<typeof collectManifest>;
  };
  copyToTarget: (options?: { data?: boolean; backup?: boolean }) => void;
  writeSettings: (settings: Record<string, unknown>) => void;
  writeJournal: (input: JournalInput) => void;
  options: (overrides?: Record<string, unknown>) => Record<string, unknown>;
}

/** Копировать дерево без транзитных записей — как это делает moveData. */
function copyClean(source: string, destination: string): void {
  fs.cpSync(source, destination, {
    recursive: true,
    filter: (file: string) => !isTransientEntry(path.basename(file)),
  });
}

/**
 * Полная фикстура переноса/восстановления. По умолчанию источник содержит
 * скрытые файлы, секреты, вложенные каталоги, логи и транзитные записи; бэкапы
 * — старый архив и транзитный `.dcs-backup.lock`. `healthMode`/`withCheckHealth`
 * задают поведение серверных callback-ов без ручных override-ов в каждом тесте.
 */
export function makeOpsFixture({
  label = 'ops',
  wasRunning = true,
  healthMode = 'ok',
  withCheckHealth = true,
  port = 3456,
}: {
  label?: string;
  wasRunning?: boolean;
  healthMode?: HealthMode;
  withCheckHealth?: boolean;
  port?: number;
} = {}): OpsFixture {
  const root = tempDir(`dcs ops ${label}-`);
  const appDir = path.join(root, 'app');
  const dataDir = path.join(root, 'источник данные', 'data');
  const backupDir = path.join(root, 'источник данные', 'backups');
  const targetDataDir = path.join(root, 'новое место', 'data');
  const targetBackupDir = path.join(root, 'новое место', 'backups');
  const desktopDir = path.join(root, 'desktop');
  fs.mkdirSync(path.join(appDir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'scripts', 'dcs-backup.mjs'), '// fake\n');
  fs.mkdirSync(path.join(dataDir, 'users', 'u1', 'characters'), {
    recursive: true,
  });
  fs.mkdirSync(path.join(dataDir, 'empty'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(desktopDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, '.session-secret'), 'секрет', {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(dataDir, '.hidden-file'), 'hidden');
  fs.writeFileSync(path.join(dataDir, 'launcher.json'), '{"port":3222}');
  fs.writeFileSync(path.join(dataDir, 'logs', 'server.log'), 'log\n');
  fs.writeFileSync(
    path.join(dataDir, 'users', 'u1', 'user.json'),
    '{"login":"иван"}',
  );
  fs.writeFileSync(
    path.join(dataDir, 'users', 'u1', 'characters', 'c1.json'),
    '{"name":"лист"}',
  );
  // Транзитные записи: не должны попасть ни в копию, ни в манифест.
  fs.writeFileSync(path.join(dataDir, '.instance.lock'), '{"pid":999999}');
  fs.mkdirSync(path.join(dataDir, '.lock'));
  fs.writeFileSync(path.join(dataDir, '.lock', 'held'), 'lock');
  fs.mkdirSync(path.join(dataDir, '.data.lock'));
  fs.writeFileSync(path.join(dataDir, 'x.tmp'), 'tmp');
  fs.writeFileSync(path.join(dataDir, 'y.partial'), 'partial');
  fs.writeFileSync(path.join(backupDir, OLD_ARCHIVE_NAME), 'old archive');
  fs.mkdirSync(path.join(backupDir, '.dcs-backup.lock'));
  fs.writeFileSync(path.join(backupDir, 'broken.partial'), 'partial');

  const settingsFile = path.join(desktopDir, 'desktop.json');
  const journalFile = path.join(desktopDir, 'data-move.json');
  const oldSettings: OpsSettings = {
    version: 1,
    dataDir,
    backupDir,
    port: 3222,
    language: 'auto',
    firstRunSeen: true,
    effectiveDataDir: dataDir,
    effectiveBackupDir: backupDir,
  };
  const newSettings: OpsSettings = {
    ...oldSettings,
    dataDir: targetDataDir,
    backupDir: targetBackupDir,
    effectiveDataDir: targetDataDir,
    effectiveBackupDir: targetBackupDir,
  };
  fs.writeFileSync(settingsFile, `${JSON.stringify(oldSettings, null, 2)}\n`);

  const spawnCalls: Array<{ command: string; args: string[] }> = [];
  const preBackupSpawn = (command: string, args: string[]) => {
    spawnCalls.push({ command, args });
    const out = args[args.indexOf('--out') + 1];
    const body = Buffer.from('fake pre-backup archive');
    fs.writeFileSync(path.join(out, PRE_BACKUP_NAME), body);
    fs.writeFileSync(
      path.join(out, `${PRE_BACKUP_NAME}.sha256`),
      `${crypto.createHash('sha256').update(body).digest('hex')}  ${PRE_BACKUP_NAME}\n`,
    );
    return {
      status: 0,
      stdout: `✓ архив: ${path.join(out, PRE_BACKUP_NAME)}\n`,
      stderr: '',
    };
  };

  const lifecycle: string[] = [];
  let running = wasRunning;
  let startCalls = 0;
  let healthCalls = 0;
  const server: OpsServer = {
    wasRunning,
    async stopServer() {
      lifecycle.push('stop');
      running = false;
      return { state: 'stopped' };
    },
    async startServer() {
      lifecycle.push('start');
      startCalls += 1;
      running = true;
      if (healthMode === 'degraded-first' && startCalls === 1) {
        return {
          state: 'degraded',
          port,
          version: APP_VERSION,
          message: 'disk low',
        };
      }
      const current = fs.existsSync(settingsFile)
        ? (JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as {
            dataDir: string;
            backupDir: string;
          })
        : { dataDir, backupDir };
      return {
        state: 'running',
        port,
        version: APP_VERSION,
        effectiveDataDir: current.dataDir,
        effectiveBackupDir: current.backupDir,
      };
    },
  };
  if (withCheckHealth) {
    server.checkHealth = async () => {
      lifecycle.push('health');
      healthCalls += 1;
      if (healthMode === 'fail-first' && healthCalls === 1) {
        return { ok: false, status: 503, message: 'degraded: data_dir' };
      }
      if (healthMode === 'wrong-version-first' && healthCalls === 1) {
        return { ok: true, status: 200, version: '0.59.0' };
      }
      return { ok: true, status: 200, version: APP_VERSION };
    };
  }

  const fixture: OpsFixture = {
    root,
    appDir,
    dataDir,
    backupDir,
    targetDataDir,
    targetBackupDir,
    desktopDir,
    settingsFile,
    journalFile,
    oldSettings,
    newSettings,
    spawnCalls,
    preBackupSpawn,
    lifecycle,
    server,
    isRunning: () => running,
    setRunning: (value: boolean) => {
      running = value;
    },
    startCalls: () => startCalls,
    readSettings: () =>
      JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<
        string,
        unknown
      >,
    readJournal: () =>
      JSON.parse(fs.readFileSync(journalFile, 'utf8')) as Record<string, any>,
    oldDataIntact: () =>
      fs.existsSync(path.join(dataDir, 'users', 'u1', 'user.json')) &&
      fs.existsSync(path.join(dataDir, '.session-secret')),
    newDataIntact: () =>
      fs.existsSync(path.join(targetDataDir, 'users', 'u1', 'user.json')),
    manifest: () => ({
      data: collectManifest(dataDir),
      backup: collectManifest(backupDir),
    }),
    copyToTarget({ data = true, backup = true } = {}) {
      if (data) copyClean(dataDir, targetDataDir);
      if (backup) copyClean(backupDir, targetBackupDir);
    },
    writeSettings(settings) {
      writeDesktopSettings(settingsFile, settings, { platform: 'linux' });
    },
    writeJournal({
      phase,
      health = null,
      manifest = 'auto',
      active = 'new',
      previous,
      wasRunning: journalWasRunning = true,
      steps = [],
    }) {
      const value = manifest === 'auto' ? fixture.manifest() : manifest;
      const journal = {
        version: 1,
        id: 'test-journal',
        phase,
        pid: 4242,
        startedAt: '2026-12-25T00:00:00.000Z',
        updatedAt: '2026-12-25T00:00:00.000Z',
        source: { dataDir, backupDir },
        target: { dataDir: targetDataDir, backupDir: targetBackupDir },
        previous: previous ?? {
          settings: oldSettings,
          settingsFileExisted: true,
        },
        server: { wasRunning: journalWasRunning, finalState: null },
        backup: null,
        manifest: value,
        manifestSummary: null,
        health,
        cleanup: null,
        error: null,
        steps,
      };
      fs.writeFileSync(journalFile, `${JSON.stringify(journal, null, 2)}\n`);
      fixture.writeSettings(active === 'new' ? newSettings : oldSettings);
    },
    options(overrides = {}) {
      return {
        targetDataDir,
        appDir,
        invocationCwd: appDir,
        platform: 'linux',
        env: {},
        homedir: path.join(root, 'home'),
        settingsFile,
        moveJournalFile: journalFile,
        version: APP_VERSION,
        server,
        backup: {
          spawn: preBackupSpawn,
          tarList: () => './\n./launcher.json\n',
        },
        spaceMarginBytes: 0,
        freeBytes: () => 100 * 1024 * 1024,
        inspectTargetVolume: () => ({ ok: true, kind: 'fixed' }),
        ...overrides,
      };
    },
  };
  return fixture;
}

/** Ожидать OpsError с машинным кодом и вернуть её для проверок деталей. */
export async function expectOpsError(
  run: () => Promise<unknown>,
): Promise<OpsError> {
  let caught: unknown = null;
  try {
    await run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(OpsError);
  return caught as OpsError;
}

function assertInvalidPath(caught: unknown, pattern?: RegExp): OpsError {
  expect(caught).toBeInstanceOf(OpsError);
  const error = caught as OpsError;
  expect(error.code).toBe('invalid_path');
  if (pattern) expect(error.message).toMatch(pattern);
  return error;
}

/** Ожидать `invalid_path` из синхронной проверки; вернуть ошибку для деталей. */
export function expectInvalidPath(
  run: () => unknown,
  pattern?: RegExp,
): OpsError {
  let caught: unknown = null;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  return assertInvalidPath(caught, pattern);
}

/** То же для асинхронной операции (`runUninstall`, `moveData` и т.п.). */
export async function expectInvalidPathAsync(
  run: () => Promise<unknown>,
  pattern?: RegExp,
): Promise<OpsError> {
  let caught: unknown = null;
  try {
    await run();
  } catch (error) {
    caught = error;
  }
  return assertInvalidPath(caught, pattern);
}

/** Общие инварианты отката до удаления: старые данные, настройки и сервер целы. */
export function expectOldStateKept(
  f: OpsFixture,
  { serverRestored = true } = {},
): void {
  expect(f.oldDataIntact()).toBe(true);
  expect(fs.existsSync(f.backupDir)).toBe(true);
  expect(f.readSettings()).toEqual(f.oldSettings);
  expect(fs.existsSync(f.journalFile)).toBe(true);
  expect(f.readJournal().phase).toBe('rolled_back');
  if (serverRestored) {
    expect(f.isRunning()).toBe(true);
    expect(f.lifecycle.slice(-2)).toEqual(['start', 'health']);
  }
}

/**
 * Итог recovery-отката: старые пути активны, новая копия оставлена, настройки
 * указывают на старые данные. `settingsChanged` отличает откат после
 * переключения (true) от случая, когда desktop.json и так смотрел на старые.
 */
export function expectRecoveryRolledBack(
  result: Record<string, unknown>,
  f: OpsFixture,
  { settingsChanged }: { settingsChanged: boolean },
): void {
  expect(result).toMatchObject({
    action: 'rolled_back',
    changedJournal: true,
    restoredOld: true,
    switchedToNew: false,
    settingsChanged,
    cleanupPending: false,
    remainingOldPaths: [],
    activeDataDir: f.dataDir,
    activeBackupDir: f.backupDir,
    targetIntact: false,
    oldIntact: true,
    targetLeft: [f.targetDataDir, f.targetBackupDir],
  });
}

/** Preflight-отказ: сервер, бэкап и журнал не тронуты. */
export function expectPreflightUntouched(f: OpsFixture): void {
  expect(f.lifecycle).toEqual([]);
  expect(f.spawnCalls).toEqual([]);
  expect(fs.existsSync(f.journalFile)).toBe(false);
  expect(f.readSettings()).toEqual(f.oldSettings);
  expect(fs.existsSync(path.join(f.dataDir, 'users', 'u1', 'user.json'))).toBe(
    true,
  );
}

export interface PhaseEvent {
  phase: string;
  details: Record<string, any>;
}

/** Сборщик фаз `onPhase` для проверки событий операций трея. */
export function makePhaseRecorder(): {
  events: PhaseEvent[];
  phases: () => string[];
  onPhase: (phase: string, details?: Record<string, any>) => void;
} {
  const events: PhaseEvent[] = [];
  return {
    events,
    phases: () => events.map((event) => event.phase),
    onPhase: (phase: string, details: Record<string, any> = {}) => {
      events.push({ phase, details });
    },
  };
}
