import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/**
 * ─── LANDMARK: LAUNCHER TEST SUPPORT ───────────────────────────────────────
 * Общая часть тестов `scripts/launcher.mjs`: типы экспортов модуля (JS без
 * .d.ts) и процессные помощники — фейковый `start.js` с health 200/503,
 * запуск лаунчера (включая fake-TTY для меню и подставной браузер),
 * ожидание вывода/health, свободный порт и уборка временных каталогов.
 * Вынесено из `launcher*.test.ts`, чтобы каждый файл укладывался в лимит
 * 400 строк.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(HERE, '../..');
export const LAUNCHER = path.join(ROOT, 'scripts', 'launcher.mjs');
export const FAKE_PASSWORD = 'fake-admin-pass-9f3c';

/** Нормализованный блок `backup` из `<data-dir>/launcher.json`. */
export interface LauncherBackupState {
  launches: number;
  lastReminderAt: string | null;
  lastBackupAt: string | null;
}

/** Разобранный `launcher.json`; старый файл без `backup` даёт нули. */
export interface LauncherState {
  port: number | null;
  version: string | null;
  updatedAt: string | null;
  backup: LauncherBackupState;
}

/** Записываемая форма `launcher.json`: необязательные даты опускаются. */
export interface LauncherStateFile {
  port: number;
  version: string | null;
  updatedAt: string;
  backup: {
    launches: number;
    lastReminderAt?: string;
    lastBackupAt?: string;
  };
}

