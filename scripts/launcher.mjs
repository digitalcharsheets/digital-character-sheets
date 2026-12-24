#!/usr/bin/env node
/**
 * ============================================================================
 *  launcher.mjs — лаунчер Digital Character Sheets для L1/L2 и архива L0
 * ============================================================================
 *
 *  Один Node-скрипт без внешних зависимостей (`node:*` only): поднимает
 *  сервер из распакованного архива, выбирает свободный порт, настраивает
 *  LAN-окружение, показывает адреса и первые креды, открывает браузер на
 *  LAN-адресе (с `--open-connect` — на `/connect`) и даёт меню управления
 *  (старт/стоп/перезапуск, бэкап, восстановление, логи, папка данных).
 *
 *  В архиве лежит рядом с `start.js` как `launcher.mjs`; обёртки
 *  `start.cmd`/`start.command`/`start.sh` вызывают его. В чекауте
 *  репозитория (`scripts/launcher.mjs`) запускается через `scripts/start.mjs`,
 *  чтобы поведение можно было проверить без сборки архива.
 *
 *  Режимы:
 *    • по умолчанию (TTY) — запуск, сводка, браузер на LAN-адресе и меню;
 *    • `--open-connect` — браузер открывает `<LAN-адрес>/connect` вместо `/`
 *      (в том числе у уже запущенного экземпляра);
 *    • `--headless` — foreground без меню и браузера, сигналы пересылаются
 *      серверу (для CI и L2-оболочки);
 *    • `--connect` — печатает адреса для подключения и выходит (без QR;
 *      сервер не запускает, браузер не открывает);
 *    • `--no-open` — меню без браузера;
 *    • `--help` — справка.
 *
 *  Инварианты:
 *    • второй сервер на том же каталоге данных не запускается: health на
 *      сохранённом/дефолтных портах и `launcher.json`; при 200 открывается
 *      существующий адрес (с `--open-connect` — `/connect`), при 503
 *      показывается `checks.dataDir` и причина;
 *    • пароль первого администратора читается только из
 *      `<data-dir>/.initial-admin.txt` и печатается в консоль; в `launcher.json`
 *      и `<data-dir>/logs/server.log` он не пишется (серверу ставится
 *      `DCS_QUIET_ADMIN_CREDS=1`);
 *    • счётчик успешных запусков и напоминание о бэкапе живут в
 *      `<data-dir>/launcher.json` (блок `backup`), а не в репозитории;
 *      напоминание показывается не чаще каждого 10-го успешного старта и
 *      только если бэкапа не было или последний старше 14 дней; при уже
 *      запущенном экземпляре счётчик не растёт, а меню «Бэкап»/«Восстановить»
 *      обновляет `lastBackupAt` и сбрасывает счётчик;
 *    • старый data-dir при восстановлении не удаляется: переносится в
 *      `<data-dir>.before-restore-*`; при ошибке распаковки возвращается на
 *      место;
 *    • относительные пользовательские пути (`--data-dir`, `DCS_DATA_DIR`,
 *      `DCS_CONFIG_PATH`, `DCS_BACKUP_DIR`) считаются от каталога, из которого
 *      запущен лаунчер; пути с пробелами и кириллицей поддерживаются.
 *
 *  Связано: scripts/release/templates/RUNNING.md (§7.3, §9, §11–12),
 *           docs/lan.md (Bundled L1 kit), scripts/dcs-backup.mjs,
 *           src/lib/startup.ts (DCS_QUIET_ADMIN_CREDS).
 * ============================================================================
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  accessSync,
  appendFileSync,
  closeSync,
  existsSync,
  constants as fsConstants,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { createServer, isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// ── константы ───────────────────────────────────────────────────────────────

export const MIN_NODE_VERSION = '22.12';
export const DEFAULT_PORT = 3000;
export const FIRST_SCAN_PORT = 3000;
export const LAST_SCAN_PORT = 3010;
export const READY_TIMEOUT_MS = 60_000;
export const HEALTH_TIMEOUT_MS = 1500;
export const HEALTH_POLL_MS = 350;
/** Сколько ждать штатного выхода по IPC до сигнала/принудительного завершения. */
export const SHUTDOWN_GRACE_MS = 10_000;
/** Сколько ждать выхода после fallback-сигнала (POSIX, старый сервер). */
export const FALLBACK_GRACE_MS = 2_000;
/** Сколько ждать после принудительного kill, прежде чем сдаться. */
export const KILL_GRACE_MS = 3_000;
export const STOP_GRACE_MS =
  SHUTDOWN_GRACE_MS + FALLBACK_GRACE_MS + KILL_GRACE_MS;
export const LOG_TAIL_LINES = 60;
export const LOG_TAIL_BYTES = 256 * 1024;
export const DEFAULT_CONFIG_PATH = './dcs.config.private.example.json';
export const INITIAL_ADMIN_FILE = '.initial-admin.txt';
export const LAUNCHER_STATE_FILE = 'launcher.json';
export const SERVER_LOG_FILE = 'server.log';
export const QUIET_ADMIN_CREDS_ENV = 'DCS_QUIET_ADMIN_CREDS';
/** Напоминание о бэкапе: не чаще каждого N-го успешного запуска… */
export const BACKUP_REMINDER_EVERY = 10;
/** …и только если бэкапа не было или последний старше стольких дней. */
export const BACKUP_REMINDER_MAX_AGE_DAYS = 14;

/** Ошибка лаунчера с сообщением для оператора (без стектрейса). */
export class LauncherError extends Error {
  /**
   * @param {string} message
   * @param {string | null} [code] машинный код для агента/UI (например, port_busy)
   */
  constructor(message, code = null) {
    super(message);
    this.name = 'LauncherError';
    this.code = code;
  }
}

// ── мелкие помощники ────────────────────────────────────────────────────────

function envString(env, key) {
  const value = env?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function platformPath(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function uniquePorts(list) {
  const result = [];
  const seen = new Set();
  for (const value of list) {
    if (!Number.isInteger(value) || value < 1 || value > 65535) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

function portRange(start = FIRST_SCAN_PORT, end = LAST_SCAN_PORT) {
  const result = [];
  for (let port = start; port <= end; port += 1) result.push(port);
  return result;
}

function errorCode(error) {
  return error?.code ?? error?.message ?? String(error);
}

// ── Node.js и раскладка приложения ──────────────────────────────────────────

/**
 * Разобрать версию Node.js (`22.12.0`, `v24.1.0`) в [major, minor] или null.
 * @param {string} [version]
 * @returns {[number, number] | null}
 */
export function parseNodeVersion(version = process.versions.node) {
  if (typeof version !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2])];
}

/** Поддерживается ли версия Node.js (>= 22.12, как в package.json engines). */
export function isNodeVersionSupported(version = process.versions.node) {
  const parsed = parseNodeVersion(version);
  if (!parsed) return false;
  const [major, minor] = parsed;
  const [minMajor, minMinor] = MIN_NODE_VERSION.split('.').map(Number);
  return major > minMajor || (major === minMajor && minor >= minMinor);
}

/**
 * Найти папку приложения и точку входа. В архиве `launcher.mjs` лежит рядом
 * с `start.js`/`server.js`; в чекауте репозитория — в `scripts/` рядом с
 * `start.mjs`, который запускает `next start` из корня.
 *
 * @param {{ launcherDir: string, exists?: (file: string) => boolean }} options
 * @returns {{ appDir: string, entry: string, kind: 'archive' | 'repo' }}
 */
export function resolveAppLayout({ launcherDir, exists = existsSync } = {}) {
  if (!launcherDir) throw new LauncherError('не передан каталог лаунчера');
  if (exists(path.join(launcherDir, 'start.js'))) {
    return { appDir: launcherDir, entry: 'start.js', kind: 'archive' };
  }
  if (exists(path.join(launcherDir, 'server.js'))) {
    return { appDir: launcherDir, entry: 'server.js', kind: 'archive' };
  }
  const parent = path.dirname(launcherDir);
  if (
    path.basename(launcherDir) === 'scripts' &&
    exists(path.join(parent, 'package.json')) &&
    exists(path.join(launcherDir, 'start.mjs'))
  ) {
    return {
      appDir: parent,
      entry: path.join('scripts', 'start.mjs'),
      kind: 'repo',
    };
  }
  throw new LauncherError(
    `не найден start.js или server.js рядом с launcher.mjs (${launcherDir}). ` +
      'Запустите start.cmd / start.command / start.sh из распакованного архива ' +
      'или распакуйте архив целиком.',
  );
}

/**
 * Найти офлайн-конвертер рядом с приложением: в архиве он `ops/`, в
 * чекауте — `scripts/`. Старый архив без `ops/` не блокируем: тогда
 * обновление делает сам `start.js`/`start.mjs` или оператор вручную.
 */
export function findUpgradeScript(appDir, kind, exists = existsSync) {
  const relative =
    kind === 'repo'
      ? path.join('scripts', 'data-upgrade.mjs')
      : path.join('ops', 'data-upgrade.mjs');
  const file = path.join(appDir, relative);
  return exists(file) ? file : null;
}

function autoUpgradeDisabled(env) {
  const raw = env?.DCS_AUTO_UPGRADE;
  return (
    typeof raw === 'string' &&
    ['0', 'false', 'off', 'no'].includes(raw.trim().toLowerCase())
  );
}

// ── каталог данных ──────────────────────────────────────────────────────────

/**
 * Каталог данных по умолчанию и переопределения:
 * `--data-dir` > `--portable` > `DCS_DATA_DIR` > профиль пользователя.
 * Относительные пользовательские пути считаются от каталога запуска.
 *
 * @param {{
 *   platform?: string,
 *   env?: Record<string, string | undefined>,
 *   homedir?: string,
 *   appDir?: string,
 *   invocationCwd?: string,
 *   dataDirFlag?: string | null,
 *   portable?: boolean,
 * }} [options]
 * @returns {{ dataDir: string, source: 'flag' | 'portable' | 'env' | 'default' }}
 */
export function resolveDataDir({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  appDir = process.cwd(),
  invocationCwd = process.cwd(),
  dataDirFlag = null,
  portable = false,
} = {}) {
  const p = platformPath(platform);
  const flag = typeof dataDirFlag === 'string' ? dataDirFlag.trim() : '';
  if (flag) {
    return { dataDir: p.resolve(invocationCwd, flag), source: 'flag' };
  }
  if (portable) {
    return { dataDir: p.resolve(appDir, 'data'), source: 'portable' };
  }
  const envDir = envString(env, 'DCS_DATA_DIR');
  if (envDir) {
    return { dataDir: p.resolve(invocationCwd, envDir), source: 'env' };
  }
  if (platform === 'win32') {
    const local =
      envString(env, 'LOCALAPPDATA') ??
      envString(env, 'LocalAppData') ??
      p.join(homedir, 'AppData', 'Local');
    return {
      dataDir: p.resolve(local, 'DigitalCharsheets', 'data'),
      source: 'default',
    };
  }
  if (platform === 'darwin') {
    return {
      dataDir: p.resolve(
        homedir,
        'Library',
        'Application Support',
        'DigitalCharsheets',
        'data',
      ),
      source: 'default',
    };
  }
  const xdg = envString(env, 'XDG_DATA_HOME');
  const base =
    xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, '.local', 'share');
  return {
    dataDir: p.resolve(base, 'digital-charsheets', 'data'),
    source: 'default',
  };
}

/** Находится ли `child` внутри `parent` (включая равенство). */
export function isPathInside(parent, child, platform = process.platform) {
  const p = platformPath(platform);
  const parentAbs = p.resolve(parent);
  const childAbs = p.resolve(child);
  const caseInsensitive =
    platform === 'win32' || platform === 'darwin'
      ? (value) => value.toLowerCase()
      : (value) => value;
  const relative = p.relative(
    caseInsensitive(parentAbs),
    caseInsensitive(childAbs),
  );
  return (
    relative === '' ||
    (!relative.startsWith(`..${p.sep}`) &&
      relative !== '..' &&
      !p.isAbsolute(relative))
  );
}

/**
 * Предупреждения о выбранном каталоге данных: внутри папки приложения (кроме
 * осознанного `--portable`) и в OneDrive/Desktop на Windows.
 */
export function collectDataDirWarnings({
  dataDir,
  appDir,
  platform = process.platform,
  source = 'default',
} = {}) {
  const warnings = [];
  if (typeof dataDir !== 'string' || dataDir === '') return warnings;
  if (
    source !== 'portable' &&
    typeof appDir === 'string' &&
    appDir !== '' &&
    isPathInside(appDir, dataDir, platform)
  ) {
    warnings.push(
      'Каталог данных находится внутри папки приложения: при замене архива ' +
        'данные можно потерять. Оставьте профиль пользователя, укажите ' +
        '--data-dir вне папки или используйте --portable осознанно.',
    );
  }
  if (
    platform === 'win32' &&
    /(^|[\\/])(OneDrive|Desktop|Рабочий стол)([\\/]|$)/i.test(dataDir)
  ) {
    warnings.push(
      'Каталог данных в OneDrive или Desktop: синхронизация и права могут ' +
        'повредить данные; выберите локальный путь вне синхронизируемых папок.',
    );
  }
  return warnings;
}

// ── порт и single-instance ──────────────────────────────────────────────────

/** Порт из строки/числа: целое 1..65535 или null. */
export function parsePortValue(raw) {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1 && raw <= 65535 ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return null;
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

/**
 * План портов: явный `--port` — только он; иначе `PORT` из окружения,
 * сохранённый в launcher.json и диапазон 3000..3010. Для проверки health
 * дополнительно пробуются все эти порты, включая явный.
 *
 * @param {{ cliPort?: number | null, envPort?: number | null, savedPort?: number | null, scanStart?: number, scanEnd?: number }} [options]
 */
export function buildPortPlan({
  cliPort = null,
  envPort = null,
  savedPort = null,
  scanStart = FIRST_SCAN_PORT,
  scanEnd = LAST_SCAN_PORT,
} = {}) {
  const range = portRange(scanStart, scanEnd);
  const explicitPort =
    cliPort === null || cliPort === undefined ? null : parsePortValue(cliPort);
  const preferred = uniquePorts([envPort, savedPort]);
  const probeCandidates = uniquePorts([explicitPort, ...preferred, ...range]);
  if (explicitPort !== null) {
    return { explicitPort, selectCandidates: [explicitPort], probeCandidates };
  }
  return {
    explicitPort: null,
    selectCandidates: uniquePorts([...preferred, ...range]),
    probeCandidates,
  };
}

/** Свободен ли порт для bind на 0.0.0.0 (сервер слушает все интерфейсы). */
export function isPortFree(port, { host = '0.0.0.0', timeoutMs = 1200 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const server = createServer();
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (server.listening) {
        try {
          server.close();
        } catch {
          /* уже закрыт */
        }
      }
      resolve(value);
    };
    server.unref();
    server.once('error', () => finish(false));
    server.once('listening', () => finish(true));
    timer = setTimeout(() => finish(false), timeoutMs);
    timer.unref?.();
    try {
      server.listen({ port, host, exclusive: true });
    } catch {
      finish(false);
    }
  });
}

