#!/usr/bin/env node
/**
 * ─── LANDMARK: TRAY SMOKE ───────────────────────────────────────────────────
 * Windows-smoke нативного трея из готового `win-x64` kit (или установленного
 * приложения): `dcs-tray.exe --background` поднимает скрытого агента и сервер,
 * второй экземпляр не создаёт второе дерево, `--shutdown` штатно гасит всё,
 * после чего не остаётся процессов/порта/лока, а в `server.log` есть
 * `shutdown.start`/`shutdown.done`.
 *
 * Запуск (Windows, из checkout, Node — из комплекта или системный):
 *   runtime\node.exe scripts\tray-smoke.mjs --app-dir <kit>
 *
 * Самодостаточен: только `node:*` (плюс `scripts/kit-smoke.mjs` из checkout),
 * временный `LOCALAPPDATA`/`APPDATA` (профиль пользователя не трогается),
 * никаких сетевых вызовов наружу. Коды выхода: 0 — успех; 1 — ошибка.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { waitForHealth, waitForPortFree } from './kit-smoke.mjs';

const HEALTH_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 120_000;
const PROCESS_TIMEOUT_MS = 30_000;
const EXIT_TIMEOUT_MS = 20_000;
const PORT_FREE_TIMEOUT_MS = 15_000;
const POLL_MS = 400;

const HELP = `Tray smoke: dcs-tray.exe из win-x64 kit/установленного приложения.

Запуск:
  runtime\\node.exe scripts\\tray-smoke.mjs --app-dir <kit> [--keep]
  node scripts\\tray-smoke.mjs --app-dir <kit> --help

Аргументы:
  --app-dir DIR   каталог приложения с dcs-tray.exe, launcher.mjs, start.js и runtime\\node.exe
  --keep          не удалять временный LOCALAPPDATA и логи (отладка/артефакты CI)
  -h, --help      эта справка

Проверки:
  * --background: трей, агент (--desktop-agent) и сервер (start.js) живы, health 200,
    версия совпадает с package.json; у трея нет видимого окна;
  * второй --background не создаёт второе дерево и выходит 0;
  * --shutdown: код 0, процессы исчезли, порт свободен, .instance.lock снят,
    в server.log есть shutdown.start/shutdown.done и нет shutdown.fallback;
  * повторный --shutdown без приложения — код 0.

Временный LOCALAPPDATA/APPDATA удаляется в конце (кроме --keep). Пароли не
печатаются; при ошибке показываются отредактированные хвосты логов.
`;

export class TraySmokeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TraySmokeError';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export function parseTraySmokeArgs(argv, { cwd = process.cwd() } = {}) {
  const args = { appDir: path.resolve(cwd), keep: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') return { ...args, help: true };
    if (arg === '--keep') {
      args.keep = true;
      continue;
    }
    if (arg === '--app-dir' || arg.startsWith('--app-dir=')) {
      const value =
        arg === '--app-dir' ? argv[index + 1] : arg.slice('--app-dir='.length);
      if (arg === '--app-dir') index += 1;
      if (!value || value.startsWith('--')) {
        throw new TraySmokeError(
          '--app-dir требует путь к каталогу приложения',
        );
      }
      args.appDir = path.resolve(cwd, value);
      continue;
    }
    throw new TraySmokeError(`неизвестный аргумент: ${arg} (см. --help)`);
  }
  return args;
}

/** Окружение smoke: изолированные LOCALAPPDATA/APPDATA, без наследия DCS_*. */
export function buildTraySmokeEnv(baseEnv, workRoot) {
  const env = { ...baseEnv };
  for (const key of [
    'DCS_DATA_DIR',
    'DCS_BACKUP_DIR',
    'DCS_CONFIG',
    'DCS_CONFIG_PATH',
    'DCS_LAN',
    'DCS_EDGE',
    'DCS_COOKIE_SECURE',
    'DCS_COOKIE_INSECURE',
    'DCS_QUIET_ADMIN_CREDS',
    'DCS_AUTO_UPGRADE',
    'PORT',
  ]) {
    delete env[key];
  }
  env.LOCALAPPDATA = path.join(workRoot, 'LocalAppData');
  env.APPDATA = path.join(workRoot, 'AppData', 'Roaming');
  return env;
}