/** Экспорты `scripts/launcher.mjs`, которые используются тестами. */
export interface Launcher {
  isNodeVersionSupported(version?: string): boolean;
  resolveDataDir(options?: Record<string, unknown>): {
    dataDir: string;
    source: string;
  };
  collectDataDirWarnings(options?: Record<string, unknown>): string[];
  isPathInside(parent: string, child: string, platform?: string): boolean;
  parsePortValue(raw: unknown): number | null;
  buildPortPlan(options?: Record<string, unknown>): {
    explicitPort: number | null;
    selectCandidates: number[];
    probeCandidates: number[];
  };
  selectPort(options: {
    explicitPort?: number | null;
    candidates?: number[];
    isFree: (port: number) => boolean | Promise<boolean>;
  }): Promise<number>;
  isPortFree(
    port: number,
    options?: { host?: string; timeoutMs?: number },
  ): Promise<boolean>;
  collectLanAddresses(interfaces?: Record<string, unknown>): string[];
  buildAccessUrls(options?: Record<string, unknown>): {
    lan: string[];
    loopback: string;
    primary: string;
    all: string[];
  };
  browserCommand(
    platform: string,
    url: string,
  ): { command: string; args: string[] };
  folderOpenCommand(
    platform: string,
    dir: string,
  ): { command: string; args: string[] };
  buildBrowserUrl(options?: {
    primary?: string | null;
    openConnect?: boolean;
  }): string;
  shouldOpenBrowser(options?: Record<string, unknown>): boolean;
  parseInitialAdminCredentials(text: string): {
    username: string;
    password: string;
    created: string | null;
  } | null;
  redactSecrets(text: string, secrets?: string[]): string;
  BACKUP_REMINDER_EVERY: number;
  BACKUP_REMINDER_MAX_AGE_DAYS: number;
  parseBackupState(raw: unknown): LauncherBackupState;
  isBackupStale(
    lastBackupAt: string | Date | null | undefined,
    options?: { now?: Date | string; maxAgeDays?: number },
  ): boolean;
  applyLaunchToBackup(options?: {
    backup?: unknown;
    now?: Date | string;
    every?: number;
    maxAgeDays?: number;
  }): { backup: LauncherBackupState; showReminder: boolean };
  buildBackupResetState(options?: { now?: Date | string }): LauncherBackupState;
  formatBackupReminder(options?: {
    headless?: boolean;
    dataDir?: string;
    scriptName?: string;
  }): string;
  parseLauncherState(raw: string): LauncherState | null;
  buildLauncherState(options: {
    port: number;
    version?: string | null;
    now?: Date | string;
    backup?: Partial<LauncherBackupState> | null;
  }): LauncherStateFile;
  serializeLauncherState(state: unknown): string;
  resolveConfigChoice(options: {
    env?: Record<string, string | undefined>;
    appDir: string;
    invocationCwd?: string;
    exists?: (file: string) => boolean;
  }): {
    source: string;
    configPath: string | null;
    envPatch: Record<string, string>;
    warnings: string[];
  };
  buildServerEnv(options: {
    baseEnv?: Record<string, string | undefined>;
    port: number;
    dataDir: string;
    appDir: string;
    invocationCwd?: string;
    configChoice?: unknown;
  }): {
    env: Record<string, string | undefined>;
    warnings: string[];
    config: { source: string; configPath: string | null };
  };
  parseArgs(argv?: string[]): {
    port: number | null;
    portable: boolean;
    dataDir: string | null;
    noOpen: boolean;
    headless: boolean;
    connect: boolean;
    openConnect: boolean;
    desktopAgent: boolean;
    help: boolean;
  };
  buildHelpText(): string;
  stopChild(
    child: unknown,
    tracker: {
      exitPromise: Promise<unknown>;
      exited: boolean;
      stopPromise?: Promise<unknown> | null;
    },
    options?: {
      graceMs?: number;
      fallbackMs?: number;
      killMs?: number;
      logFile?: string | null;
      platform?: string;
    },
  ): Promise<{ method: string; exited: boolean }>;
  SHUTDOWN_GRACE_MS: number;
  FALLBACK_GRACE_MS: number;
  KILL_GRACE_MS: number;
  resolveAppLayout(options: {
    launcherDir: string;
    exists?: (file: string) => boolean;
  }): { appDir: string; entry: string; kind: string };
  findUpgradeScript(
    appDir: string,
    kind: string,
    exists?: (file: string) => boolean,
  ): string | null;
  classifyHealth(
    status: number,
    body: unknown,
  ): { kind: string; status?: string; dataDirCheck?: string | null };
  probeHealth<T = { kind: string; httpStatus?: number }>(
    port: number,
    options?: {
      fetchImpl?: (
        url: string,
        init?: unknown,
      ) => Promise<{ status: number; text(): Promise<string> }>;
      timeoutMs?: number;
    },
  ): Promise<T>;
  findRunningInstance<T>(
    ports: number[],
    probe: (port: number) => T | Promise<T>,
  ): Promise<{ port: number; health: T } | null>;
  resolveBackupDir(options: Record<string, unknown>): string;
  findBackupScript(
    appDir: string,
    exists?: (file: string) => boolean,
  ): string | null;
  buildBackupArgs(options: { dataDir: string; backupDir: string }): string[];
  isBackupArchiveName(name: string): boolean;
  selectBackupArchives(names: string[]): string[];
  listBackupArchives(backupDir: string): {
    name: string;
    path: string;
    size: number | null;
    mtimeMs: number | null;
  }[];
  formatBytes(bytes: number): string;
  parseSha256Sidecar(
    text: string,
  ): { hash: string; fileName: string | null } | null;
  sha256File(filePath: string): string;
  verifyArchiveChecksum(archivePath: string): {
    status: string;
    expected?: string;
    actual?: string;
  };
  isSafeTarEntry(entry: string): boolean;
  validateTarListing(listing: string): {
    ok: boolean;
    entries: string[];
    unsafe: string[];
  };
  buildBeforeRestorePath(options: {
    dataDir: string;
    now?: Date;
    exists?: (file: string) => boolean;
  }): string;
  restoreBackup(options: {
    archivePath: string;
    dataDir: string;
    now?: Date;
    exists?: (file: string) => boolean;
    tarList?: (archivePath: string) => string | Promise<string>;
    tarExtract?: (
      archivePath: string,
      targetDir: string,
    ) => void | Promise<void>;
    checksum?: (
      archivePath: string,
    ) => { status: string } & Record<string, unknown>;
  }): Promise<{
    dataDir: string;
    archivePath: string;
    beforeRestore: string | null;
    entries: number;
    checksum: string;
  }>;
  tailLines(text: string, count?: number): string;
  readLogTail(filePath: string, count?: number, maxBytes?: number): string;
  collectWarnings(options: Record<string, unknown>): string[];
}

// ── временные каталоги и окружение ──────────────────────────────────────────

const temps: string[] = [];

/** Удалить все временные каталоги, созданные `tempDir` в этом файле тестов. */
export function cleanupLauncherTemps(): void {
  for (const dir of temps) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  temps.length = 0;
}