/**
 * Выбрать порт: явный `--port` обязан быть свободен; в авторежиме берётся
 * первый свободный из кандидатов. `isFree` инжектируется для тестов.
 *
 * @param {{ explicitPort?: number | null, candidates?: number[], isFree: (port: number) => Promise<boolean> | boolean }} options
 * @returns {Promise<number>}
 */
export async function selectPort({
  explicitPort = null,
  candidates = [],
  isFree,
} = {}) {
  if (typeof isFree !== 'function') {
    throw new TypeError('selectPort: нужен isFree(port)');
  }
  if (explicitPort !== null && explicitPort !== undefined) {
    if (await isFree(explicitPort)) return explicitPort;
    throw new LauncherError(
      `порт ${explicitPort} занят другим процессом; освободите его или укажите ` +
        'другой --port (проверить занятые порты: ss -ltnp / lsof / netstat)',
      'port_busy',
    );
  }
  for (const port of candidates) {
    if (await isFree(port)) return port;
  }
  throw new LauncherError(
    `не удалось найти свободный порт в диапазоне ${FIRST_SCAN_PORT}–${LAST_SCAN_PORT}; ` +
      'освободите порт или укажите --port PORT',
    'port_unavailable',
  );
}

// ── .instance.lock: кто держит data-dir ─────────────────────────────────────

/** Жив ли процесс с PID (EPERM означает «есть, но чужой»). */
export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return errorCode(error) === 'EPERM';
  }
}

/**
 * Прочитать `<data-dir>/.instance.lock` (формат сервера: `{pid, startedAt}`).
 * Нужен tray-режиму, чтобы не присоединяться к чужому серверу: живой PID —
 * `data_dir_busy`, а не повод подменить data-dir. Файл может отсутствовать
 * или быть битым; тогда holder=null.
 */
export function readInstanceLock(dataDir) {
  const file = path.join(dataDir, '.instance.lock');
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return { file, exists: false, holder: null, alive: false };
  }
  let holder = null;
  try {
    const parsed = JSON.parse(raw);
    if (Number.isInteger(parsed?.pid) && parsed.pid > 0) {
      holder = {
        pid: parsed.pid,
        startedAt:
          typeof parsed.startedAt === 'string' ? parsed.startedAt : 'unknown',
      };
    }
  } catch {
    /* битый лок: сервер сам снимет брошенный файл */
  }
  return {
    file,
    exists: true,
    holder,
    alive: holder ? isPidAlive(holder.pid) : false,
  };
}

// ── LAN-адреса, URL и браузер ───────────────────────────────────────────────

export function isLoopbackIpv4(address) {
  return typeof address === 'string' && /^127\./.test(address);
}

export function isLinkLocalIpv4(address) {
  return typeof address === 'string' && /^169\.254\./.test(address);
}

/** RFC1918: 10/8, 172.16/12, 192.168/16. */
export function isPrivateIpv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return (
    a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  );
}

/** Годится ли IPv4 как LAN-адрес: не loopback/link-local/0/мультикаст. */
export function isLanIpv4(address) {
  if (typeof address !== 'string' || isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  if (a === 0 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  return true;
}

/**
 * LAN-адреса из `os.networkInterfaces()`: только IPv4, без internal,
 * loopback и link-local; приватные RFC1918 идут первыми, затем остальные
 * (например, Tailscale/CGNAT), дубликаты убираются.
 *
 * @param {Record<string, Array<{ address?: string, family?: string | number, internal?: boolean }>>} [interfaces]
 * @returns {string[]}
 */
export function collectLanAddresses(interfaces = {}) {
  const entries = [];
  const seen = new Set();
  for (const [name, list] of Object.entries(interfaces ?? {})) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (!info || info.internal) continue;
      const family = info.family === 'IPv4' || info.family === 4;
      if (!family) continue;
      const address = typeof info.address === 'string' ? info.address : '';
      if (!isLanIpv4(address) || seen.has(address)) continue;
      seen.add(address);
      entries.push({ address, name });
    }
  }
  const privateOnes = entries.filter((entry) => isPrivateIpv4(entry.address));
  const others = entries.filter((entry) => !isPrivateIpv4(entry.address));
  return [...privateOnes, ...others].map((entry) => entry.address);
}

/**
 * URL-адреса доступа. Браузер открывается на первом LAN-адресе (не на
 * localhost), чтобы ссылки приглашений/экрана были доступны телефону;
 * loopback — запасной вариант, если LAN-адресов нет.
 */
export function buildAccessUrls({ addresses = [], port } = {}) {
  const lan = addresses.map((ip) => `http://${ip}:${port}`);
  const loopback = `http://127.0.0.1:${port}`;
  return {
    lan,
    loopback,
    primary: lan[0] ?? loopback,
    all: [...lan, loopback],
  };
}

/**
 * URL, который открывает браузер: главная LAN-адреса или `/connect` при
 * `--open-connect`. Страница подключения — тот же origin, чтобы телефону
 * показывались LAN-адреса, а не localhost.
 */
export function buildBrowserUrl({ primary, openConnect = false } = {}) {
  if (typeof primary !== 'string' || primary.trim() === '') {
    throw new LauncherError('не передан адрес для открытия браузера');
  }
  const base = primary.trim().replace(/\/+$/, '');
  return openConnect ? `${base}/connect` : base;
}

export function browserCommand(platform, url) {
  if (platform === 'win32') {
    return { command: 'cmd', args: ['/c', 'start', '', url] };
  }
  if (platform === 'darwin') return { command: 'open', args: [url] };
  return { command: 'xdg-open', args: [url] };
}

export function folderOpenCommand(platform, dir) {
  if (platform === 'win32') return { command: 'explorer', args: [dir] };
  if (platform === 'darwin') return { command: 'open', args: [dir] };
  return { command: 'xdg-open', args: [dir] };
}

/**
 * Открывать ли браузер: только в интерактивном меню и без запретов.
 * `--open-connect` меняет только целевой URL (`buildBrowserUrl`), а не само
 * решение: `--no-open`, `--headless` и `--connect` не открывают.
 */
export function shouldOpenBrowser({
  headless = false,
  noOpen = false,
  interactive = false,
  connect = false,
} = {}) {
  return Boolean(interactive && !headless && !noOpen && !connect);
}

// ── .initial-admin.txt и редактирование секретов ────────────────────────────

/**
 * Разобрать `<data-dir>/.initial-admin.txt`. Возвращает null, если файл не
 * похож на файл кредов (нет логина или пароля) — тогда блок не показываем.
 *
 * @param {string} text
 * @returns {{ username: string, password: string, created: string | null } | null}
 */
export function parseInitialAdminCredentials(text) {
  if (typeof text !== 'string') return null;
  const normalized = text.replace(/\r\n?/g, '\n');
  const login = /^[ \t]*(?:Login|Логин)[ \t]*:[ \t]*(.*?)[ \t]*$/im.exec(
    normalized,
  );
  const password = /^[ \t]*(?:Password|Пароль)[ \t]*:[ \t]*(.*?)[ \t]*$/im.exec(
    normalized,
  );
  if (!login || !password) return null;
  const username = login[1].trim();
  const pass = password[1].trim();
  if (!username || !pass) return null;
  const created = /^\s*(?:Created|Создан[о]?)\s*:\s*(.+?)\s*$/im.exec(
    normalized,
  );
  return {
    username,
    password: pass,
    created: created ? created[1].trim() : null,
  };
}

/**
 * Заменить вхождения секретов на `***`. Используется только для показа
 * хвоста лога: пароль не должен попасть на экран даже в аварийном случае,
 * когда сервер напечатал его в лог (файл кредов не записался).
 */
export function redactSecrets(text, secrets = []) {
  if (typeof text !== 'string') return '';
  let result = text;
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret === '') continue;
    result = result.split(secret).join('***');
  }
  return result;
}

// ── launcher.json: порт, версия, счётчик запусков и бэкапа ──────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