/** Заготовить desktop.json временного профиля: `firstRunSeen=true`. */
export function seedTraySmokeSettings(localAppData) {
  const desktopDir = path.join(localAppData, 'DigitalCharsheets');
  fs.mkdirSync(desktopDir, { recursive: true });
  const file = path.join(desktopDir, 'desktop.json');
  fs.writeFileSync(
    file,
    `${JSON.stringify({ version: 1, firstRunSeen: true }, null, 2)}\n`,
  );
  return file;
}

/** Снимок процессов, чей exe лежит внутри appDir (PowerShell/CIM). */
function snapshotWindowsProcesses(appDir) {
  const escaped = appDir.replace(/'/g, "''");
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    `$root = '${escaped}'`,
    '$out = @()',
    'foreach ($p in @(Get-CimInstance Win32_Process)) {',
    '  if ($p.ExecutablePath -and $p.ExecutablePath.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {',
    '    $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue',
    '    $w = 0',
    '    if ($gp) { $w = [int64]$gp.MainWindowHandle }',
    '    $out += [pscustomobject]@{ pid = [int]$p.ProcessId; name = [string]$p.Name; path = [string]$p.ExecutablePath; cmd = [string]$p.CommandLine; window = $w }',
    '  }',
    '}',
    'ConvertTo-Json -InputObject @($out) -Compress',
  ].join('\n');
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      timeout: PROCESS_TIMEOUT_MS,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  if (result.error) {
    throw new TraySmokeError(
      `не удалось получить список процессов: ${result.error.message}`,
    );
  }
  const raw = `${result.stdout ?? ''}`.replace(/^\uFEFF/, '').trim();
  if (!raw) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new TraySmokeError(
      `PowerShell вернул не JSON (код ${result.status}): ${raw.slice(0, 300)}`,
    );
  }
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  return (
    list
      .map((item) => ({
        pid: Number(item.pid),
        name: String(item.name ?? ''),
        path: String(item.path ?? ''),
        cmd: String(item.cmd ?? ''),
        window: Number(item.window ?? 0),
      }))
      // Сам smoke может быть запущен runtime\node.exe из kit (README/CI так и
      // делают): его exe лежит в appDir, но это не процесс дерева трея.
      // Без исключения waitForNoAppProcesses ждёт исчезновения себя, а
      // killLeftovers убивает сам smoke до печати ошибки (silent exit 1).
      .filter((proc) => proc.pid !== process.pid)
  );
}

/**
 * Классифицировать процессы приложения. Возвращает трей, агента, сервер и
 * прочие процессы из appDir; `others` — неожиданные (например, лишний node).
 */