export function tempDir(prefix = 'dcs launcher-cli-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

const STRIP_ENV = [
  'DCS_DATA_DIR',
  'DCS_LAN',
  'DCS_EDGE',
  'DCS_CONFIG',
  'DCS_CONFIG_PATH',
  'DCS_COOKIE_SECURE',
  'DCS_COOKIE_INSECURE',
  'DCS_QUIET_ADMIN_CREDS',
  'DCS_AUTO_UPGRADE',
  'DCS_BACKUP_DIR',
  'DCS_BACKUP_KEEP',
  'PORT',
  'FAKE_HEALTH',
  'FAKE_MARKER',
  'FAKE_ENV_OUT',
  'FAKE_STOP_OUT',
  'FAKE_PASSWORD',
  'FAKE_IGNORE_IPC',
  'FAKE_IGNORE_SIGNALS',
  'FAKE_EXIT_AFTER_MS',
  'FAKE_HEALTH_FAIL_AFTER_MS',
  'UPGRADE_MARKER',
  'UPGRADE_EXIT',
];

/** Окружение процесса без унаследованных DCS_* и PORT, с явными overrides. */
export function baseEnv(
  extra: Record<string, string | undefined> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of STRIP_ENV) delete env[key];
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

// ── фейковое приложение и запуск лаунчера ───────────────────────────────────

/** Фейковый start.js: health 200/503, креды, env-снимок, метки старта/стопа. */
export function fakeStartSource(): string {
  return [
    "const http = require('node:http');",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const dataDir = process.env.DCS_DATA_DIR || path.join(process.cwd(), 'data');",
    'fs.mkdirSync(dataDir, { recursive: true });',
    "const lockFile = path.join(dataDir, '.instance.lock');",
    "fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }) + '\\n');",
    'function releaseLock() { try { const raw = JSON.parse(fs.readFileSync(lockFile, "utf8")); if (raw && raw.pid === process.pid) fs.unlinkSync(lockFile); } catch {} }',
    "process.on('exit', releaseLock);",
    "if (process.env.FAKE_MARKER) fs.appendFileSync(process.env.FAKE_MARKER, process.pid + '\\n');",
    'if (process.env.FAKE_ENV_OUT) fs.writeFileSync(process.env.FAKE_ENV_OUT, JSON.stringify({',
    '  NODE_ENV: process.env.NODE_ENV, HOSTNAME: process.env.HOSTNAME,',
    '  DCS_LAN: process.env.DCS_LAN, DCS_EDGE: process.env.DCS_EDGE,',
    '  PORT: process.env.PORT, DCS_DATA_DIR: process.env.DCS_DATA_DIR,',
    '  DCS_CONFIG_PATH: process.env.DCS_CONFIG_PATH,',
    '  DCS_QUIET_ADMIN_CREDS: process.env.DCS_QUIET_ADMIN_CREDS,',
    '  DCS_AUTO_UPGRADE: process.env.DCS_AUTO_UPGRADE,',
    '  cwd: process.cwd(),',
    '}, null, 2));',
    "const serverVersion = (() => { try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')).version || '0.49.0'; } catch { return '0.49.0'; } })();",
    "const creds = path.join(dataDir, '.initial-admin.txt');",
    'if (!fs.existsSync(creds) && process.env.FAKE_PASSWORD) {',
    "  fs.writeFileSync(creds, ['Digital Character Sheets — initial administrator', '', 'Admin panel: /admin', 'Login:       admin', 'Password:    ' + process.env.FAKE_PASSWORD, 'Created:     2026-12-15T00:00:00.000Z', ''].join('\\n'), { mode: 0o600 });",
    '}',
    "const degraded = process.env.FAKE_HEALTH === 'degraded';",
    'let firstHealthyAt = 0;',
    'const failAfter = Number(process.env.FAKE_HEALTH_FAIL_AFTER_MS || 0);',
    "console.log(JSON.stringify({ event: 'fake.start', port: process.env.PORT }));",
    'const server = http.createServer((req, res) => {',
    "  if (req.url === '/api/health') {",
    '    const now = Date.now();',
    '    if (failAfter > 0) {',
    '      if (firstHealthyAt === 0) firstHealthyAt = now;',
    '      if (now - firstHealthyAt >= failAfter) {',
    "        res.writeHead(500, { 'content-type': 'application/json' });",
    "        res.end(JSON.stringify({ status: 'error', checks: { dataDir: 'ok' } }));",
    '        return;',
    '      }',
    '    }',
    "    const body = degraded ? { status: 'degraded', checks: { dataDir: 'error' } } : { status: 'ok', version: serverVersion, checks: { dataDir: 'ok' } };",
    "    res.writeHead(degraded ? 503 : 200, { 'content-type': 'application/json' });",
    '    res.end(JSON.stringify(body));',
    '    return;',
    '  }',
    "  res.writeHead(404, { 'content-type': 'text/plain' });",
    "  res.end('not found');",
    '});',
    'let stopping = false;',
    'function stop(signal) {',
    '  if (stopping) return;',
    '  stopping = true;',
    '  releaseLock();',
    "  if (process.env.FAKE_STOP_OUT) fs.appendFileSync(process.env.FAKE_STOP_OUT, signal + '\\n');",
    "  console.log(JSON.stringify({ event: 'shutdown.start', signal }));",
    "  console.log(JSON.stringify({ event: 'fake.stop', signal }));",
    '  server.close(() => {',
    "    console.log(JSON.stringify({ event: 'shutdown.done', signal }));",
    '    process.exit(0);',
    '  });',
    '  if (typeof server.closeAllConnections === "function") server.closeAllConnections();',
    '  setTimeout(() => process.exit(0), 1000).unref();',
    '}',
    'const exitAfter = Number(process.env.FAKE_EXIT_AFTER_MS || 0);',
    'if (exitAfter > 0) setTimeout(() => process.exit(Number(process.env.FAKE_EXIT_CODE || 3)), exitAfter);',
    "if (process.env.FAKE_IGNORE_IPC !== '1') {",
    "  process.on('message', (message) => {",
    "    if (message && message.type === 'shutdown') stop('ipc');",
    '  });',
    "  process.on('disconnect', () => stop('disconnect'));",
    '}',
    "if (process.env.FAKE_IGNORE_SIGNALS !== '1') {",
    "  process.on('SIGTERM', () => stop('SIGTERM'));",
    "  process.on('SIGINT', () => stop('SIGINT'));",
    '}',
    "server.listen(Number(process.env.PORT), '0.0.0.0');",
  ].join('\n');
}

/** Временный «архив»: launcher.mjs, фейковый start.js, пресет и package.json. */
export function makeFakeApp(prefix = 'dcs launcher app-'): {
  appDir: string;
  launcher: string;
} {
  const appDir = tempDir(prefix);
  fs.copyFileSync(LAUNCHER, path.join(appDir, 'launcher.mjs'));
  // Desktop-агент грузится динамически и импортирует соседние модули: в
  // архивном (и фейковом) раскладе они лежат рядом с launcher.mjs.
  for (const name of [
    'desktop-protocol.mjs',
    'desktop-settings.mjs',
    'desktop-agent.mjs',
    'desktop-ops.mjs',
    'desktop-uninstall.mjs',
  ]) {
    const source = path.join(ROOT, 'scripts', name);
    if (fs.existsSync(source)) {
      fs.copyFileSync(source, path.join(appDir, name));
    }
  }
  fs.writeFileSync(path.join(appDir, 'start.js'), fakeStartSource());
  fs.writeFileSync(path.join(appDir, 'package.json'), '{"version":"9.9.9"}');
  fs.writeFileSync(path.join(appDir, 'dcs.config.private.example.json'), '{}');
  return { appDir, launcher: path.join(appDir, 'launcher.mjs') };
}

export interface RunResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export interface LauncherProc {
  child: ChildProcess;
  stdout(): string;
  stderr(): string;
  wait(timeoutMs?: number): Promise<RunResult>;
}

/** Копить stdout/stderr дочернего процесса для проверок и сообщений. */
export function collectOutput(child: ChildProcess): {
  stdout(): string;
  stderr(): string;
} {
  let out = '';
  let err = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    out += chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8');
  });
  return { stdout: () => out, stderr: () => err };
}