function toDate(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

function isoOrNull(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

/**
 * Нормализовать блок `backup` из `launcher.json`. Старые файлы без него
 * читаются как нулевой счётчик и отсутствие бэкапа: формат прошлых версий
 * `{port, version, updatedAt}` остаётся совместимым.
 */
export function parseBackupState(raw) {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const launches =
    Number.isSafeInteger(source.launches) && source.launches >= 0
      ? source.launches
      : 0;
  return {
    launches,
    lastReminderAt: isoOrNull(source.lastReminderAt),
    lastBackupAt: isoOrNull(source.lastBackupAt),
  };
}

/** Компактный блок для записи: необязательные даты не пишем, пока их нет. */
function compactBackupState(backup) {
  const normalized = parseBackupState(backup);
  return {
    launches: normalized.launches,
    ...(normalized.lastReminderAt
      ? { lastReminderAt: normalized.lastReminderAt }
      : {}),
    ...(normalized.lastBackupAt
      ? { lastBackupAt: normalized.lastBackupAt }
      : {}),
  };
}

/** Бэкапа не было или он старше `maxAgeDays` — напоминание уместно. */
export function isBackupStale(
  lastBackupAt,
  { now = new Date(), maxAgeDays = BACKUP_REMINDER_MAX_AGE_DAYS } = {},
) {
  const backupAt = isoOrNull(lastBackupAt);
  if (!backupAt) return true;
  const current = toDate(now);
  if (!current) return true;
  const days = Number.isFinite(Number(maxAgeDays))
    ? Number(maxAgeDays)
    : BACKUP_REMINDER_MAX_AGE_DAYS;
  return current.getTime() - Date.parse(backupAt) >= Math.max(0, days) * DAY_MS;
}

/**
 * Учесть успешный запуск: увеличить счётчик и решить, показывать ли
 * напоминание. Напоминание — только на каждом N-м запуске и только при
 * отсутствующем или устаревшем бэкапе; `lastReminderAt` фиксирует показ.
 */
export function applyLaunchToBackup({
  backup = null,
  now = new Date(),
  every = BACKUP_REMINDER_EVERY,
  maxAgeDays = BACKUP_REMINDER_MAX_AGE_DAYS,
} = {}) {
  const current = toDate(now) ?? new Date();
  const previous = parseBackupState(backup);
  const step =
    Number.isSafeInteger(every) && every > 0 ? every : BACKUP_REMINDER_EVERY;
  const launches = previous.launches + 1;
  const showReminder =
    launches % step === 0 &&
    isBackupStale(previous.lastBackupAt, {
      now: current,
      maxAgeDays,
    });
  return {
    backup: {
      launches,
      lastReminderAt: showReminder
        ? current.toISOString()
        : previous.lastReminderAt,
      lastBackupAt: previous.lastBackupAt,
    },
    showReminder,
  };
}

/** Состояние после успешного «Бэкап»/«Восстановить»: счётчик и reminder сброшены. */
export function buildBackupResetState({ now = new Date() } = {}) {
  const current = toDate(now) ?? new Date();
  return {
    launches: 0,
    lastReminderAt: null,
    lastBackupAt: current.toISOString(),
  };
}

/**
 * Строка напоминания о бэкапе. В `--headless` меню недоступно, поэтому
 * подсказываем команду резервного копирования вместо пункта меню.
 */
export function formatBackupReminder({
  headless = false,
  dataDir = '',
  scriptName = 'ops/dcs-backup.mjs',
} = {}) {
  if (headless) {
    return (
      `  Напоминание: пора сделать бэкап — ${scriptName} --data-dir ` +
      `${dataDir || '<data-dir>'} (в меню: 4) Бэкап; для согласованной ` +
      'копии остановите сервер).'
    );
  }
  return '  Напоминание: пора сделать бэкап: меню → 4) Бэкап.';
}

/**
 * Разобрать `launcher.json`: порт, версия, время и блок `backup`; креды и
 * секреты сюда не пишутся. Старый формат без `backup` читается с нулями.
 */
export function parseLauncherState(raw) {
  if (typeof raw !== 'string') return null;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return {
    port: parsePortValue(data.port),
    version: typeof data.version === 'string' ? data.version : null,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    backup: parseBackupState(data.backup),
  };
}

export function buildLauncherState({
  port,
  version = null,
  now = new Date(),
  backup = null,
} = {}) {
  const parsedPort = parsePortValue(port);
  if (parsedPort === null) {
    throw new LauncherError(`launcher.json: недопустимый порт ${String(port)}`);
  }
  const date = toDate(now) ?? new Date();
  return {
    port: parsedPort,
    version: version ?? null,
    updatedAt: date.toISOString(),
    backup: compactBackupState(backup),
  };
}

export function serializeLauncherState(state) {
  return `${JSON.stringify(state, null, 2)}\n`;
}

// ── выбор конфига и окружение сервера ───────────────────────────────────────

/**
 * Какой конфиг подставить серверу: пользовательский (`DCS_CONFIG_PATH` или
 * `DCS_CONFIG`) не перетирается; иначе — приватный пресет из архива.
 * Относительный `DCS_CONFIG_PATH` фиксируется от каталога запуска, чтобы
 * после `chdir` в папку приложения он указывал туда же, куда ожидал оператор.
 *
 * @param {{ env?: Record<string, string | undefined>, appDir: string, invocationCwd?: string, exists?: (file: string) => boolean }} options
 */
export function resolveConfigChoice({
  env = {},
  appDir,
  invocationCwd = appDir,
  exists = existsSync,
} = {}) {
  const userPath = envString(env, 'DCS_CONFIG_PATH');
  const userInline = envString(env, 'DCS_CONFIG');
  const warnings = [];
  if (userPath) {
    const absolute = path.resolve(invocationCwd, userPath);
    if (!exists(absolute)) {
      warnings.push(
        `Файл конфига не найден: ${absolute} (DCS_CONFIG_PATH). Приложение ` +
          'может использовать значения по умолчанию; проверьте путь.',
      );
    }
    return {
      source: 'user',
      configPath: absolute,
      envPatch: { DCS_CONFIG_PATH: absolute },
      warnings,
    };
  }
  if (userInline) {
    return { source: 'user', configPath: null, envPatch: {}, warnings };
  }
  const presetAbs = path.join(appDir, DEFAULT_CONFIG_PATH);
  if (!exists(presetAbs)) {
    warnings.push(
      `В папке приложения нет ${DEFAULT_CONFIG_PATH}: используется конфиг по ` +
        'умолчанию (политика может быть включена). Восстановите файл из ' +
        'архива или задайте DCS_CONFIG_PATH.',
    );
  }
  return {
    source: 'preset',
    configPath: DEFAULT_CONFIG_PATH,
    envPatch: { DCS_CONFIG_PATH: DEFAULT_CONFIG_PATH },
    warnings,
  };
}

/** Предупреждения окружения, не зависящие от порта. */
export function buildEnvWarnings({ env = {}, configChoice = null } = {}) {
  const warnings = [...(configChoice?.warnings ?? [])];
  if (envString(env, 'DCS_EDGE') === 'proxy') {
    warnings.push(
      'DCS_EDGE=proxy задан явно: в LAN без обратного прокси клиенты могут ' +
        'подменять X-Real-IP/X-Forwarded-For; оставьте DCS_EDGE=local.',
    );
  }
  return warnings;
}

/**
 * Собрать окружение сервера. Явные `DCS_*` пользователя сохраняются;
 * конфликтующие значения — ошибка до запуска. Лаунчер всегда включает LAN,
 * production и тихий вывод кредов (`DCS_QUIET_ADMIN_CREDS=1`).
 *
 * @param {{
 *   baseEnv?: Record<string, string | undefined>,
 *   port: number,
 *   dataDir: string,
 *   appDir: string,
 *   invocationCwd?: string,
 *   configChoice?: ReturnType<typeof resolveConfigChoice> | null,
 * }} options
 */
export function buildServerEnv({
  baseEnv = {},
  port,
  dataDir,
  appDir,
  invocationCwd = appDir,
  configChoice = null,
} = {}) {
  if (parsePortValue(port) === null) {
    throw new LauncherError(`недопустимый порт для сервера: ${String(port)}`);
  }
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    throw new LauncherError('не передан каталог данных');
  }
  const env = { ...baseEnv };
  const warnings = [];

  const lanRaw = envString(baseEnv, 'DCS_LAN');
  if (lanRaw !== null && lanRaw !== '1') {
    throw new LauncherError(
      `DCS_LAN=${lanRaw} несовместим с лаунчером: он всегда запускает ` +
        'LAN-режим (DCS_LAN=1). Уберите DCS_LAN или запустите сервер вручную: ' +
        'node start.js.',
    );
  }
  if (envString(baseEnv, 'DCS_COOKIE_SECURE') === '1') {
    throw new LauncherError(
      'DCS_COOKIE_SECURE=1 несовместим с LAN-режимом (DCS_LAN=1): по HTTP ' +
        'браузер не отправит Secure-cookie. Уберите DCS_COOKIE_SECURE или ' +
        'запустите сервер вручную с HTTPS-прокси.',
    );
  }
  const edgeRaw = envString(baseEnv, 'DCS_EDGE');
  if (edgeRaw !== null && edgeRaw !== 'local' && edgeRaw !== 'proxy') {
    throw new LauncherError(`DCS_EDGE=${edgeRaw}: ожидается local или proxy`);
  }
  const config =
    configChoice ??
    resolveConfigChoice({ env: baseEnv, appDir, invocationCwd });
  warnings.push(...buildEnvWarnings({ env: baseEnv, configChoice: config }));

  env.NODE_ENV = 'production';
  env.HOSTNAME = '0.0.0.0';
  env.DCS_LAN = '1';
  env.DCS_EDGE = edgeRaw ?? 'local';
  env.PORT = String(port);
  env.DCS_DATA_DIR = dataDir;
  // Пароль первого администратора лаунчер печатает сам из файла; серверу
  // запрещаем дублировать его в stdout, который пишется в server.log.
  env[QUIET_ADMIN_CREDS_ENV] = '1';
  if (config.envPatch.DCS_CONFIG_PATH) {
    env.DCS_CONFIG_PATH = config.envPatch.DCS_CONFIG_PATH;
  }
  return { env, warnings, config };
}

/**
 * Общие предупреждения для сводки и `--help`: только доверенная сеть, HTTP,
 * firewall, OneDrive/Desktop на Windows, приватный пресет, данные вне папки.
 */
export function collectWarnings({
  platform = process.platform,
  dataDir,
  appDir,
  dataDirSource = 'default',
  port,
  configChoice = null,
  extraWarnings = [],
  lanAddresses = [],
} = {}) {
  const warnings = [];
  warnings.push(
    'Только доверенная сеть: LAN-режим работает по HTTP — пароли, ' +
      'recovery-фразы, cookie и коды приглашений передаются открытым ' +
      'текстом. Не используйте гостевой или публичный Wi-Fi, не делайте ' +
      'port-forward и не публикуйте инстанс в интернете.',
  );
  if (Number.isInteger(port) && port > 0) {
    warnings.push(
      `Firewall: откройте входящий TCP-порт ${port} только для частной сети ` +
        'или доверенной подсети (ufw/firewalld, Windows Firewall — профиль ' +
        'Private, macOS Firewall); не открывайте порт «для всех».',
    );
  }
  if (platform === 'win32') {
    warnings.push(
      'Windows: не храните каталог данных в OneDrive или Desktop — ' +
        'синхронизация и права могут повредить данные; по умолчанию ' +
        'используется %LOCALAPPDATA%\\DigitalCharsheets\\data.',
    );
  }
  if (configChoice?.source === 'preset') {
    warnings.push(
      'Домашний инстанс: приватный пресет отключает /privacy, /terms и ' +
        'согласие на обработку; оператор отвечает за данные и их защиту.',
    );
  } else if (configChoice?.source === 'user') {
    warnings.push(
      'Конфиг задан пользователем: проверьте legal.privacy/terms, реквизиты ' +
        'оператора и mail; приватный пресет лаунчер не подставляет.',
    );
  }
  warnings.push(
    ...collectDataDirWarnings({
      dataDir,
      appDir,
      platform,
      source: dataDirSource,
    }),
  );
  if (Array.isArray(lanAddresses) && lanAddresses.length === 0) {
    warnings.push(
      'LAN-адрес не найден: проверьте подключение к Wi-Fi или Ethernet; ' +
        'браузер откроется на loopback-адресе.',
    );
  }
  warnings.push(...extraWarnings);
  return [...new Set(warnings.filter(Boolean))];
}

// ── разбор аргументов и справка ─────────────────────────────────────────────

/**
 * @param {string[]} [argv]
 * @returns {{ port: number | null, portable: boolean, dataDir: string | null, noOpen: boolean, headless: boolean, connect: boolean, openConnect: boolean, desktopAgent: boolean, help: boolean }}
 */
export function parseArgs(argv = []) {
  const args = {
    port: null,
    portable: false,
    dataDir: null,
    noOpen: false,
    headless: false,
    connect: false,
    openConnect: false,
    desktopAgent: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '-h' || raw === '--help') {
      args.help = true;
      return args;
    }
    if (raw === '--portable') {
      args.portable = true;
      continue;
    }
    if (raw === '--no-open') {
      args.noOpen = true;
      continue;
    }
    if (raw === '--open-connect') {
      args.openConnect = true;
      continue;
    }
    if (raw === '--headless') {
      args.headless = true;
      continue;
    }
    if (raw === '--desktop-agent') {
      args.desktopAgent = true;
      continue;
    }
    if (raw === '--connect') {
      args.connect = true;
      continue;
    }
    if (raw === '--port' || raw.startsWith('--port=')) {
      const value =
        raw === '--port' ? argv[index + 1] : raw.slice('--port='.length);
      if (raw === '--port') index += 1;
      const port = parsePortValue(value);
      if (port === null) {
        throw new LauncherError(
          `--port требует целое число 1..65535${value === undefined ? '' : `, получено: ${value}`} (см. --help)`,
        );
      }
      args.port = port;
      continue;
    }
    if (raw === '--data-dir' || raw.startsWith('--data-dir=')) {
      let value;
      if (raw === '--data-dir') {
        value = argv[index + 1];
        index += 1;
      } else {
        value = raw.slice('--data-dir='.length);
      }
      if (
        value === undefined ||
        value.trim() === '' ||
        (raw === '--data-dir' && value.startsWith('--'))
      ) {
        throw new LauncherError(
          '--data-dir требует путь к каталогу данных (см. --help)',
        );
      }
      args.dataDir = value.trim();
      continue;
    }
    throw new LauncherError(
      `неизвестный аргумент: ${raw} (список флагов: --help)`,
    );
  }
  return args;
}

/** Текст `--help`: флаги, окружение, пути, меню, бэкап/восстановление. */
export function buildHelpText() {
  return `Digital Character Sheets — лаунчер (L1/L2, архив L0)

Запуск:
  start.cmd (Windows) | start.command (macOS) | start.sh (Linux)
  node launcher.mjs [флаги]

Лаунчер поднимает сервер из папки рядом с собой (start.js или server.js),
сам выбирает порт и каталог данных, включает LAN-режим и открывает браузер
на LAN-адресе (не на localhost); с --open-connect — сразу страницу /connect.
Перед стартом сервера он вызывает офлайн-скрипт data-upgrade --auto: старые
данные преобразуются с полным tar-бэкапом вне data-dir, актуальные не
меняются. DCS_AUTO_UPGRADE=0 отключает этот шаг.
Нужен Node.js >= ${MIN_NODE_VERSION}; в L1-комплекте используется runtime/node.

Флаги:
  --port PORT        порт 1..65535; иначе PORT из окружения, сохранённый
                     в launcher.json или первый свободный из 3000..3010
  --portable         каталог данных рядом с приложением: <app>/data
  --data-dir DIR     каталог данных (важнее --portable, DCS_DATA_DIR и профиля)
  --no-open          не открывать браузер (меню остаётся)
  --open-connect     открыть в браузере страницу подключения
                     http://<LAN-IP>:<port>/connect вместо главной; при уже
                     запущенном экземпляре — его /connect; --no-open и
                     --headless браузер не открывают
  --headless         foreground без меню и браузера; SIGINT/SIGTERM
                     запускают штатную остановку сервера (IPC), лаунчер ждёт
                     его выхода и освобождения порта
  --desktop-agent    служебный режим скрытого агента для Windows-трея: NDJSON
                     по stdin/stdout, без меню и браузера; вручную не нужен
  --connect          показать адреса и ссылку на /connect и выйти; сервер не
                     запускает и браузер не открывает; чтобы открыть /connect,
                     используйте --open-connect
  -h, --help         эта справка

Каталог данных (по умолчанию — профиль пользователя, Q2):
  Windows  %LOCALAPPDATA%\\DigitalCharsheets\\data
  macOS    ~/Library/Application Support/DigitalCharsheets/data
  Linux    \${XDG_DATA_HOME:-~/.local/share}/digital-charsheets/data
  --portable → <app>/data. Приоритет: --data-dir > --portable >
  DCS_DATA_DIR > профиль. Относительные пути в --data-dir, DCS_DATA_DIR,
  DCS_CONFIG_PATH и DCS_BACKUP_DIR считаются от каталога, из которого
  запущен лаунчер (обёртки start.* переходят в папку приложения).
  Каталог данных лучше держать вне папки приложения: обновление архива его
  не затронет. Пути с пробелами и кириллицей поддерживаются.

Порт и single-instance:
  Приоритет: --port > PORT > сохранённый в <data-dir>/launcher.json >
  свободный из 3000..3010. Если на сохранённом/дефолтных портах уже отвечает
  /api/health этого приложения (200 ok), второй сервер не запускается:
  печатается/открывается существующий адрес (с --open-connect — /connect),
  код выхода 0. Если health отвечает 503 (status=degraded,
  checks.dataDir=error), сервер жив, но каталог данных недоступен:
  печатается причина, второй сервер не запускается, код выхода 1. Занятый
  чужим процессом --port — ошибка.

Окружение:
  Лаунчер ставит: NODE_ENV=production, HOSTNAME=0.0.0.0, DCS_LAN=1,
  DCS_EDGE=local (если DCS_EDGE не задан), PORT, DCS_DATA_DIR,
  DCS_QUIET_ADMIN_CREDS=1 и DCS_CONFIG_PATH=./dcs.config.private.example.json
  (если не задан DCS_CONFIG_PATH/DCS_CONFIG).
  Явные DCS_* пользователя сохраняются; конфликт — ошибка до запуска:
  DCS_LAN=0 и DCS_COOKIE_SECURE=1 несовместимы с LAN-режимом лаунчера.
  DCS_EDGE=proxy сохраняется (не рекомендуется в LAN без прокси).
  DCS_ADMIN_USERNAME, DCS_SESSION_SECRET, DCS_TOTP_KEY и другие DCS_*
  передаются серверу как есть.
  Бэкап: DCS_BACKUP_DIR (каталог архивов), DCS_BACKUP_KEEP (сколько хранить;
  по умолчанию у dcs-backup — 7).

Файлы:
  <data-dir>/launcher.json          порт, версия, время и блок backup
                                    (счётчик запусков/бэкапа); без кредов и
                                    секретов
  <data-dir>/logs/server.log        лог сервера (дописывается)
  <data-dir>/.initial-admin.txt     креды первого администратора; лаунчер
                                    читает и показывает их, в лог не пишет
  <data-dir>/../backups             каталог бэкапов по умолчанию
                                    (или DCS_BACKUP_DIR)
  <data-dir>.before-restore-<время> старый каталог данных после восстановления
                                    (не удаляется лаунчером)

Меню (только в терминале; без TTY без --headless лаунчер работает как
--headless, без меню и браузера):
  1) Запустить        поднять сервер (если ещё не запущен)
  2) Остановить       штатная остановка (IPC), дождаться выхода, освободить порт
  3) Перезапустить    остановить и запустить заново
  4) Бэкап            ops/dcs-backup.mjs --data-dir <data-dir>
                      --out <data-dir>/../backups (в чекауте —
                      scripts/dcs-backup.mjs); сервер можно не останавливать,
                      но для согласованной копии лучше остановить
  5) Восстановить     остановить сервер → список бэкапов → подтверждение →
                      старый data-dir в .before-restore-* → tar в чистый
                      каталог; старый каталог не удаляется; при ошибке
                      распаковки возвращается на место
  6) Показать логи    последние ${LOG_TAIL_LINES} строк <data-dir>/logs/server.log
  7) Открыть папку данных
  8) Выход            остановить сервер (если запущен) и выйти
  Ctrl+C / SIGTERM в меню также останавливают сервер. Браузер открывается
  при старте; при повторном запуске, когда сервер уже работает, —
  открывается существующий LAN-адрес (с --open-connect — /connect), второй
  сервер не стартует.

Бэкап и восстановление:
  Бэкапы — полные tar.gz каталога данных (пользователи, листы, столы,
  .session-secret, .totp-key, .initial-admin.txt): это персональные данные и
  секреты. Храните их вне data-dir и вне общего доступа, копируйте offsite.
  Восстановление проверяет .sha256 рядом с архивом (если есть), список
  файлов tar (небезопасные пути отклоняются) и только затем перемещает
  старый каталог. Если бэкап снят со старой версии данных, после
  восстановления сначала выполните ops/data-upgrade.mjs (см. RUNNING.md).
  При --portable каталог бэкапов <app>/backups лежит внутри папки
  приложения — копируйте архивы наружу до обновления архива.
  Напоминание о бэкапе: каждый ${BACKUP_REMINDER_EVERY}-й успешный запуск, если
  бэкапа ещё не было или последний старше ${BACKUP_REMINDER_MAX_AGE_DAYS} дней,
  лаунчер одной строкой напоминает сделать бэкап (запуск не блокируется;
  счётчик и даты — в launcher.json). «Бэкап» и «Восстановить» в меню
  обновляют lastBackupAt и сбрасывают счётчик.

Предупреждения:
  - только доверенная сеть: LAN работает по HTTP, пароли и cookie идут
    открытым текстом; гостевой/публичный Wi-Fi и port-forward запрещены;
  - Firewall: откройте TCP-порт только для частной сети/доверенной подсети;
  - Windows: не храните данные в OneDrive/Desktop;
  - пароли в LAN видны в сети — смените первый пароль и не повторяйте
    важные пароли; после смены удалите .initial-admin.txt;
  - приватный пресет скрывает /privacy и /terms, но оператор по-прежнему
    отвечает за данные (152-ФЗ/GDPR) и их защиту;
  - сборка без OS-подписи: Windows SmartScreen и macOS Gatekeeper могут
    попросить одно подтверждение при первом запуске.
`;
}