export function classifyTrayProcesses(processes) {
  const tray = [];
  const agents = [];
  const servers = [];
  const others = [];
  for (const proc of processes) {
    const name = proc.name.toLowerCase();
    const cmd = proc.cmd ?? '';
    if (
      name === 'dcs-tray.exe' ||
      /[\\/]dcs-tray\.exe$/i.test(proc.path ?? '')
    ) {
      tray.push(proc);
    } else if (
      name === 'node.exe' &&
      /--desktop-agent\b/.test(cmd) &&
      /launcher\.mjs\b/i.test(cmd)
    ) {
      agents.push(proc);
    } else if (
      name === 'node.exe' &&
      /(?:^|[\\/ "'])start\.js(?:\s|$|["'])/i.test(cmd)
    ) {
      servers.push(proc);
    } else if (name !== 'setup.exe' && name !== 'uninstall.exe') {
      others.push(proc);
    }
  }
  return { tray, agents, servers, others };
}

/** Асинхронное ожидание готовности трея: 1 трей + 1 агент + 1 сервер. */
async function waitForTrayReadyAsync(appDir, timeoutMs = HEALTH_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let last = 'процессов ещё нет';
  while (Date.now() < deadline) {
    const processes = snapshotWindowsProcesses(appDir);
    const { tray, agents, servers, others } = classifyTrayProcesses(processes);
    last = `tray=${tray.length}, agents=${agents.length}, servers=${servers.length}, others=${others.length}`;
    if (tray.length >= 1 && agents.length === 1 && servers.length === 1) {
      return { tray, agents, servers, others, processes };
    }
    await sleep(POLL_MS);
  }
  throw new TraySmokeError(
    `трей не поднял дерево за ${Math.round(timeoutMs / 1000)} с: ${last}`,
  );
}

async function waitForNoAppProcesses(appDir, timeoutMs = EXIT_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  let last = [];
  while (Date.now() < deadline) {
    last = snapshotWindowsProcesses(appDir);
    if (last.length === 0) return;
    await sleep(POLL_MS);
  }
  throw new TraySmokeError(
    `после остановки остались процессы: ${last.map((p) => `${p.name}(${p.pid})`).join(', ')}`,
  );
}

function runTrayCli(trayExe, args, env) {
  return new Promise((resolve) => {
    const child = spawn(trayExe, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* уже завершился */
      }
    }, STOP_TIMEOUT_MS);
    child.once('error', (error) => {
      clearTimeout(timer);
      resolve({
        code: null,
        signal: null,
        error: error.message,
        stdout,
        stderr,
      });
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, error: null, stdout, stderr });
    });
  });
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function waitForServerInfo(env) {
  const localAppData = env.LOCALAPPDATA;
  const desktopFile = path.join(
    localAppData,
    'DigitalCharsheets',
    'desktop.json',
  );
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let last = 'desktop.json ещё не записан';
  while (Date.now() < deadline) {
    const desktop = readJsonFile(desktopFile);
    const dataDir = desktop?.effectiveDataDir;
    if (dataDir) {
      const launcher = readJsonFile(path.join(dataDir, 'launcher.json'));
      const port = Number(launcher?.port);
      if (Number.isInteger(port) && port > 0) {
        return { desktop, dataDir, port, launcher };
      }
      last = `launcher.json в ${dataDir} без порта`;
    }
    await sleep(POLL_MS);
  }
  throw new TraySmokeError(
    `сервер не записал desktop.json/launcher.json за ${Math.round(HEALTH_TIMEOUT_MS / 1000)} с: ${last}`,
  );
}

function readAppVersion(appDir) {
  try {
    return readJsonFile(path.join(appDir, 'package.json'))?.version ?? null;
  } catch {
    return null;
  }
}