export function startLauncher(
  launcherPath: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): LauncherProc {
  const child = spawn(process.execPath, [launcherPath, ...args], {
    cwd: options.cwd ?? path.dirname(launcherPath),
    env: options.env ?? baseEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    // Своя группа процессов на POSIX: при аварийной уборке теста SIGKILL
    // по группе гасит и лаунчер, и его фейковый сервер (иначе сирота держит
    // порт и каталог). На Windows группа не используется.
    detached: process.platform !== 'win32',
  });
  const output = collectOutput(child);
  const wait = (timeoutMs = 20_000): Promise<RunResult> =>
    new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill('SIGKILL');
        reject(
          new Error(
            `timeout waiting launcher; stdout=${output.stdout()}\nstderr=${output.stderr()}`,
          ),
        );
      }, timeoutMs);
      child.once('close', (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({
          status: code,
          signal,
          stdout: output.stdout(),
          stderr: output.stderr(),
        });
      });
      child.once('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
    });
  return { child, ...output, wait };
}

export async function runLauncher(
  launcherPath: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
  } = {},
): Promise<RunResult> {
  return startLauncher(launcherPath, args, options).wait(options.timeoutMs);
}

// ── фейковый TTY (меню) и подставной браузер ────────────────────────────────

/** Preload для меню без pty: isTTY=true, setRawMode-заглушка, ввод из pipe. */
export const FAKE_TTY_PRELOAD = `// TTY без pty: меню видит терминал, ввод приходит из pipe.
process.stdin.isTTY = true;
process.stdout.isTTY = true;
process.stderr.isTTY = true;
if (typeof process.stdin.setRawMode !== 'function') {
  process.stdin.setRawMode = () => {};
}
if (typeof process.stdout.columns !== 'number') process.stdout.columns = 100;
`;