// ── health, поиск запущенного экземпляра ────────────────────────────────────

/**
 * Классифицировать ответ `/api/health`: `healthy` (200 ok), `degraded`
 * (503/degraded с checks.dataDir) или `foreign` (не health этого приложения).
 * Требуем `checks.dataDir`, чтобы не принять чужой сервер с `{"status":"ok"}`
 * за Digital Character Sheets.
 */
export function classifyHealth(status, body) {
  let payload = body;
  if (typeof body === 'string') {
    try {
      payload = JSON.parse(body);
    } catch {
      return { kind: 'foreign' };
    }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { kind: 'foreign' };
  }
  const statusField =
    typeof payload.status === 'string' ? payload.status : null;
  const checks =
    payload.checks && typeof payload.checks === 'object'
      ? payload.checks
      : null;
  const dataDirCheck =
    checks && typeof checks.dataDir === 'string' ? checks.dataDir : null;
  const diskCheck =
    checks && typeof checks.disk === 'string' ? checks.disk : null;
  const version = typeof payload.version === 'string' ? payload.version : null;

  if (
    dataDirCheck === 'ok' &&
    (statusField === 'ok' || (statusField === null && status === 200))
  ) {
    return { kind: 'healthy', status: 'ok', dataDirCheck, diskCheck, version };
  }
  if (
    statusField === 'degraded' ||
    (status === 503 && dataDirCheck === 'error')
  ) {
    return {
      kind: 'degraded',
      status: statusField ?? 'degraded',
      dataDirCheck: dataDirCheck ?? 'error',
      diskCheck,
      version,
    };
  }
  return { kind: 'foreign' };
}

/** Человеческая причина `degraded`: data-dir, место на диске или оба. */
function degradedHealthReason(health) {
  const data = health.dataDirCheck ?? 'error';
  const disk = health.diskCheck;
  if (disk === 'low' && data === 'ok') {
    return 'свободное место на диске ниже порога (checks.disk=low)';
  }
  if (disk === 'low') {
    return `data-dir=${data}, свободное место ниже порога (checks.disk=low)`;
  }
  return `data-dir=${data}`;
}

/** GET /api/health на loopback; сетевые ошибки и таймаут — `absent`. */
export async function probeHealth(
  port,
  { fetchImpl = globalThis.fetch, timeoutMs = HEALTH_TIMEOUT_MS } = {},
) {
  const url = `http://127.0.0.1:${port}/api/health`;
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' },
    });
    const text = await response.text();
    const result = classifyHealth(response.status, text);
    return { ...result, httpStatus: response.status, url };
  } catch {
    return { kind: 'absent', url };
  }
}

/**
 * Первый порт из списка, где health отвечает как DCS (200 или 503).
 * `probe` инжектируется для тестов.
 */
export async function findRunningInstance(ports, probe) {
  for (const port of ports) {
    let result = null;
    try {
      result = await probe(port);
    } catch {
      result = null;
    }
    if (result && (result.kind === 'healthy' || result.kind === 'degraded')) {
      return { port, health: result };
    }
  }
  return null;
}

// ── бэкап и восстановление: чистые помощники ────────────────────────────────

/** Каталог бэкапов: DCS_BACKUP_DIR или `<data-dir>/../backups` (вне data-dir). */
export function resolveBackupDir({
  dataDir,
  env = {},
  invocationCwd = process.cwd(),
} = {}) {
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    throw new LauncherError('не передан каталог данных для бэкапа');
  }
  const absoluteData = path.resolve(dataDir);
  const fromEnv = envString(env, 'DCS_BACKUP_DIR');
  if (fromEnv) {
    const backupDir = path.resolve(invocationCwd, fromEnv);
    if (isPathInside(absoluteData, backupDir)) {
      throw new LauncherError(
        `DCS_BACKUP_DIR не должен лежать внутри каталога данных: ${backupDir}. ` +
          'Выберите каталог вне data-dir (например, /var/backups/dcs).',
      );
    }
    return backupDir;
  }
  const backupDir = path.join(path.dirname(absoluteData), 'backups');
  if (isPathInside(absoluteData, backupDir)) {
    throw new LauncherError(
      `каталог бэкапов не должен лежать внутри каталога данных: ${backupDir} ` +
        '— задайте DCS_BACKUP_DIR вне data-dir',
    );
  }
  return backupDir;
}

/** `ops/dcs-backup.mjs` в архиве или `scripts/dcs-backup.mjs` в чекауте. */
export function findBackupScript(appDir, exists = existsSync) {
  const candidates = [
    path.join(appDir, 'ops', 'dcs-backup.mjs'),
    path.join(appDir, 'scripts', 'dcs-backup.mjs'),
  ];
  for (const file of candidates) {
    if (exists(file)) return file;
  }
  return null;
}

export function buildBackupArgs({ dataDir, backupDir }) {
  return ['--data-dir', dataDir, '--out', backupDir];
}

export function isBackupArchiveName(name) {
  return typeof name === 'string' && /^dcs-backup-.*\.tar\.gz$/.test(name);
}

/** Отфильтровать архивы dcs-backup и отсортировать от новых к старым. */
export function selectBackupArchives(names = []) {
  return [...names]
    .filter(isBackupArchiveName)
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

/** Список бэкапов в каталоге (отсутствие каталога — пустой список). */
export function listBackupArchives(backupDir) {
  let entries;
  try {
    entries = readdirSync(backupDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw new LauncherError(
      `не удалось прочитать каталог бэкапов ${backupDir}: ${errorCode(error)}`,
    );
  }
  const names = selectBackupArchives(
    entries.filter((entry) => entry.isFile()).map((entry) => entry.name),
  );
  return names.map((name) => {
    const file = path.join(backupDir, name);
    let size = null;
    let mtimeMs = null;
    try {
      const stat = statSync(file);
      size = stat.size;
      mtimeMs = stat.mtimeMs;
    } catch {
      /* файл исчез между readdir и stat — покажем без размера */
    }
    return { name, path: file, size, mtimeMs };
  });
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '?';
  if (bytes < 1024) return `${bytes} Б`;
  const units = ['КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[index]}`;
}

/** Разобрать sidecar sha256sum: `<hex>  <имя>` (допускается `*<имя>`). */
export function parseSha256Sidecar(text) {
  if (typeof text !== 'string') return null;
  const line = text
    .split(/\r?\n/)
    .map((value) => value.trim())
    .find((value) => value !== '');
  if (!line) return null;
  const match = /^([0-9a-fA-F]{64})(?:\s+\*?(.+?))?\s*$/.exec(line);
  if (!match) return null;
  return {
    hash: match[1].toLowerCase(),
    fileName: match[2] ? match[2].trim() : null,
  };
}

export function sha256File(filePath) {
  const hash = createHash('sha256');
  let fd = null;
  try {
    fd = openSync(filePath, 'r');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } catch (error) {
    throw new LauncherError(
      `не удалось прочитать ${filePath} для SHA-256: ${errorCode(error)}`,
    );
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* уже закрыт */
      }
    }
  }
  return hash.digest('hex');
}

/**
 * Проверить архив по sidecar `<архив>.sha256`, если он есть.
 * `missing` — sidecar нет (восстановление продолжается с предупреждением);
 * `invalid`/`mismatch` — ошибка до перемещения старого data-dir.
 */
export function verifyArchiveChecksum(archivePath) {
  const sidecarPath = `${archivePath}.sha256`;
  if (!existsSync(sidecarPath)) {
    return { status: 'missing', sidecarPath };
  }
  let sidecar = null;
  try {
    sidecar = parseSha256Sidecar(readFileSync(sidecarPath, 'utf8'));
  } catch {
    sidecar = null;
  }
  if (!sidecar) {
    return { status: 'invalid', sidecarPath };
  }
  const actual = sha256File(archivePath);
  if (actual !== sidecar.hash) {
    return {
      status: 'mismatch',
      expected: sidecar.hash,
      actual,
      sidecarPath,
    };
  }
  return {
    status: 'ok',
    hash: actual,
    fileName: sidecar.fileName,
    sidecarPath,
  };
}

/**
 * Безопасен ли путь из tar-архива: только относительный, без `..`, без
 * абсолютных путей и дисков Windows. Защищает от распаковки «наружу» при
 * восстановлении чужого/повреждённого архива.
 */
export function isSafeTarEntry(entry) {
  if (typeof entry !== 'string') return false;
  const raw = entry.trim();
  if (raw === '' || raw.includes('\0')) return false;
  if (/^[A-Za-z]:/.test(raw)) return false;
  if (raw.startsWith('/') || raw.startsWith('\\')) return false;
  const normalized = raw.replace(/\\/g, '/');
  for (const part of normalized.split('/')) {
    if (part === '..') return false;
  }
  return true;
}

export function validateTarListing(listing) {
  const entries = String(listing ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const unsafe = entries.filter((entry) => !isSafeTarEntry(entry));
  return { ok: entries.length > 0 && unsafe.length === 0, entries, unsafe };
}

/** Уникальный путь `<data-dir>.before-restore-<UTC>` рядом с data-dir. */
export function buildBeforeRestorePath({
  dataDir,
  now = new Date(),
  exists = existsSync,
} = {}) {
  const absolute = path.resolve(dataDir);
  const parent = path.dirname(absolute);
  const base = path.basename(absolute);
  const date = now instanceof Date ? now : new Date(now);
  const iso = date.toISOString();
  const stamp = `${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 19).replace(/:/g, '')}`;
  for (let attempt = 1; attempt <= 1000; attempt += 1) {
    const suffix = attempt === 1 ? '' : `-${attempt}`;
    const candidate = path.join(
      parent,
      `${base}.before-restore-${stamp}${suffix}`,
    );
    if (!exists(candidate)) return candidate;
  }
  throw new LauncherError(
    `не удалось подобрать свободное имя для ${base}.before-restore-${stamp} ` +
      `рядом с ${parent}`,
  );
}

function stderrHint(stderr) {
  const text = String(stderr ?? '').trim();
  if (!text) return '';
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const last = lines[lines.length - 1] ?? '';
  return `: ${last.length > 300 ? `${last.slice(0, 300)}…` : last}`;
}

function runTar(args) {
  const result = spawnSync('tar', args, {
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.error) {
    if (result.error.code === 'ENOENT') {
      throw new LauncherError(
        'не найден tar: установите tar (Linux: apt-get install tar; macOS: ' +
          'xcode-select --install; Windows 10+: tar.exe из System32) или ' +
          'добавьте его в PATH.',
      );
    }
    throw new LauncherError(
      `не удалось запустить tar: ${result.error.code ?? result.error.message}`,
    );
  }
  return result;
}

function listTarArchive(archivePath) {
  const result = runTar(['-tzf', archivePath]);
  if (result.status !== 0) {
    throw new LauncherError(
      `не удалось прочитать архив ${archivePath} (tar -tzf): архив повреждён ` +
        `или не является tar.gz${stderrHint(result.stderr)}`,
    );
  }
  return result.stdout ?? '';
}

function extractTarArchive(archivePath, targetDir) {
  const result = runTar(['-xzf', archivePath, '-C', targetDir]);
  if (result.status !== 0) {
    throw new LauncherError(
      `tar -xzf завершился с кодом ${result.status}${stderrHint(result.stderr)}`,
    );
  }
}

/**
 * Восстановить data-dir из tar.gz бэкапа.
 *
 * Порядок: проверка sidecar (если есть) → проверка списка tar (безопасные
 * пути) → старый каталог переносится в `<data-dir>.before-restore-*` →
 * распаковка в чистый каталог. Старый каталог не удаляется; при ошибке
 * распаковки он возвращается на место, а частично распакованный новый
 * каталог удаляется. Вызывающий должен заранее остановить сервер.
 *
 * @param {{
 *   archivePath: string,
 *   dataDir: string,
 *   now?: Date,
 *   exists?: (file: string) => boolean,
 *   tarList?: (archivePath: string) => string | Promise<string>,
 *   tarExtract?: (archivePath: string, targetDir: string) => void | Promise<void>,
 *   checksum?: (archivePath: string) => ReturnType<typeof verifyArchiveChecksum>,
 * }} options
 */
export async function restoreBackup({
  archivePath,
  dataDir,
  now = new Date(),
  exists = existsSync,
  tarList = listTarArchive,
  tarExtract = extractTarArchive,
  checksum = verifyArchiveChecksum,
} = {}) {
  if (typeof archivePath !== 'string' || archivePath.trim() === '') {
    throw new LauncherError('не передан путь к архиву для восстановления');
  }
  if (typeof dataDir !== 'string' || dataDir.trim() === '') {
    throw new LauncherError('не передан каталог данных для восстановления');
  }
  const archive = path.resolve(archivePath);
  const target = path.resolve(dataDir);
  if (!exists(archive)) {
    throw new LauncherError(`архив не найден: ${archive}`);
  }
  if (isPathInside(target, archive)) {
    throw new LauncherError(
      `архив лежит внутри каталога данных (${archive}); переместите его ` +
        'наружу — иначе старый каталог унесёт архив с собой',
    );
  }

  const checksumResult = await checksum(archive);
  if (checksumResult?.status === 'invalid') {
    throw new LauncherError(
      `файл контрольной суммы ${checksumResult.sidecarPath ?? `${archive}.sha256`} ` +
        'не удалось разобрать; исправьте его или удалите, чтобы восстановить ' +
        'без проверки. Данные не тронуты.',
    );
  }
  if (checksumResult?.status === 'mismatch') {
    throw new LauncherError(
      `контрольная сумма не совпадает: ожидалось ${checksumResult.expected}, ` +
        `получено ${checksumResult.actual}. Архив повреждён или подменён; ` +
        'восстановление прервано, данные не тронуты.',
    );
  }

  const listing = await tarList(archive);
  const validation = validateTarListing(listing);
  if (validation.unsafe.length > 0) {
    const shown = validation.unsafe.slice(0, 5).join(', ');
    throw new LauncherError(
      `архив содержит небезопасные пути (${shown}${validation.unsafe.length > 5 ? ' …' : ''}); ` +
        'восстановление прервано, данные не тронуты.',
    );
  }
  if (validation.entries.length === 0) {
    throw new LauncherError(
      'архив пуст (tar -tzf не вернул файлов); восстановление прервано, ' +
        'данные не тронуты.',
    );
  }

  let beforeRestore = null;
  if (exists(target)) {
    beforeRestore = buildBeforeRestorePath({ dataDir: target, now, exists });
    try {
      renameSync(target, beforeRestore);
    } catch (error) {
      throw new LauncherError(
        `не удалось переместить старый каталог данных ${target} в ` +
          `${beforeRestore}: ${errorCode(error)}. Данные не тронуты.`,
      );
    }
  }

  try {
    mkdirSync(target, { recursive: true });
  } catch (error) {
    let note = '';
    if (beforeRestore) {
      try {
        renameSync(beforeRestore, target);
        note = '; старый каталог возвращён на место';
      } catch {
        note = `; старый каталог остался в ${beforeRestore}`;
      }
    }
    throw new LauncherError(
      `не удалось создать чистый каталог данных ${target}: ${errorCode(error)}${note}.`,
    );
  }

  try {
    await tarExtract(archive, target);
  } catch (error) {
    let note;
    try {
      rmSync(target, { recursive: true, force: true });
      if (beforeRestore) {
        renameSync(beforeRestore, target);
        note = 'старый каталог возвращён на место';
      } else {
        note = 'частично распакованный каталог удалён';
      }
    } catch (rollbackError) {
      note = beforeRestore
        ? `не удалось вернуть старый каталог: он сохранён в ${beforeRestore} (${errorCode(rollbackError)})`
        : `не удалось удалить частично распакованный каталог ${target} (${errorCode(rollbackError)})`;
    }
    throw new LauncherError(
      `не удалось распаковать архив в ${target}: ${error instanceof Error ? error.message : String(error)}; ${note}.`,
    );
  }

  // Восстановление идёт при остановленном сервере, а в бэкапе мог остаться
  // .instance.lock от живого тогда процесса: чужой/переиспользованный PID
  // заблокировал бы первый старт. Старый каталог не трогаем.
  try {
    rmSync(path.join(target, '.instance.lock'), { force: true });
  } catch {
    /* лок не обязателен; старт сам снимет мёртвый */
  }

  return {
    dataDir: target,
    archivePath: archive,
    beforeRestore,
    entries: validation.entries.length,
    checksum: checksumResult?.status ?? 'missing',
  };
}

// ── лог и хвост лога ────────────────────────────────────────────────────────

/** Последние `count` строк текста (переводы строк нормализуются). */
export function tailLines(text, count = LOG_TAIL_LINES) {
  if (typeof text !== 'string' || count <= 0) return '';
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.slice(-count).join('\n');
}

/** Хвост файла лога: не читает файл целиком больше `maxBytes`. */
export function readLogTail(
  filePath,
  count = LOG_TAIL_LINES,
  maxBytes = LOG_TAIL_BYTES,
) {
  let fd = null;
  try {
    const size = statSync(filePath).size;
    if (size === 0) return '';
    const start = Math.max(0, size - maxBytes);
    const length = size - start;
    const buffer = Buffer.alloc(length);
    fd = openSync(filePath, 'r');
    readSync(fd, buffer, 0, length, start);
    let text = buffer.toString('utf8');
    if (start > 0) text = text.replace(/^\uFFFD+/, '');
    return tailLines(text, count);
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* уже закрыт */
      }
    }
  }
}

// ── окружение и служебные операции main ─────────────────────────────────────

function readAppVersion(appDir) {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(appDir, 'package.json'), 'utf8'),
    );
    return typeof pkg?.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