function readLogTail(file, maxBytes = 8192) {
  try {
    const size = fs.statSync(file).size;
    const start = Math.max(0, size - maxBytes);
    const fd = fs.openSync(file, 'r');
    try {
      const buffer = Buffer.alloc(size - start);
      fs.readSync(fd, buffer, 0, buffer.length, start);
      return buffer.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function readInitialAdminPassword(dataDir) {
  try {
    const text = fs.readFileSync(
      path.join(dataDir, '.initial-admin.txt'),
      'utf8',
    );
    const match = /^Password:\s*(.+)$/m.exec(text);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function redact(text, secret) {
  if (!secret) return text;
  return text.split(secret).join('***');
}

function printLogs(env, dataDir, secret) {
  const localAppData = env.LOCALAPPDATA;
  const files = [
    path.join(localAppData, 'DigitalCharsheets', 'tray.log'),
    path.join(localAppData, 'DigitalCharsheets', 'desktop-agent.log'),
    dataDir ? path.join(dataDir, 'logs', 'server.log') : null,
  ].filter(Boolean);
  for (const file of files) {
    const tail = readLogTail(file);
    if (!tail.trim()) continue;
    console.error(`[tray-smoke] --- ${path.basename(file)} (хвост) ---`);
    console.error(redact(tail, secret).trim());
  }
}

function killLeftovers(appDir) {
  let processes = [];
  try {
    processes = snapshotWindowsProcesses(appDir);
  } catch {
    return;
  }
  for (const proc of processes) {
    if (proc.pid === process.pid || proc.pid === process.ppid) continue;
    spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  }
}

async function main(argv) {
  const args = parseTraySmokeArgs(argv);
  if (args.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (process.platform !== 'win32') {
    throw new TraySmokeError(
      'tray-smoke запускается только на Windows (нужен dcs-tray.exe и Win32-процессы)',
    );
  }
  const appDir = args.appDir;
  const trayExe = path.join(appDir, 'dcs-tray.exe');
  for (const required of [
    'dcs-tray.exe',
    'launcher.mjs',
    'start.js',
    'package.json',
    'runtime\\node.exe',
  ]) {
    if (!fs.existsSync(path.join(appDir, ...required.split('\\')))) {
      throw new TraySmokeError(
        `в ${appDir} нет ${required} — это не win-x64 kit приложения`,
      );
    }
  }
  const expectedVersion = readAppVersion(appDir);
  if (!expectedVersion) {
    throw new TraySmokeError(`в ${appDir}\\package.json нет version`);
  }

  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-tray-smoke-'));
  const env = buildTraySmokeEnv(process.env, workRoot);
  let dataDir = null;
  let secret = null;
  let failure = null;
  let trayChild = null;
  try {
    console.log(`[tray-smoke] kit: ${appDir}`);
    console.log(`[tray-smoke] временный LOCALAPPDATA: ${env.LOCALAPPDATA}`);
    // Smoke проверяет жизненный цикл трея, а не первый вход: в свежем
    // профиле трей этапа 4 показал бы модальный диалог первого входа.
    seedTraySmokeSettings(env.LOCALAPPDATA);

    trayChild = spawn(trayExe, ['--background'], {
      cwd: appDir,
      env,
      stdio: 'ignore',
      windowsHide: true,
    });
    let trayExited = null;
    trayChild.once('exit', (code, signal) => {
      trayExited = { code, signal };
    });

    const tree = await waitForTrayReadyAsync(appDir);
    if (trayExited) {
      throw new TraySmokeError(
        `трей завершился до готовности сервера: код ${trayExited.code ?? '?'}, сигнал ${trayExited.signal ?? '—'}`,
      );
    }
    const trayWindow = tree.tray.find((proc) => proc.window !== 0);
    if (trayWindow) {
      throw new TraySmokeError(
        `у трея есть видимое окно (MainWindowHandle=${trayWindow.window}); трей не должен появляться в панели задач`,
      );
    }
    console.log(
      `[tray-smoke] ok   дерево процессов: трей PID ${tree.tray.map((p) => p.pid).join(',')}, ` +
        `агент PID ${tree.agents.map((p) => p.pid).join(',')}, сервер PID ${tree.servers.map((p) => p.pid).join(',')}`,
    );

    const info = await waitForServerInfo(env);
    dataDir = info.dataDir;
    secret = readInitialAdminPassword(dataDir);
    await waitForHealth({
      baseUrl: `http://127.0.0.1:${info.port}`,
      timeoutMs: HEALTH_TIMEOUT_MS,
      shouldAbort: () =>
        trayExited
          ? `трей завершился до health 200 (код ${trayExited.code ?? '?'})`
          : null,
    });
    const versionResponse = await fetch(
      `http://127.0.0.1:${info.port}/api/version`,
      { signal: AbortSignal.timeout(10_000) },
    );
    const appInfo = await versionResponse.json();
    if (appInfo?.version !== expectedVersion) {
      throw new TraySmokeError(
        `версия сервера ${appInfo?.version ?? '?'} не совпадает с package.json (${expectedVersion})`,
      );
    }
    const lockFile = path.join(dataDir, '.instance.lock');
    if (!fs.existsSync(lockFile)) {
      throw new TraySmokeError(
        `сервер не удерживает data-dir: нет ${lockFile}`,
      );
    }
    console.log(
      `[tray-smoke] ok   health 200, версия ${expectedVersion}, порт ${info.port}, data-dir ${dataDir}`,
    );

    // Второй экземпляр: не создаёт второе дерево и не открывает браузер.
    const second = await runTrayCli(trayExe, ['--background'], env);
    if (second.error || second.code !== 0) {
      throw new TraySmokeError(
        `второй --background завершился неуспешно: код ${second.code ?? '?'}` +
          `${second.error ? `, ошибка ${second.error}` : ''}${second.stderr ? `, stderr: ${second.stderr.trim().slice(0, 300)}` : ''}`,
      );
    }
    const afterSecond = snapshotWindowsProcesses(appDir);
    const secondTree = classifyTrayProcesses(afterSecond);
    if (
      secondTree.tray.length !== 1 ||
      secondTree.agents.length !== 1 ||
      secondTree.servers.length !== 1
    ) {
      throw new TraySmokeError(
        `второй запуск изменил дерево: tray=${secondTree.tray.length}, agents=${secondTree.agents.length}, servers=${secondTree.servers.length}`,
      );
    }
    console.log(
      '[tray-smoke] ok   второй --background не создал второе дерево и вышел 0',
    );

    // Штатная остановка через --shutdown.
    const shutdown = await runTrayCli(
      trayExe,
      ['--shutdown', '--app-dir', appDir],
      env,
    );
    if (shutdown.error || shutdown.code !== 0) {
      throw new TraySmokeError(
        `--shutdown завершился неуспешно: код ${shutdown.code ?? '?'}` +
          `${shutdown.error ? `, ошибка ${shutdown.error}` : ''}${shutdown.stderr ? `, stderr: ${shutdown.stderr.trim().slice(0, 300)}` : ''}`,
      );
    }
    await waitForNoAppProcesses(appDir);
    if (!(await waitForPortFree(info.port, PORT_FREE_TIMEOUT_MS))) {
      throw new TraySmokeError(
        `порт ${info.port} всё ещё занят после --shutdown`,
      );
    }
    if (fs.existsSync(lockFile)) {
      throw new TraySmokeError(
        `.instance.lock не снят после остановки: ${lockFile}`,
      );
    }
    const serverLog = readLogTail(
      path.join(dataDir, 'logs', 'server.log'),
      64 * 1024,
    );
    if (
      !serverLog.includes('"event":"shutdown.start"') ||
      !serverLog.includes('"event":"shutdown.done"')
    ) {
      throw new TraySmokeError(
        `в server.log нет shutdown.start/shutdown.done: ${path.join(dataDir, 'logs', 'server.log')}`,
      );
    }
    if (serverLog.includes('shutdown.fallback')) {
      throw new TraySmokeError(
        'в server.log есть shutdown.fallback: штатная остановка ушла в fallback',
      );
    }
    if (
      !fs.existsSync(
        path.join(env.LOCALAPPDATA, 'DigitalCharsheets', 'desktop.json'),
      )
    ) {
      throw new TraySmokeError('desktop.json исчез после остановки');
    }
    console.log(
      `[tray-smoke] ok   --shutdown -> 0, процессы завершены, порт ${info.port} свободен, shutdown.start/done в логе`,
    );

    // Повторный --shutdown при остановленном приложении — успех 0.
    const secondShutdown = await runTrayCli(
      trayExe,
      ['--shutdown', '--app-dir', appDir],
      env,
    );
    if (secondShutdown.error || secondShutdown.code !== 0) {
      throw new TraySmokeError(
        `повторный --shutdown без приложения вернул код ${secondShutdown.code ?? '?'}`,
      );
    }
    console.log('[tray-smoke] ok   повторный --shutdown без приложения -> 0');
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
  } finally {
    if (trayChild && trayChild.exitCode === null) {
      try {
        trayChild.kill();
      } catch {
        /* уже завершился */
      }
    }
    if (failure) {
      killLeftovers(appDir);
      printLogs(env, dataDir, secret);
    }
    if (args.keep) {
      console.log(`[tray-smoke] временный каталог сохранён: ${workRoot}`);
    } else {
      killLeftovers(appDir);
      fs.rmSync(workRoot, { recursive: true, force: true });
    }
  }
  if (failure) {
    console.error(`[tray-smoke] ОШИБКА: ${redact(failure.message, secret)}`);
    return 1;
  }
  console.log(`[tray-smoke] OK: ${appDir}`);
  return 0;
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`[tray-smoke] ОШИБКА: ${errorMessage(error)}`);
      process.exitCode = 1;
    },
  );
}