export interface MenuProc {
  child: ChildProcess;
  send(text: string): void;
  out(): string;
  err(): string;
  waitFor(marker: string, count?: number): Promise<void>;
  waitExit(timeoutMs?: number): Promise<RunResult>;
}

/** Запустить лаунчер в fake-TTY (меню) с вводом через pipe. */
export function startMenuLauncher(
  launcherPath: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): MenuProc {
  const preload = path.join(tempDir('dcs fake-tty-'), 'fake-tty.cjs');
  fs.writeFileSync(preload, FAKE_TTY_PRELOAD);
  const child = spawn(
    process.execPath,
    ['--require', preload, launcherPath, ...args],
    {
      cwd: options.cwd ?? path.dirname(launcherPath),
      env: options.env ?? baseEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    },
  );
  let out = '';
  let err = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    out += chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8');
  });
  const occurrences = (marker: string): number => out.split(marker).length - 1;
  const waitExit = (timeoutMs = 20_000): Promise<RunResult> =>
    new Promise((resolve, reject) => {
      if (child.exitCode !== null) {
        resolve({
          status: child.exitCode,
          signal: child.signalCode,
          stdout: out,
          stderr: err,
        });
        return;
      }
      const timer = setTimeout(() => {
        stopQuietly(child);
        reject(
          new Error(`timeout waiting menu exit; stdout=${out}\nstderr=${err}`),
        );
      }, timeoutMs);
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        resolve({ status: code, signal, stdout: out, stderr: err });
      });
    });
  return {
    child,
    send: (text) => {
      child.stdin?.write(text);
    },
    out: () => out,
    err: () => err,
    waitFor: async (marker, count = 1) => {
      await waitUntil(
        () => occurrences(marker) >= count,
        `menu output ${marker} (${count})`,
        20_000,
      );
    },
    waitExit,
  };
}

export interface FakeBrowser {
  /** Файл-маркер: подставной браузер пишет туда переданный URL. */
  marker: string;
  /** Окружение с подставным браузером первым в PATH. */
  env(extra?: Record<string, string | undefined>): NodeJS.ProcessEnv;
  url(): string | null;
}

/**
 * Подставной браузер (`xdg-open` на Linux, `open` на macOS): пишет URL в
 * маркер и выходит. На Windows `cmd /c start` так не подменить — null.
 */
export function fakeBrowser(prefix = 'dcs fake-browser-'): FakeBrowser | null {
  if (process.platform === 'win32') return null;
  const dir = tempDir(prefix);
  const marker = path.join(dir, 'browser.url');
  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  fs.writeFileSync(
    path.join(dir, command),
    `#!/bin/sh\nprintf '%s\\n' "$1" > "${marker}"\nexit 0\n`,
    { mode: 0o755 },
  );
  return {
    marker,
    env: (extra = {}) =>
      baseEnv({
        PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`,
        ...extra,
      }),
    url: () =>
      fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : null,
  };
}

// ── ожидание и порты ────────────────────────────────────────────────────────

export async function waitUntil(
  predicate: () => boolean | Promise<boolean>,
  label: string,
  timeoutMs = 12_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(100);
  }
  throw new Error(`timeout: ${label}`);
}

export async function waitForOutput(
  proc: LauncherProc,
  needle: string,
  timeoutMs = 12_000,
): Promise<void> {
  await waitUntil(
    () => proc.stdout().includes(needle),
    `stdout ${needle}`,
    timeoutMs,
  );
}

export async function waitForHealth(
  port: number,
  expected: 200 | 503,
  timeoutMs = 15_000,
): Promise<void> {
  await waitUntil(
    async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
          signal: AbortSignal.timeout(1000),
        });
        return response.status === expected;
      } catch {
        return false;
      }
    },
    `health ${expected} on ${port}`,
    timeoutMs,
  );
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '0.0.0.0', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

export function portBusy(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

export function markerCount(file: string): number {
  if (!fs.existsSync(file)) return 0;
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '').length;
}

export function stopQuietly(child: ChildProcess): void {
  // Группа лаунчера: даже если сам лаунчер уже убит/вышел, его фейковый
  // сервер мог остаться сиротой и держать порт. На POSIX добиваем группу.
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* группы уже нет */
    }
  }
  if (child.exitCode === null || child.signalCode === null) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* уже завершился */
    }
  }
}