/** Прочитать `launcher.json`; битый файл/невалидный порт — предупреждение и null. */
function readLauncherState(ctx) {
  let raw;
  try {
    raw = readFileSync(ctx.statePath, 'utf8');
  } catch {
    return null; // файла ещё нет — первый запуск
  }
  const state = parseLauncherState(raw);
  if (!state || state.port === null) {
    console.error(
      `launcher: файл ${ctx.statePath} повреждён — сохранённый порт игнорируется.`,
    );
    return null;
  }
  return state;
}

/** Перечитать состояние с диска (после восстановления data-dir). */
function refreshLauncherState(ctx) {
  const state = readLauncherState(ctx);
  ctx.launcherState = state;
  ctx.savedPort = state?.port ?? null;
  return state;
}

/**
 * Записать `launcher.json`. Без явного `backup` сохраняется текущий блок:
 * ранняя запись порта до старта сервера не должна терять счётчик запусков.
 */
function writeLauncherState(
  ctx,
  { port, backup = null, now = new Date() } = {},
) {
  const state = buildLauncherState({
    port,
    version: ctx.version,
    now,
    backup: backup ?? ctx.launcherState?.backup ?? null,
  });
  const tmp = `${ctx.statePath}.${process.pid}.tmp`;
  try {
    mkdirSync(ctx.dataDir, { recursive: true });
    writeFileSync(tmp, serializeLauncherState(state));
    renameSync(tmp, ctx.statePath);
    ctx.savedPort = state.port;
    ctx.launcherState = state;
  } catch (error) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* best effort */
    }
    throw new LauncherError(
      `не удалось записать ${ctx.statePath}: ${errorCode(error)}`,
    );
  }
  return state;
}

/**
 * Учесть успешный старт сервера: счётчик запусков растёт только здесь, уже
 * после health 200. Если обновить файл не удалось, запуск не прерываем.
 */
function recordSuccessfulLaunch(ctx, port) {
  const now = new Date();
  const plan = applyLaunchToBackup({
    backup: ctx.launcherState?.backup ?? null,
    now,
  });
  try {
    writeLauncherState(ctx, { port, backup: plan.backup, now });
  } catch (error) {
    console.warn(
      `launcher: не удалось обновить счётчик запусков в ${ctx.statePath}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  return plan.showReminder;
}

/**
 * После успешного «Бэкап»/«Восстановить»: lastBackupAt=сейчас, счётчик и
 * напоминание сброшены. Порт берём из launcher.json, иначе из подсказки.
 */
function recordBackupInState(ctx, { portHint = null, now = new Date() } = {}) {
  // ctx.launcherState актуален: старт и восстановление его обновляют, поэтому
  // повторно читать файл (и дублировать предупреждение о порче) не нужно.
  const state = ctx.launcherState;
  const port =
    parsePortValue(state?.port) ??
    parsePortValue(portHint) ??
    parsePortValue(ctx.savedPort);
  if (port === null) {
    return {
      updated: false,
      warning: `не удалось обновить ${LAUNCHER_STATE_FILE}: не найден порт`,
    };
  }
  try {
    writeLauncherState(ctx, {
      port,
      backup: buildBackupResetState({ now }),
      now,
    });
    return { updated: true, warning: null };
  } catch (error) {
    return {
      updated: false,
      warning: error instanceof Error ? error.message : String(error),
    };
  }
}

function ensureDataDir(ctx) {
  try {
    mkdirSync(ctx.dataDir, { recursive: true });
    const stat = statSync(ctx.dataDir);
    if (!stat.isDirectory()) {
      throw new Error('путь указывает на файл, а не на каталог');
    }
    accessSync(ctx.dataDir, fsConstants.W_OK);
  } catch (error) {
    throw new LauncherError(
      `каталог данных недоступен для записи: ${ctx.dataDir} ` +
        `(${errorCode(error)}). Проверьте путь и права; подробности — ` +
        'RUNNING.md, разделы «EACCES» и «503/degraded».',
    );
  }
}

function openServerLog(ctx) {
  try {
    mkdirSync(path.dirname(ctx.logFile), { recursive: true });
    return openSync(ctx.logFile, 'a');
  } catch (error) {
    throw new LauncherError(
      `не удалось открыть лог ${ctx.logFile}: ${errorCode(error)}`,
    );
  }
}

function readCredentials(ctx) {
  const file = path.join(ctx.dataDir, INITIAL_ADMIN_FILE);
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return { file, exists: false, credentials: null };
  }
  return { file, exists: true, credentials: parseInitialAdminCredentials(raw) };
}

function resolveUrls(ctx, port) {
  return buildAccessUrls({
    addresses: collectLanAddresses(os.networkInterfaces()),
    port,
  });
}

function describeConfig(configChoice) {
  if (!configChoice) return 'неизвестно';
  if (configChoice.source === 'preset') {
    return `${DEFAULT_CONFIG_PATH} (приватный пресет)`;
  }
  if (configChoice.configPath) return configChoice.configPath;
  return 'DCS_CONFIG (JSON в окружении)';
}

function formatExit(info) {
  if (!info) return 'неизвестно';
  if (info.error) {
    return `ошибка запуска: ${info.error.message ?? info.error}`;
  }
  if (info.signal) return `сигнал ${info.signal}`;
  return `код ${info.code ?? '?'}`;
}

function printError(message) {
  console.error(`launcher: ${message}`);
}

function printWarningsBlock(warnings) {
  if (!warnings || warnings.length === 0) return;
  console.log('  Предупреждения:');
  for (const warning of warnings) console.log(`  - ${warning}`);
}

function printCredentials(ctx, { hintIfMissing = false } = {}) {
  const info = readCredentials(ctx);
  if (info.credentials) {
    console.log(`  Креды первого администратора (${info.file}):`);
    console.log(`    Логин:  ${info.credentials.username}`);
    console.log(`    Пароль: ${info.credentials.password}`);
    console.log(
      '    Смените пароль после первого входа и удалите .initial-admin.txt.',
    );
    return;
  }
  if (info.exists) {
    console.log(
      `  Файл ${info.file} не удалось разобрать; откройте его вручную или ` +
        'смените пароль через /admin.',
    );
    return;
  }
  if (hintIfMissing) {
    console.log(
      `  Креды: файл ${info.file} не найден; если администратор создан впервые, ` +
        `пароль напечатан в логе сервера: ${ctx.logFile}`,
    );
  }
}

/** Одна строка напоминания о бэкапе после старта; запуск не блокирует. */
function printBackupReminder(ctx) {
  const script = findBackupScript(ctx.appDir);
  const scriptName = script
    ? path.relative(ctx.appDir, script).split(path.sep).join('/')
    : 'ops/dcs-backup.mjs';
  console.log(
    formatBackupReminder({
      headless: ctx.args.headless,
      dataDir: ctx.dataDir,
      scriptName,
    }),
  );
}

function printLogTail(ctx, lines = 40) {
  const text = readLogTail(ctx.logFile, lines);
  if (!text.trim()) return;
  const info = readCredentials(ctx);
  const secrets = info.credentials ? [info.credentials.password] : [];
  console.log('  -- последние строки лога --');
  console.log(redactSecrets(text, secrets));
}

function openExternal(ctx, command, args, failureHint) {
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', () => {
      console.warn(`launcher: ${failureHint}`);
    });
    child.unref();
    return true;
  } catch {
    console.warn(`launcher: ${failureHint}`);
    return false;
  }
}

function openBrowserSafely(ctx, port) {
  if (
    !shouldOpenBrowser({
      headless: ctx.args.headless,
      noOpen: ctx.args.noOpen,
      interactive: true,
      connect: false,
    })
  ) {
    return;
  }
  const urls = resolveUrls(ctx, port);
  const target = buildBrowserUrl({
    primary: urls.primary,
    openConnect: ctx.args.openConnect,
  });
  const { command, args } = browserCommand(ctx.platform, target);
  console.log(`  Браузер: открываю ${target}`);
  openExternal(
    ctx,
    command,
    args,
    `не удалось открыть браузер (${command}); откройте вручную: ${target}`,
  );
}

// ── запуск сервера, ожидание готовности и остановка ─────────────────────────

function createChildTracker(child) {
  let exitInfo = null;
  let resolveExit;
  const exitPromise = new Promise((resolve) => {
    resolveExit = resolve;
  });
  const settle = (info) => {
    if (exitInfo) return;
    exitInfo = info;
    resolveExit(info);
  };
  child.once('exit', (code, signal) => settle({ code, signal }));
  child.once('error', (error) => settle({ code: 1, signal: null, error }));
  return {
    exitPromise,
    // Promise остановки: повторный вызов stopChild (контроллер сигналов и
    // abort-ветка launchServer) не должен слать shutdown/kill второй раз.
    stopPromise: null,
    get exited() {
      return exitInfo !== null;
    },
    get exitInfo() {
      return exitInfo;
    },
  };
}

function waitWithTimeout(promise, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(false);
    }, timeoutMs);
    timer.unref?.();
    promise.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(true);
      },
    );
  });
}

/** Дописать событие лаунчера в server.log, не роняя остановку из-за лога. */
function logLauncherEvent(logFile, event) {
  if (!logFile) return;
  try {
    appendFileSync(
      logFile,
      `${JSON.stringify({
        ts: new Date().toISOString(),
        severity: 'warn',
        ...event,
      })}\n`,
    );
  } catch {
    /* диск или лог недоступен — остановка важнее записи */
  }
}

/**
 * Остановить сервер: сначала команда `shutdown` по Node IPC, затем fallback.
 *
 * На Windows SIGTERM не доставляется, поэтому штатный путь — IPC; POSIX-сигнал
 * остаётся первым fallback для старого сервера без обработчика IPC, а
 * принудительный kill — последним средством и пишется в журнал событием
 * `shutdown.fallback`, чтобы его было видно в диагностике.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {{ exitPromise: Promise<unknown>, exited: boolean, stopPromise?: Promise<unknown> | null }} tracker
 * @param {{ graceMs?: number, fallbackMs?: number, killMs?: number, logFile?: string | null, platform?: string }} [options]
 * @returns {Promise<{ method: 'none' | 'ipc' | 'signal' | 'forced', exited: boolean }>}
 */
export function stopChild(
  child,
  tracker,
  {
    graceMs = SHUTDOWN_GRACE_MS,
    fallbackMs = FALLBACK_GRACE_MS,
    killMs = KILL_GRACE_MS,
    logFile = null,
    platform = process.platform,
  } = {},
) {
  if (!child || !tracker || tracker.exited) {
    return Promise.resolve({ method: 'none', exited: true });
  }
  if (tracker.stopPromise) return tracker.stopPromise;
  tracker.stopPromise = (async () => {
    const waitForExit = (timeoutMs) =>
      waitWithTimeout(tracker.exitPromise, timeoutMs);
    const forceKill = async () => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* уже завершился */
      }
      const exited = await waitForExit(killMs);
      logLauncherEvent(logFile, {
        event: 'shutdown.fallback',
        method: 'forced',
        pid: child.pid ?? null,
      });
      return { method: 'forced', exited };
    };

    let sentIpc = false;
    if (child.connected && typeof child.send === 'function') {
      try {
        child.send({ type: 'shutdown' });
        sentIpc = true;
      } catch {
        sentIpc = false;
      }
    }
    if (sentIpc) {
      if (await waitForExit(graceMs)) return { method: 'ipc', exited: true };
      // Старый сервер мог не знать команду: на POSIX пробуем SIGTERM.
      // На Windows сигнал не доставляется — сразу принудительное завершение.
      if (platform !== 'win32') {
        try {
          child.kill('SIGTERM');
        } catch {
          /* уже завершился */
        }
        if (await waitForExit(fallbackMs)) {
          logLauncherEvent(logFile, {
            event: 'shutdown.fallback',
            method: 'signal',
            pid: child.pid ?? null,
          });
          return { method: 'signal', exited: true };
        }
      }
      return forceKill();
    }

    // Канала IPC нет: старый сервер или процесс уже отключился.
    if (platform === 'win32') return forceKill();
    try {
      child.kill('SIGTERM');
    } catch {
      /* уже завершился */
    }
    if (await waitForExit(graceMs)) {
      logLauncherEvent(logFile, {
        event: 'shutdown.fallback',
        method: 'signal',
        pid: child.pid ?? null,
      });
      return { method: 'signal', exited: true };
    }
    return forceKill();
  })();
  return tracker.stopPromise;
}

function signalExitCode(signal) {
  if (signal === 'SIGINT') return 130;
  if (signal === 'SIGTERM') return 143;
  return 1;
}

/**
 * Единый обработчик SIGINT/SIGTERM на время запуска и работы сервера.
 * Сигнал может прийти ещё до готовности (пока лаунчер ждёт health), поэтому
 * обработчики ставятся до spawn, а дочерний процесс прикрепляется сразу после
 * создания: сигнал запускает штатную остановку сервера, а не убивает лаунчер,
 * оставляя сервер сиротой. Лаунчер ждёт выхода сервера.
 */
function createStopController({ logFile = null } = {}) {
  let signal = null;
  let child = null;
  let tracker = null;
  const beginStop = () => {
    if (!child || !tracker || tracker.exited) return;
    void stopChild(child, tracker, { logFile });
  };
  const controller = {
    get signal() {
      return signal;
    },
    onSignal: null,
    attach(nextChild, nextTracker) {
      child = nextChild;
      tracker = nextTracker;
      if (signal) beginStop();
    },
    detach() {
      child = null;
      tracker = null;
    },
    handle(nextSignal) {
      if (signal) return;
      signal = nextSignal;
      // Сигнал тоже идёт через штатную остановку (IPC), а не убивает процесс
      // сразу: в `--headless`/меню это даёт shutdown.start/shutdown.done.
      beginStop();
      controller.onSignal?.(nextSignal);
    },
    dispose() {
      process.removeListener('SIGINT', onSigInt);
      process.removeListener('SIGTERM', onSigTerm);
    },
  };
  const onSigInt = () => controller.handle('SIGINT');
  const onSigTerm = () => controller.handle('SIGTERM');
  process.on('SIGINT', onSigInt);
  process.on('SIGTERM', onSigTerm);
  return controller;
}

function teeChildOutput(child, fd) {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      closeSync(fd);
    } catch {
      /* уже закрыт */
    }
  };
  const forward = (source, target) => {
    if (!source) return;
    source.on('data', (chunk) => {
      try {
        writeSync(fd, chunk);
      } catch {
        /* диск/лог недоступен — не роняем сервер из-за лога */
      }
      try {
        target.write(chunk);
      } catch {
        /* вывод закрыт */
      }
    });
    source.on('error', () => {});
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.once('close', close);
  child.once('error', close);
}

/**
 * Запустить сервер, если он ещё не запущен. Возвращает:
 *   `existing` — health 200 на одном из портов (второй сервер не стартует,
 *                счётчик запусков в launcher.json не растёт);
 *   `degraded` — health 503 (сервер жив, data-dir недоступен);
 *   `started`  — запущен и ответил 200 (child/tracker/port; счётчик запусков
 *                уже увеличен, `backupReminder` — показывать ли напоминание);
 *   `error`    — не удалось выбрать порт/запустить/дождаться health.
 *
 * `strict` — режим desktop-агента: не присоединяться к чужому серверу по
 * health; живой `.instance.lock` в data-dir — ошибка `data_dir_busy`.
 * `keepDegraded` — при health 503 не гасить сервер, а вернуть `degraded` с
 * живым child/tracker (трей показывает причину и может открыть страницу).
 * `upgradeStdio` — `pipe` уводит вывод data-upgrade в stderr, чтобы stdout
 * агента оставался чистым NDJSON.
 */
export async function launchServer(
  ctx,
  {
    mirror = false,
    controller = null,
    strict = false,
    keepDegraded = false,
    upgradeStdio = 'inherit',
  } = {},
) {
  if (controller?.signal) {
    return { outcome: 'aborted', signal: controller.signal };
  }
  const plan = buildPortPlan({
    cliPort: ctx.args.port,
    envPort: ctx.environmentPort,
    savedPort: ctx.savedPort,
  });
  const envWarnings = buildEnvWarnings({
    env: ctx.env,
    configChoice: ctx.configChoice,
  });

  if (strict) {
    // Чужой живой сервер на этом data-dir — ошибка, а не повод подключиться
    // к нему по health: трей должен владеть только своим деревом процессов.
    const lock = readInstanceLock(ctx.dataDir);
    if (lock.alive && lock.holder) {
      return {
        outcome: 'error',
        code: 'data_dir_busy',
        message:
          `каталог данных уже занят живым процессом (PID ${lock.holder.pid}` +
          `${lock.holder.startedAt !== 'unknown' ? `, с ${lock.holder.startedAt}` : ''}): ${ctx.dataDir}`,
        exitCode: 1,
      };
    }
  } else {
    const existing = await findRunningInstance(plan.probeCandidates, (port) =>
      probeHealth(port),
    );
    if (existing) {
      return {
        outcome: existing.health.kind === 'degraded' ? 'degraded' : 'existing',
        existing: true,
        port: existing.port,
        health: existing.health,
        warnings: envWarnings,
      };
    }
  }

  if (controller?.signal) {
    return { outcome: 'aborted', signal: controller.signal };
  }
  try {
    ensureDataDir(ctx);
  } catch (error) {
    if (error instanceof LauncherError) {
      return {
        outcome: 'error',
        code: error.code ?? 'data_dir_unwritable',
        message: error.message,
        exitCode: 1,
      };
    }
    throw error;
  }

  let port;
  try {
    port = await selectPort({
      explicitPort: plan.explicitPort,
      candidates: plan.selectCandidates,
      isFree: isPortFree,
    });
  } catch (error) {
    if (error instanceof LauncherError) {
      return {
        outcome: 'error',
        code: error.code ?? 'port_unavailable',
        message: error.message,
        exitCode: 1,
      };
    }
    throw error;
  }

  let envInfo;
  try {
    envInfo = buildServerEnv({
      baseEnv: ctx.env,
      port,
      dataDir: ctx.dataDir,
      appDir: ctx.appDir,
      invocationCwd: ctx.invocationCwd,
      configChoice: ctx.configChoice,
    });
  } catch (error) {
    if (error instanceof LauncherError) {
      return {
        outcome: 'error',
        code: error.code ?? 'config_error',
        message: error.message,
        exitCode: 1,
      };
    }
    throw error;
  }

  // В интерфейсе лаунчера обновление идёт до старта сервера: так оператор
  // видит прогресс и бэкап, а ожидание /api/health не включает конвертацию.
  // Дочернему процессу ставим DCS_AUTO_UPGRADE=0, чтобы не сканировать data
  // второй раз; systemd/прямой запуск start.js делает это сам.
  const upgradeScript = findUpgradeScript(ctx.appDir, ctx.layout.kind);
  if (upgradeScript && !autoUpgradeDisabled(envInfo.env)) {
    const pipedUpgrade = upgradeStdio === 'pipe';
    const upgrade = spawnSync(process.execPath, [upgradeScript, '--auto'], {
      cwd: ctx.appDir,
      env: envInfo.env,
      stdio: pipedUpgrade ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (pipedUpgrade) {
      const upgradeOutput = `${upgrade.stdout ?? ''}${upgrade.stderr ?? ''}`;
      // stdout агента — только NDJSON; вывод конвертера идёт в stderr
      // (трей уводит его в desktop-agent.log) и не ломает протокол.
      if (upgradeOutput.trim() !== '') process.stderr.write(upgradeOutput);
    }
    if (upgrade.error) {
      return {
        outcome: 'error',
        code: 'data_upgrade_failed',
        message: `не удалось запустить data-upgrade --auto (${errorCode(upgrade.error)}); сервер не запущен.`,
        exitCode: 1,
      };
    }
    if (upgrade.signal) {
      return {
        outcome: 'error',
        code: 'data_upgrade_failed',
        message: `data-upgrade --auto прерван сигналом ${upgrade.signal}; сервер не запущен.`,
        exitCode: 1,
      };
    }
    if (upgrade.status !== 0) {
      return {
        outcome: 'error',
        code: 'data_upgrade_failed',
        message:
          `data-upgrade --auto завершился с кодом ${upgrade.status}; сервер не запущен. ` +
          'Исправьте данные или выполните ops/data-upgrade.mjs --dry-run (см. RUNNING.md).',
        exitCode: upgrade.status ?? 1,
      };
    }
    envInfo.env = { ...envInfo.env, DCS_AUTO_UPGRADE: '0' };
  }

  try {
    // Порт сохраняем до старта сервера: --connect/второй запуск найдут его
    // даже если сервер не поднимется. Счётчик запусков здесь не трогаем.
    writeLauncherState(ctx, { port });
  } catch (error) {
    return {
      outcome: 'error',
      code: 'state_write_failed',
      message: error instanceof Error ? error.message : String(error),
      exitCode: 1,
    };
  }

  if (controller?.signal) {
    return { outcome: 'aborted', signal: controller.signal };
  }

  let logFd = null;
  try {
    logFd = openServerLog(ctx);
  } catch (error) {
    return {
      outcome: 'error',
      code: 'log_unwritable',
      message: error instanceof Error ? error.message : String(error),
      exitCode: 1,
    };
  }

  const entryPath = path.join(ctx.appDir, ctx.layout.entry);
  let child;
  try {
    if (mirror) {
      child = spawn(process.execPath, [entryPath], {
        cwd: ctx.appDir,
        env: envInfo.env,
        // Четвёртый канал — Node IPC: штатная команда shutdown и признак
        // «родитель умер» для сервера (особенно на Windows, где SIGTERM нет).
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
      });
      teeChildOutput(child, logFd);
      logFd = null; // fd закрывает teeChildOutput на close/error
    } else {
      child = spawn(process.execPath, [entryPath], {
        cwd: ctx.appDir,
        env: envInfo.env,
        stdio: ['ignore', logFd, logFd, 'ipc'],
        windowsHide: true,
      });
      try {
        closeSync(logFd);
      } catch {
        /* закрыт */
      }
      logFd = null;
    }
  } catch (error) {
    if (logFd !== null) {
      try {
        closeSync(logFd);
      } catch {
        /* закрыт */
      }
    }
    return {
      outcome: 'error',
      code: 'start_failed',
      message: `не удалось запустить сервер (${entryPath}): ${errorCode(error)}`,
      exitCode: 1,
    };
  }

  const tracker = createChildTracker(child);
  controller?.attach(child, tracker);
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let degraded = null;
  while (Date.now() < deadline) {
    if (controller?.signal || tracker.exited) break;
    const health = await probeHealth(port, { timeoutMs: 800 });
    if (health.kind === 'healthy') {
      const backupReminder = recordSuccessfulLaunch(ctx, port);
      return {
        outcome: 'started',
        port,
        child,
        tracker,
        env: envInfo.env,
        warnings: envInfo.warnings,
        backupReminder,
      };
    }
    if (health.kind === 'degraded') {
      degraded = health;
      break;
    }
    await sleep(HEALTH_POLL_MS);
  }

  if (controller?.signal) {
    await stopChild(child, tracker, { logFile: ctx.logFile });
    controller.detach();
    const info = tracker.exitInfo;
    // Если сервер успел штатно обработать сигнал и вышел с кодом 0, лаунчер
    // завершается так же; иначе — кодом сигнала (130/143).
    return {
      outcome: 'aborted',
      signal: controller.signal,
      exitCode: info?.code ?? null,
    };
  }

  if (degraded) {
    if (keepDegraded) {
      // Сервер жив, но data-dir/диск недоступны: агент оставляет процесс и
      // показывает degraded с причиной, а не гасит его молча.
      return {
        outcome: 'degraded',
        existing: false,
        port,
        child,
        tracker,
        health: degraded,
        warnings: envInfo.warnings,
        logFile: ctx.logFile,
      };
    }
    await stopChild(child, tracker, { logFile: ctx.logFile });
    controller?.detach();
    return {
      outcome: 'degraded',
      existing: false,
      port,
      health: degraded,
      warnings: envInfo.warnings,
    };
  }

  if (tracker.exited) {
    const info = tracker.exitInfo;
    controller?.detach();
    const lock = readInstanceLock(ctx.dataDir);
    const lockBusy = lock.alive && lock.holder && lock.holder.pid !== child.pid;
    const logText = readLogTail(ctx.logFile, 30);
    const lockInLog = /Data directory is already in use/i.test(logText);
    if (lockBusy || lockInLog) {
      return {
        outcome: 'error',
        code: 'data_dir_busy',
        message: lock.alive
          ? `каталог данных уже занят живым процессом (PID ${lock.holder.pid}): ${ctx.dataDir}`
          : `каталог данных уже занят другим процессом: ${ctx.dataDir}`,
        exitCode: 1,
      };
    }
    return {
      outcome: 'error',
      code: 'start_failed',
      message:
        `сервер завершился до готовности (${formatExit(info)}); ` +
        `лог: ${ctx.logFile}`,
      exitCode: info?.code && info.code !== 0 ? info.code : 1,
    };
  }

  await stopChild(child, tracker, { logFile: ctx.logFile });
  controller?.detach();
  return {
    outcome: 'error',
    code: 'health_timeout',
    message:
      `сервер не ответил 200 от http://127.0.0.1:${port}/api/health за ` +
      `${Math.round(READY_TIMEOUT_MS / 1000)} с; лог: ${ctx.logFile}`,
    exitCode: 1,
  };
}

// ── вывод итогов ────────────────────────────────────────────────────────────

function printStarted(ctx, result) {
  const urls = resolveUrls(ctx, result.port);
  const warnings = collectWarnings({
    platform: ctx.platform,
    dataDir: ctx.dataDir,
    appDir: ctx.appDir,
    dataDirSource: ctx.dataDirSource,
    port: result.port,
    configChoice: ctx.configChoice,
    extraWarnings: result.warnings ?? [],
    lanAddresses: urls.lan,
  });
  console.log('');
  console.log('== Digital Character Sheets запущен ==');
  if (urls.lan.length > 0) {
    console.log(`  Адрес в LAN: ${urls.lan[0]}`);
    for (const url of urls.lan.slice(1)) console.log(`              ${url}`);
  } else {
    console.log('  Адрес в LAN: не найден (проверьте Wi-Fi/Ethernet)');
  }
  console.log(
    `  Подключение: ${buildBrowserUrl({ primary: urls.primary, openConnect: true })}`,
  );
  console.log(`  Loopback:    ${urls.loopback}`);
  console.log(`  Порт:        ${result.port}`);
  console.log(`  Данные:      ${ctx.dataDir}`);
  console.log(`  Лог:         ${ctx.logFile}`);
  console.log(`  Конфиг:      ${describeConfig(ctx.configChoice)}`);
  console.log('');
  printWarningsBlock(warnings);
  console.log('');
}

function printExisting(ctx, result) {
  const urls = resolveUrls(ctx, result.port);
  const warnings = collectWarnings({
    platform: ctx.platform,
    dataDir: ctx.dataDir,
    appDir: ctx.appDir,
    dataDirSource: ctx.dataDirSource,
    port: result.port,
    configChoice: ctx.configChoice,
    extraWarnings: result.warnings ?? [],
    lanAddresses: urls.lan,
  });
  console.log('');
  console.log('== Digital Character Sheets уже запущен ==');
  console.log(
    `  Второй экземпляр не запускаю: /api/health на порту ${result.port} ` +
      'отвечает 200 ok.',
  );
  if (urls.lan.length > 0) {
    console.log(`  Адрес в LAN: ${urls.lan[0]}`);
    for (const url of urls.lan.slice(1)) console.log(`              ${url}`);
  } else {
    console.log('  Адрес в LAN: не найден (проверьте Wi-Fi/Ethernet)');
  }
  console.log(
    `  Подключение: ${buildBrowserUrl({ primary: urls.primary, openConnect: true })}`,
  );
  console.log(`  Loopback:    ${urls.loopback}`);
  console.log(`  Порт:        ${result.port}`);
  console.log(`  Данные:      ${ctx.dataDir}`);
  console.log(`  Лог:         ${ctx.logFile}`);
  console.log(`  Конфиг:      ${describeConfig(ctx.configChoice)}`);
  console.log('');
  printWarningsBlock(warnings);
  console.log('');
}

function printDegraded(ctx, result) {
  const urls = resolveUrls(ctx, result.port);
  const dataDirCheck = result.health?.dataDirCheck ?? 'error';
  const status = result.health?.status ?? 'degraded';
  console.error('');
  console.error(
    'launcher: сервер отвечает 503/degraded, но каталог данных недоступен — ' +
      'второй экземпляр не запускаю.',
  );
  console.error(`  Адрес:          ${urls.primary}`);
  console.error(
    `  Health:         status=${status}, checks.dataDir=${dataDirCheck}`,
  );
  console.error(`  Порт:           ${result.port}`);
  console.error(`  Каталог данных: ${ctx.dataDir}`);
  console.error(`  Лог:            ${ctx.logFile}`);
  if (result.existing) {
    console.error(
      '  Сервер уже был запущен (не этим окном лаунчера); он остаётся работать.',
    );
  } else {
    console.error(
      '  Запущенный сервер остановлен: он не может писать в каталог данных.',
    );
  }
  console.error(
    '  Проверьте, что каталог существует и доступен на запись (RUNNING.md, ' +
      'раздел «503/degraded»), затем остановите/запустите сервер заново.',
  );
  console.error('');
}

// ── режимы: --connect, --headless, меню ─────────────────────────────────────

async function runConnect(ctx) {
  const plan = buildPortPlan({
    cliPort: ctx.args.port,
    envPort: ctx.environmentPort,
    savedPort: ctx.savedPort,
  });
  const existing = await findRunningInstance(plan.probeCandidates, (port) =>
    probeHealth(port),
  );
  let port;
  if (existing) {
    port = existing.port;
  } else {
    try {
      port = await selectPort({
        explicitPort: plan.explicitPort,
        candidates: plan.selectCandidates,
        isFree: isPortFree,
      });
    } catch (error) {
      if (error instanceof LauncherError) {
        printError(error.message);
        return 1;
      }
      throw error;
    }
  }
  const urls = resolveUrls(ctx, port);
  console.log('');
  console.log('== Адреса для подключения ==');
  if (existing) {
    const degraded = existing.health.kind === 'degraded';
    console.log(
      `  Сервер:   запущен на порту ${port}` +
        (degraded
          ? ` (health 503: ${degradedHealthReason(existing.health)})`
          : ' (health 200 ok)'),
    );
  } else {
    console.log(
      `  Сервер:   не запущен; адреса будут доступны после запуска (порт ${port})`,
    );
  }
  if (urls.lan.length > 0) {
    for (const url of urls.lan) console.log(`  LAN:      ${url}`);
  } else {
    console.log('  LAN:      не найден (проверьте Wi-Fi/Ethernet)');
  }
  // --connect только печатает адреса и выходит; страницу /connect не открывает,
  // но её URL полезен, чтобы продиктовать игрокам одну ссылку.
  console.log(
    `  Страница: ${buildBrowserUrl({ primary: urls.primary, openConnect: true })}`,
  );
  console.log(`  Loopback: ${urls.loopback}`);
  console.log(`  Данные:   ${ctx.dataDir}`);
  console.log(
    '  Только доверенная сеть: HTTP, пароли и cookie идут открытым текстом.',
  );
  if (existing?.health.kind === 'degraded') {
    const diskLow =
      existing.health.diskCheck === 'low' &&
      existing.health.dataDirCheck === 'ok';
    console.error(
      diskLow
        ? 'launcher: health 503, checks.disk=low — свободное место на диске ниже порога; сервер не сможет надёжно записывать данные.'
        : `launcher: health 503, checks.dataDir=${existing.health.dataDirCheck ?? 'error'}${existing.health.diskCheck === 'low' ? ', checks.disk=low' : ''} — каталог данных недоступен; сервер не сможет работать с данными.`,
    );
  }
  console.log('');
  return 0;
}

function waitForServerExit(child, tracker, controller) {
  // Принудительный fallback и таймауты живут в stopChild: контроллер сигналов
  // запускает ту же штатную остановку; здесь только ждём выхода сервера.
  return new Promise((resolve) => {
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      resolve(code);
    };
    tracker.exitPromise.then((info) => {
      if (controller.signal) {
        finish(info.code ?? signalExitCode(controller.signal));
      } else if (info.signal) {
        finish(signalExitCode(info.signal));
      } else {
        finish(info.code ?? 0);
      }
    });
  });
}

async function runHeadless(ctx) {
  const controller = createStopController({ logFile: ctx.logFile });
  // Родитель (kit-smoke, тесты, обёртка) может штатно остановить лаунчер
  // командой по IPC; обрыв канала тоже гасит сервер, чтобы не оставить сироту.
  const onParentMessage = (message) => {
    if (message && message.type === 'shutdown') controller.handle('ipc');
  };
  const onParentDisconnect = () => controller.handle('ipc-disconnect');
  process.on('message', onParentMessage);
  process.on('disconnect', onParentDisconnect);
  try {
    const result = await launchServer(ctx, { mirror: true, controller });
    if (result.outcome === 'aborted') {
      return result.exitCode ?? signalExitCode(result.signal);
    }
    if (result.outcome === 'existing') {
      printExisting(ctx, result);
      printCredentials(ctx);
      return 0;
    }
    if (result.outcome === 'degraded') {
      printDegraded(ctx, result);
      return 1;
    }
    if (result.outcome === 'error') {
      printError(result.message);
      printLogTail(ctx);
      return result.exitCode ?? 1;
    }
    printStarted(ctx, result);
    printCredentials(ctx, { hintIfMissing: true });
    if (result.backupReminder) printBackupReminder(ctx);
    console.log(
      '  Сервер работает в foreground; остановка — Ctrl+C или SIGTERM (штатная).',
    );
    console.log('');
    return await waitForServerExit(result.child, result.tracker, controller);
  } finally {
    process.removeListener('message', onParentMessage);
    process.removeListener('disconnect', onParentDisconnect);
    controller.dispose();
  }
}

// ── меню ────────────────────────────────────────────────────────────────────

function askWithClose(rl, prompt) {
  return new Promise((resolve) => {
    if (rl.closed) {
      resolve(null);
      return;
    }
    let settled = false;
    const onClose = () => {
      if (settled) return;
      settled = true;
      resolve(null);
    };
    rl.once('close', onClose);
    rl.question(prompt, (answer) => {
      if (settled) return;
      settled = true;
      rl.removeListener('close', onClose);
      resolve(answer);
    });
  });
}

async function stopSession(ctx, session, { quiet = false } = {}) {
  if (!session.child) return false;
  const wasRunning = !session.tracker?.exited;
  if (wasRunning) {
    if (!quiet)
      console.log(
        '  Останавливаю сервер (штатная остановка, жду завершения)...',
      );
    await stopChild(session.child, session.tracker, { logFile: ctx.logFile });
  }
  session.child = null;
  session.tracker = null;
  session.port = null;
  if (wasRunning && !quiet) {
    console.log('  Сервер остановлен, порт свободен.');
  }
  return wasRunning;
}

function printMenu(ctx, session) {
  if (session.child && session.tracker?.exited) {
    const info = session.tracker.exitInfo;
    session.child = null;
    session.tracker = null;
    session.port = null;
    console.log(
      `\n[!] Сервер завершился (${formatExit(info)}); смотрите лог: ${ctx.logFile}`,
    );
  }
  console.log('');
  console.log('== Digital Character Sheets — лаунчер ==');
  if (session.child && session.port) {
    const urls = resolveUrls(ctx, session.port);
    console.log(`  Сервер:   запущен, порт ${session.port}`);
    if (urls.lan.length > 0) {
      console.log(`  LAN:      ${urls.lan[0]}`);
      for (const url of urls.lan.slice(1)) console.log(`            ${url}`);
    } else {
      console.log('  LAN:      не найден');
    }
    console.log(`  Loopback: ${urls.loopback}`);
  } else {
    console.log('  Сервер:   остановлен');
  }
  console.log(`  Данные:   ${ctx.dataDir}`);
  console.log(`  Лог:      ${ctx.logFile}`);
  console.log(`  Конфиг:   ${describeConfig(ctx.configChoice)}`);
  console.log('');
  console.log('  1) Запустить');
  console.log('  2) Остановить');
  console.log('  3) Перезапустить');
  console.log('  4) Бэкап');
  console.log('  5) Восстановить');
  console.log('  6) Показать логи');
  console.log('  7) Открыть папку данных');
  console.log('  8) Выход');
}

/** Начальный запуск из меню; возвращает исход launchServer. */
async function launchForMenu(
  ctx,
  session,
  { openBrowser = false, controller = null } = {},
) {
  const result = await launchServer(ctx, {
    mirror: false,
    controller,
  });
  if (result.outcome === 'aborted') return 'aborted';
  if (result.outcome === 'existing') {
    printExisting(ctx, result);
    printCredentials(ctx);
    if (openBrowser) openBrowserSafely(ctx, result.port);
    return 'existing';
  }
  if (result.outcome === 'degraded') {
    printDegraded(ctx, result);
    return 'degraded';
  }
  if (result.outcome === 'error') {
    printError(result.message);
    printLogTail(ctx);
    return 'error';
  }
  session.child = result.child;
  session.tracker = result.tracker;
  session.port = result.port;
  printStarted(ctx, result);
  printCredentials(ctx, { hintIfMissing: true });
  if (openBrowser) openBrowserSafely(ctx, result.port);
  if (result.backupReminder) printBackupReminder(ctx);
  return 'started';
}

async function menuStart(ctx, session) {
  if (session.child && !session.tracker?.exited) {
    console.log(
      '  Сервер уже запущен; используйте «Перезапустить» или «Остановить».',
    );
    return;
  }
  await launchForMenu(ctx, session, { openBrowser: false });
}

async function menuStop(ctx, session) {
  if (!session.child) {
    console.log('  Сервер, запущенный лаунчером, не работает.');
    const plan = buildPortPlan({
      cliPort: ctx.args.port,
      envPort: ctx.environmentPort,
      savedPort: ctx.savedPort,
    });
    const running = await findRunningInstance(plan.probeCandidates, (port) =>
      probeHealth(port),
    );
    if (running) {
      console.log(
        `  На порту ${running.port} отвечает другой экземпляр (health ${running.health.kind}); ` +
          'остановите его вручную (systemd, Ctrl+C в его окне или другое окно лаунчера).',
      );
    }
    return;
  }
  await stopSession(ctx, session);
}

async function menuRestart(ctx, session) {
  if (session.child) {
    await stopSession(ctx, session);
  } else {
    console.log('  Сервер не запущен — запускаю.');
  }
  await launchForMenu(ctx, session, { openBrowser: false });
}

async function menuBackup(ctx, session) {
  const script = findBackupScript(ctx.appDir);
  if (!script) {
    printError(
      'не найден скрипт бэкапа: ожидается ops/dcs-backup.mjs (архив) или ' +
        'scripts/dcs-backup.mjs (чекаут); проверьте состав архива.',
    );
    return;
  }
  let backupDir;
  try {
    backupDir = resolveBackupDir({
      dataDir: ctx.dataDir,
      env: ctx.env,
      invocationCwd: ctx.invocationCwd,
    });
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return;
  }
  if (session.child && !session.tracker?.exited) {
    console.log(
      '  Сервер запущен: бэкап допустим, но для согласованной копии лучше ' +
        'остановить сервер (меню: Остановить).',
    );
  }
  console.log(
    `  Запускаю бэкап: ${script} ${buildBackupArgs({ dataDir: ctx.dataDir, backupDir }).join(' ')}`,
  );
  const result = spawnSync(
    process.execPath,
    [script, ...buildBackupArgs({ dataDir: ctx.dataDir, backupDir })],
    {
      cwd: ctx.appDir,
      env: ctx.env,
      stdio: 'inherit',
      windowsHide: true,
    },
  );
  if (result.error) {
    printError(`не удалось запустить бэкап: ${result.error.message}`);
    return;
  }
  if (result.status !== 0) {
    printError(
      `бэкап завершился с кодом ${result.status}; смотрите сообщения выше. ` +
        'Данные при этом не изменяются.',
    );
    return;
  }
  const backups = listBackupArchives(backupDir);
  if (backups.length > 0) {
    console.log(`  Готово. Последний бэкап: ${backups[0].path}`);
  } else {
    console.log(
      `  Бэкап завершён, но архивов в ${backupDir} не найдено — проверьте вывод dcs-backup.`,
    );
  }
  console.log(
    `  Бэкапы лежат в ${backupDir}; это персональные данные и секреты — ` +
      'храните их вне общего доступа и копируйте offsite.',
  );
  // Бэкап уже создан: даже если launcher.json не обновился, успех не отменяем.
  const stateUpdate = recordBackupInState(ctx, {
    portHint: session.port ?? ctx.savedPort,
  });
  if (!stateUpdate.updated) {
    console.warn(
      `launcher: бэкап готов, но ${stateUpdate.warning}; напоминание о бэкапе ` +
        'может повториться.',
    );
  }
}

async function menuRestore(ctx, session, ask) {
  // Порт до остановки: понадобится, если в восстановленном data-dir нет
  // launcher.json, а дату бэкапа всё равно нужно зафиксировать.
  const previousPort = session.port ?? ctx.savedPort;
  if (session.child && !session.tracker?.exited) {
    console.log('  Останавливаю сервер на время восстановления...');
    await stopSession(ctx, session);
  }

  const plan = buildPortPlan({
    cliPort: ctx.args.port,
    envPort: ctx.environmentPort,
    savedPort: ctx.savedPort,
  });
  const running = await findRunningInstance(plan.probeCandidates, (port) =>
    probeHealth(port),
  );
  if (running) {
    printError(
      `сервер всё ещё отвечает на порту ${running.port} (health ${running.health.kind}); ` +
        'восстановление прервано. Остановите его (systemd/Ctrl+C/другое окно) и повторите.',
    );
    return;
  }

  let backupDir;
  try {
    backupDir = resolveBackupDir({
      dataDir: ctx.dataDir,
      env: ctx.env,
      invocationCwd: ctx.invocationCwd,
    });
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return;
  }
  const backups = listBackupArchives(backupDir);
  if (backups.length === 0) {
    console.log(
      `  Бэкапов нет в ${backupDir}. Сначала сделайте бэкап (меню: Бэкап).`,
    );
    return;
  }

  console.log('');
  console.log(`  Бэкапы в ${backupDir}:`);
  backups.forEach((backup, index) => {
    const size = backup.size !== null ? ` — ${formatBytes(backup.size)}` : '';
    console.log(`    ${index + 1}) ${backup.name}${size}`);
  });
  const choice = await ask('  Номер бэкапа для восстановления (q — отмена): ');
  if (choice === null) return;
  const trimmed = choice.trim().toLowerCase();
  if (
    trimmed === '' ||
    trimmed === 'q' ||
    trimmed === 'cancel' ||
    trimmed === 'отмена'
  ) {
    console.log('  Отменено.');
    return;
  }
  const index = Number(trimmed);
  if (!Number.isInteger(index) || index < 1 || index > backups.length) {
    printError(
      `неверный номер: ${choice.trim()} (ожидается 1..${backups.length} или q)`,
    );
    return;
  }
  const chosen = backups[index - 1];
  const beforePreview = buildBeforeRestorePath({
    dataDir: ctx.dataDir,
    now: new Date(),
  });
  console.log('');
  console.log(`  Будет восстановлен: ${chosen.path}`);
  console.log(`  Текущий каталог данных: ${ctx.dataDir}`);
  console.log(`  Он будет перемещён (не удалён): ${beforePreview}`);
  console.log(
    '  Сервер остановлен; после распаковки запустите его из меню и ' +
      'проверьте /api/health, /api/version и вход.',
  );
  const answer = await ask('  Восстановить? [y/N]: ');
  if (answer === null) return;
  const confirm = answer.trim().toLowerCase();
  if (!['y', 'yes', 'д', 'да'].includes(confirm)) {
    console.log('  Отменено; данные не изменены.');
    return;
  }

  try {
    const result = await restoreBackup({
      archivePath: chosen.path,
      dataDir: ctx.dataDir,
      now: new Date(),
    });
    // Восстановленный data-dir мог принести свой launcher.json (или не иметь
    // его): перечитываем порт и фиксируем бэкап уже поверх восстановленного.
    refreshLauncherState(ctx);
    const stateUpdate = recordBackupInState(ctx, { portHint: previousPort });
    console.log('');
    console.log(
      `  Готово: данные восстановлены из ${chosen.name} в ${result.dataDir} ` +
        `(файлов: ${result.entries}).`,
    );
    if (result.checksum === 'missing') {
      console.log(
        `  Примечание: ${chosen.name}.sha256 не найден — целостность проверена ` +
          'только tar -tzf; при возможности сверьте SHA-256 вручную.',
      );
    }
    if (result.beforeRestore) {
      console.log(
        `  Старый каталог сохранён: ${result.beforeRestore} — не удаляйте его, ` +
          'пока не проверите вход и данные.',
      );
    }
    console.log(
      '  Запустите сервер (меню: Запустить), проверьте /api/health, ' +
        '/api/version и вход. После проверки старый каталог можно удалить.',
    );
    console.log(
      '  Если бэкап снят со старой версии данных, сначала выполните ' +
        'ops/data-upgrade.mjs (см. RUNNING.md).',
    );
    if (!stateUpdate.updated) {
      console.warn(
        `launcher: данные восстановлены, но ${stateUpdate.warning}; ` +
          'напоминание о бэкапе может повториться.',
      );
    }
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    console.log(
      '  Старый каталог данных не удаляется: при ошибке до распаковки он не ' +
        'тронут, при ошибке распаковки возвращается на место (см. сообщение выше).',
    );
  }
}

function menuLogs(ctx) {
  if (!existsSync(ctx.logFile)) {
    console.log(`  Лога ещё нет: ${ctx.logFile}`);
    return;
  }
  const info = readCredentials(ctx);
  const secrets = info.credentials ? [info.credentials.password] : [];
  const text = readLogTail(ctx.logFile, LOG_TAIL_LINES);
  console.log(`  Лог: ${ctx.logFile}`);
  if (!text.trim()) {
    console.log('  (лог пуст)');
    return;
  }
  console.log('');
  console.log(redactSecrets(text, secrets));
}

function menuOpenFolder(ctx) {
  try {
    ensureDataDir(ctx);
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return;
  }
  const { command, args } = folderOpenCommand(ctx.platform, ctx.dataDir);
  console.log(`  Папка данных: ${ctx.dataDir}`);
  openExternal(
    ctx,
    command,
    args,
    `не удалось открыть папку данных (${command}); откройте вручную: ${ctx.dataDir}`,
  );
}

async function runMenu(ctx) {
  const controller = createStopController({ logFile: ctx.logFile });
  const session = { child: null, tracker: null, port: null };
  let rl = null;
  let shuttingDown = false;
  const requestShutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      rl?.close();
    } catch {
      /* уже закрыт */
    }
  };
  controller.onSignal = requestShutdown;

  try {
    const initial = await launchForMenu(ctx, session, {
      openBrowser: true,
      controller,
    });
    if (initial === 'aborted')
      return signalExitCode(controller.signal ?? 'SIGTERM');
    if (controller.signal) {
      await stopSession(ctx, session, { quiet: true });
      return signalExitCode(controller.signal);
    }
    if (initial === 'existing') return 0;
    if (initial !== 'started') return 1;

    rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    // Ctrl+C в readline приходит событием интерфейса, а не процессу: ведём
    // его через тот же контроллер, что и SIGTERM, чтобы сервер погасился штатно.
    rl.on('SIGINT', () => {
      controller.handle('SIGINT');
      requestShutdown();
    });
    const ask = (prompt) => askWithClose(rl, prompt);

    while (!shuttingDown && !controller.signal) {
      printMenu(ctx, session);
      const answer = await ask('  Выбор (1–8): ');
      if (answer === null || shuttingDown || controller.signal) break;
      const choice = answer.trim().toLowerCase();
      if (choice === '') continue;
      if (['8', 'q', 'quit', 'exit', '0'].includes(choice)) break;
      try {
        if (choice === '1') {
          await menuStart(ctx, session);
        } else if (choice === '2') {
          await menuStop(ctx, session);
        } else if (choice === '3') {
          await menuRestart(ctx, session);
        } else if (choice === '4') {
          await menuBackup(ctx, session);
        } else if (choice === '5') {
          await menuRestore(ctx, session, ask);
        } else if (choice === '6') {
          menuLogs(ctx);
        } else if (choice === '7') {
          menuOpenFolder(ctx);
        } else {
          console.log('  Неизвестный пункт; введите число 1–8.');
        }
      } catch (error) {
        printError(error instanceof Error ? error.message : String(error));
      }
    }
  } finally {
    controller.dispose();
    try {
      rl?.close();
    } catch {
      /* уже закрыт */
    }
    await stopSession(ctx, session);
  }
  return 0;
}

// ── точка входа ─────────────────────────────────────────────────────────────

function prepareContext(args) {
  const invocationCwd = process.cwd();
  const env = process.env;
  const launcherDir = path.dirname(fileURLToPath(import.meta.url));
  const envPortRaw = envString(env, 'PORT');
  let environmentPort = null;
  if (envPortRaw !== null) {
    environmentPort = parsePortValue(envPortRaw);
    if (environmentPort === null) {
      throw new LauncherError(
        `PORT=${envPortRaw}: ожидается целое число 1..65535`,
      );
    }
  }
  const layout = resolveAppLayout({ launcherDir, exists: existsSync });
  try {
    process.chdir(layout.appDir);
  } catch (error) {
    throw new LauncherError(
      `не удалось перейти в папку приложения ${layout.appDir}: ${errorCode(error)}`,
    );
  }
  const { dataDir, source: dataDirSource } = resolveDataDir({
    platform: process.platform,
    env,
    homedir: os.homedir(),
    appDir: layout.appDir,
    invocationCwd,
    dataDirFlag: args.dataDir,
    portable: args.portable,
  });
  const ctx = {
    args,
    env,
    platform: process.platform,
    invocationCwd,
    launcherDir,
    appDir: layout.appDir,
    layout,
    dataDir,
    dataDirSource,
    environmentPort,
    statePath: path.join(dataDir, LAUNCHER_STATE_FILE),
    logFile: path.join(dataDir, 'logs', SERVER_LOG_FILE),
    version: readAppVersion(layout.appDir),
    savedPort: null,
    launcherState: null,
    configChoice: null,
  };
  ctx.configChoice = resolveConfigChoice({
    env,
    appDir: ctx.appDir,
    invocationCwd,
  });
  refreshLauncherState(ctx);
  return ctx;
}

/**
 * Точка входа CLI. Возвращает код выхода; не вызывает process.exit, чтобы
 * stdout/stderr успели дописаться (принудительный fallback живёт в stopChild).
 */
export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (args.help) {
    console.log(buildHelpText());
    return 0;
  }
  if (!isNodeVersionSupported()) {
    printError(
      `нужен Node.js >= ${MIN_NODE_VERSION}, запущен v${process.versions.node}. ` +
        'Установите Node.js 22.12+ (LTS 24) или используйте L1-комплект с runtime/.',
    );
    return 1;
  }
  if (args.desktopAgent) {
    // Агент живёт в отдельном модуле (его копируют в корень архива рядом с
    // launcher.mjs); динамический импорт не тянет его в обычные запуски.
    const { runDesktopAgent } = await import('./desktop-agent.mjs');
    return await runDesktopAgent();
  }
  let ctx;
  try {
    ctx = prepareContext(args);
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return 1;
  }
  try {
    if (args.connect) return await runConnect(ctx);
    if (args.headless) return await runHeadless(ctx);
    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    if (!interactive) {
      console.error(
        'launcher: stdin не терминал — меню недоступно, работаю как --headless ' +
          '(без меню и браузера). Для меню запустите start.cmd/start.command/' +
          'start.sh в терминале.',
      );
      return await runHeadless(ctx);
    }
    return await runMenu(ctx);
  } catch (error) {
    printError(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  try {
    return realpathSync(process.argv[1]) === realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(self);
  }
}

if (isDirectRun()) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`launcher: ${error?.stack ?? error}`);
      process.exitCode = 1;
    },
  );
}
