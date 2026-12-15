#!/usr/bin/env node
/**
 * ─── LANDMARK: KIT SMOKE ────────────────────────────────────────────────────
 * Smoke L1-комплекта для CI-матрицы (win-x64, mac-arm64, linux-x64) и ручной
 * проверки распакованного архива. Скрипт самодостаточен: только `node:*`, без
 * зависимостей из репозитория и без `npm`, поэтому его можно запускать
 * рантаймом из комплекта против распакованного комплекта:
 *
 *   <kit>/runtime/node scripts/kit-smoke.mjs --app-dir <kit>
 *
 * Что проверяется на временном data-dir (профиль пользователя и `./data` не
 * трогаются):
 *   1. лаунчер в `--headless --no-open` поднимает сервер, `/api/health` → 200;
 *   2. `/api/version` отдаёт версию (совпадает с package.json комплекта) и
 *      commit — печатаются в вывод;
 *   3. `/privacy` → 404: лаунчер подставил приватный пресет (Q9=A);
 *   4. `POST /api/auth/register` без consent (Origin `http://127.0.0.1:<port>`)
 *      → 200 и `Set-Cookie` с `dcs_session` без `Secure`/`__Host-`;
 *   5. `GET /api/characters` с cookie регистрации → 200, без cookie → 401;
 *   6. `POST /api/auth` (вход) → 200 и такая же LAN-cookie; `/api/characters`
 *      с cookie входа → 200;
 *   7. пароль первого администратора из `.initial-admin.txt` (и пароль
 *      smoke-пользователя) отсутствует в `<data-dir>/logs/server.log`;
 *   8. остановка: Linux/macOS — SIGTERM, лаунчер обязан выйти с кодом 0,
 *      `.instance.lock` снят, порт свободен; Windows — `taskkill /PID <launcher>
 *      /T /F`, проверяются свободный порт и отсутствие дочернего сервера
 *      (жёсткое завершение и невозможность проверить код выхода — осознанное
 *      отличие Windows: SIGTERM там не доставляется как POSIX-сигнал).
 *
 * Секреты (пароль smoke-пользователя, пароль первого администратора, значения
 * `dcs_session`) не печатаются: хвосты логов при ошибке редактируются, а
 * `--keep` оставляет файлы для отладки. Временный data-dir удаляется всегда,
 * кроме `--keep`.
 *
 * Коды выхода: 0 — все проверки прошли; 1 — ошибка/таймаут (с хвостом логов).
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Сколько ждём `/api/health` 200: холодный старт Next + bootstrap админа. */
const HEALTH_TIMEOUT_MS = 90_000;
const HEALTH_POLL_MS = 500;
const HEALTH_REQUEST_TIMEOUT_MS = 5_000;
/** Таймаут одного HTTP-запроса проверок (регистрация/вход включают scrypt). */
const STEP_TIMEOUT_MS = 30_000;
/** Ожидание штатного выхода лаунчера после SIGTERM. */
const STOP_TIMEOUT_MS = 30_000;
const FORCE_KILL_TIMEOUT_MS = 5_000;
/** Windows: taskkill /T /F и ожидание освобождения порта. */
const WINDOWS_KILL_TIMEOUT_MS = 20_000;
const PORT_FREE_TIMEOUT_MS = 15_000;
const LOCK_TIMEOUT_MS = 3_000;
/** Минимум для start.js/launcher.mjs (package.json engines). */
const MIN_NODE_VERSION = [22, 12];

const HELP = `Kit smoke L1-комплекта: запуск launcher.mjs, health, приватный режим,
регистрация, cookie, вход, /api/characters, утечка пароля в лог и остановка.

Запуск:
  node scripts/kit-smoke.mjs --app-dir <распакованный kit>
  node scripts/kit-smoke.mjs --app-dir <kit> --node <kit>/runtime/node
  node scripts/kit-smoke.mjs --help

Аргументы:
  --app-dir DIR   каталог распакованного L1-комплекта (по умолчанию текущий)
  --node PATH     Node для запуска launcher.mjs; по умолчанию
                  <app-dir>/runtime/node (Windows: runtime\\node.exe)
  --port PORT     порт 1..65535; без флага выбирается свободный
  --keep          не удалять временный data-dir и логи (отладка/артефакты CI)
  -h, --help      эта справка

Проверки:
  * /api/health -> 200; /api/version -> версия и commit печатаются;
  * /privacy -> 404 (лаунчер включает приватный пресет);
  * POST /api/auth/register (Origin http://127.0.0.1:<port>, без consent) -> 200;
  * Set-Cookie: dcs_session без Secure и без префикса __Host-;
  * GET /api/characters с cookie -> 200, без cookie -> 401;
  * POST /api/auth (вход) -> 200, cookie входа; GET /api/characters -> 200;
  * пароль из .initial-admin.txt отсутствует в <data-dir>/logs/server.log;
  * остановка: Linux/macOS — SIGTERM, exit 0, .instance.lock снят, порт
    свободен; Windows — taskkill /PID <launcher> /T /F, порт свободен,
    дочерний сервер не остался (код выхода лаунчера на Windows не проверяется:
    SIGTERM не доставляется как POSIX-сигнал, это осознанное отличие).

Временный data-dir создаётся в системном temp и удаляется в конце (кроме
--keep). Пароли и значения сессий не печатаются; при ошибке показываются
отредактированные хвосты server.log и launcher.log.

Коды выхода: 0 — все проверки прошли; 1 — ошибка/таймаут.
`;

/** Ошибка smoke с понятным текстом (без стека в обычном выводе). */
export class KitSmokeError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'KitSmokeError';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Путь к Node по умолчанию: приватный рантайм комплекта. */
export function defaultNodePath(appDir, platform = process.platform) {
  return path.join(
    appDir,
    'runtime',
    platform === 'win32' ? 'node.exe' : 'node',
  );
}

function parsePortValue(value, flag = '--port') {
  const text = String(value ?? '');
  if (!/^\d+$/.test(text)) {
    throw new KitSmokeError(
      `${flag} требует целое число 1..65535, получено: ${text || '(пусто)'} (см. --help)`,
    );
  }
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new KitSmokeError(
      `${flag} требует целое число 1..65535, получено: ${text} (см. --help)`,
    );
  }
  return port;
}

/** Взять значение флага `--flag VALUE` или `--flag=VALUE`. */
function takeOptionValue(argv, index, flag) {
  const raw = argv[index];
  if (raw.startsWith(`${flag}=`)) {
    const inline = raw.slice(flag.length + 1);
    if (!inline) {
      throw new KitSmokeError(`${flag} требует значение (см. --help)`);
    }
    return { value: inline, nextIndex: index };
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new KitSmokeError(`${flag} требует значение (см. --help)`);
  }
  return { value, nextIndex: index + 1 };
}

/**
 * Разобрать аргументы командной строки. Чистая функция (cwd и platform
 * передаются для тестов); `--help` не требует остальных флагов.
 *
 * @param {string[]} argv
 * @param {{ cwd?: string, platform?: NodeJS.Platform }} [options]
 */
export function parseKitSmokeArgs(argv, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const platform = options.platform ?? process.platform;
  let help = false;
  let keep = false;
  let appDirValue = null;
  let nodeValue = null;
  let portValue = null;

  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === '--help' || raw === '-h') {
      help = true;
      continue;
    }
    if (raw === '--keep') {
      keep = true;
      continue;
    }
    if (raw === '--app-dir' || raw.startsWith('--app-dir=')) {
      const taken = takeOptionValue(argv, index, '--app-dir');
      appDirValue = taken.value;
      index = taken.nextIndex;
      continue;
    }
    if (raw === '--node' || raw.startsWith('--node=')) {
      const taken = takeOptionValue(argv, index, '--node');
      nodeValue = taken.value;
      index = taken.nextIndex;
      continue;
    }
    if (raw === '--port' || raw.startsWith('--port=')) {
      const taken = takeOptionValue(argv, index, '--port');
      portValue = parsePortValue(taken.value);
      index = taken.nextIndex;
      continue;
    }
    throw new KitSmokeError(
      `неизвестный аргумент: ${raw} (список флагов: --help)`,
    );
  }

  const appDir = appDirValue
    ? path.resolve(cwd, appDirValue)
    : path.resolve(cwd);
  const nodePath = nodeValue
    ? path.resolve(cwd, nodeValue)
    : defaultNodePath(appDir, platform);
  return { help, keep, appDir, nodePath, port: portValue };
}

/** Базовый URL стенда: только loopback, как и проверяемый Origin. */
export function buildBaseUrl(port) {
  const value = typeof port === 'string' ? parsePortValue(port) : port;
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new KitSmokeError(`недопустимый порт: ${String(port)}`);
  }
  return `http://127.0.0.1:${value}`;
}

/**
 * Разобрать значения `Set-Cookie` в `{ name, value, attributes }`.
 * Атрибуты — без пустых элементов; значение cookie сохраняется как есть.
 * @param {string[] | string} headers
 */
export function parseSetCookieHeaders(headers) {
  const list = Array.isArray(headers) ? headers : [headers];
  const cookies = [];
  for (const raw of list) {
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    const parts = raw
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    const pair = parts.shift() ?? '';
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    cookies.push({
      name: pair.slice(0, eq).trim(),
      value: pair.slice(eq + 1),
      attributes: parts,
    });
  }
  return cookies;
}

/**
 * Нарушения LAN-контракта cookie: `Secure` по HTTP не отправится браузером, а
 * `__Host-`/`__Secure-` без `Secure` невалидны. Возвращает список причин.
 * @param {string[] | string} headers
 */
export function cookieFlagViolations(headers) {
  const violations = [];
  for (const cookie of parseSetCookieHeaders(headers)) {
    if (cookie.name.startsWith('__Host-')) {
      violations.push(
        `cookie ${cookie.name}: префикс __Host- недопустим в LAN-режиме`,
      );
    }
    if (cookie.name.startsWith('__Secure-')) {
      violations.push(
        `cookie ${cookie.name}: префикс __Secure- недопустим в LAN-режиме`,
      );
    }
    for (const attribute of cookie.attributes) {
      const name = attribute.split('=')[0].trim().toLowerCase();
      if (name === 'secure') {
        violations.push(
          `cookie ${cookie.name}: атрибут Secure недопустим по HTTP в LAN`,
        );
      }
    }
  }
  return violations;
}

/** Собрать пару `name=value` для заголовка Cookie; null — cookie не найдена. */
export function findCookiePair(headers, name = 'dcs_session') {
  const cookie = parseSetCookieHeaders(headers).find(
    (item) => item.name === name,
  );
  return cookie ? `${cookie.name}=${cookie.value}` : null;
}

/** Пароль из `.initial-admin.txt` (строка `Password: ...`); null — не найден. */
export function parseInitialAdminPassword(text) {
  const match = /^Password:\s+(\S+)\s*$/m.exec(String(text ?? ''));
  return match ? match[1] : null;
}

/**
 * Заменить секреты в тексте перед печатью: пароли, их URL-кодированные
 * варианты и значения сессий. Короткие строки (<4) не трогаем, чтобы не
 * портить обычный вывод.
 */
export function redactSecrets(text, secrets = []) {
  let safe = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length < 4) continue;
    safe = safe.split(secret).join('[redacted]');
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) safe = safe.split(encoded).join('[redacted]');
  }
  safe = safe.replace(/dcs_session=[^;\s"']+/g, 'dcs_session=[redacted]');
  return safe;
}

/**
 * Проверить, что порт свободен: попытка занять его на loopback. Возвращает
 * false и при занятом порте, и при любой ошибке доступа — «не смогли
 * проверить» не должно выглядеть как «свободен».
 * @param {number} port
 * @param {string} [host]
 */
export function isPortFree(port, host = '127.0.0.1', timeoutMs = 2000) {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const server = net.createServer();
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
    timer = setTimeout(() => finish(false), timeoutMs);
    timer.unref?.();
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => finish(true));
    });
  });
}

/** Выбрать свободный порт: слушаем `0.0.0.0:0` и сразу освобождаем. */
export function findFreePort(host = '0.0.0.0') {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

/** Дождаться освобождения порта; true — свободен до дедлайна. */
export async function waitForPortFree(
  port,
  timeoutMs = PORT_FREE_TIMEOUT_MS,
  intervalMs = 250,
  host = '127.0.0.1',
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await isPortFree(port, host)) return true;
    if (Date.now() >= deadline) return false;
    await sleep(intervalMs);
  }
}

/**
 * Ждать `/api/health` 200 со `status: 'ok'` (503/degraded — сервер жив, но
 * data-dir недоступен; ждём до таймаута, как лаунчер). `shouldAbort` даёт
 * прерваться сразу, если лаунчер уже завершился.
 *
 * @param {{
 *   baseUrl: string,
 *   timeoutMs?: number,
 *   intervalMs?: number,
 *   fetchImpl?: typeof fetch,
 *   shouldAbort?: () => string | null,
 * }} options
 */
export async function waitForHealth({
  baseUrl,
  timeoutMs = HEALTH_TIMEOUT_MS,
  intervalMs = HEALTH_POLL_MS,
  fetchImpl = globalThis.fetch,
  shouldAbort = () => null,
}) {
  const deadline = Date.now() + timeoutMs;
  let last = 'запросов ещё не было';
  while (Date.now() < deadline) {
    const abort = shouldAbort();
    if (abort) throw new KitSmokeError(abort);
    try {
      const response = await fetchImpl(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(HEALTH_REQUEST_TIMEOUT_MS),
        headers: { Accept: 'application/json' },
      });
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (response.ok && body?.status === 'ok') {
        return { status: response.status, body };
      }
      last = response.ok
        ? `HTTP ${response.status}, status=${body?.status ?? '?'}, dataDir=${body?.checks?.dataDir ?? '?'}`
        : `HTTP ${response.status}${body?.status ? `, status=${body.status}` : ''}${body?.checks?.dataDir ? `, dataDir=${body.checks.dataDir}` : ''}`;
    } catch (error) {
      last = errorMessage(error);
    }
    await sleep(intervalMs);
  }
  throw new KitSmokeError(
    `/api/health не ответил 200 со status=ok за ${Math.round(timeoutMs / 1000)} с: ${last}`,
  );
}

/** Жив ли процесс с PID (EPERM — жив, но чужой). */
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/** PID сервера из `<data-dir>/.instance.lock`; null — файла нет/не разобран. */
function readLockPid(dataDir) {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(dataDir, '.instance.lock'), 'utf8'),
    );
    return Number.isInteger(parsed?.pid) && parsed.pid > 0 ? parsed.pid : null;
  } catch {
    return null;
  }
}

/** Послать сигнал процессу, не падая на уже завершившемся. */
function signalPid(pid, signal) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, signal);
  } catch {
    /* процесс уже завершился */
  }
}

/** `taskkill /PID <pid> /T /F`: надёжно гасит дерево процессов Windows. */
function taskkillTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return { ok: false, message: 'нет PID' };
  }
  const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  if (result.error) return { ok: false, message: result.error.message };
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  return { ok: result.status === 0, message: output };
}

/** Хвост текстового лога (последние строки); '' — файла нет/пуст. */
function readLogTail(file, maxLines = 60) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');
  return lines.slice(-maxLines).join('\n');
}

/** Прочитать файл или вернуть null, если его нет. */
function readTextFile(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Дождаться `.initial-admin.txt`: bootstrap пишет его при первом старте. */
async function waitForAdminFile(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const text = readTextFile(file);
    if (text !== null) return text;
    if (Date.now() >= deadline) return null;
    await sleep(150);
  }
}

/** Окружение стенда: убираем DCS_…, PORT и HOSTNAME, чтобы не влиять на лаунчер. */
function buildSmokeEnv() {
  const env = { ...process.env };
  for (const key of [
    'NODE_ENV',
    'PORT',
    'HOSTNAME',
    'DCS_LAN',
    'DCS_EDGE',
    'DCS_DATA_DIR',
    'DCS_CONFIG',
    'DCS_CONFIG_PATH',
    'DCS_INVITE_KEY',
    'DCS_SESSION_SECRET',
    'DCS_COOKIE_SECURE',
    'DCS_COOKIE_INSECURE',
    'DCS_PUBLIC_URL',
    'DCS_TOTP_KEY',
    'DCS_ADMIN_USERNAME',
    'DCS_QUIET_ADMIN_CREDS',
    'DCS_MEMORY_WARN_BYTES',
  ]) {
    delete env[key];
  }
  return env;
}

function assertAppDir(appDir) {
  if (!fs.existsSync(appDir) || !fs.statSync(appDir).isDirectory()) {
    throw new KitSmokeError(`--app-dir не найден: ${appDir}`);
  }
  const required = ['launcher.mjs', 'start.js', 'server.js', 'package.json'];
  const missing = required.filter(
    (name) => !fs.existsSync(path.join(appDir, name)),
  );
  if (missing.length > 0) {
    throw new KitSmokeError(
      `в ${appDir} нет ${missing.join(', ')} — это не распакованный L1-комплект? ` +
        'Укажите --app-dir <распакованная папка комплекта>',
    );
  }
}

/** Проверить Node до запуска: существует, исполняемый, версия >= 22.12. */
function assertNodeRunnable(nodePath) {
  if (!fs.existsSync(nodePath)) {
    throw new KitSmokeError(
      `нет Node для запуска: ${nodePath} — проверьте --node или наличие runtime/ в комплекте`,
    );
  }
  if (process.platform !== 'win32') {
    try {
      fs.accessSync(nodePath, fs.constants.X_OK);
    } catch {
      throw new KitSmokeError(
        `Node не исполняемый: ${nodePath}. Нужны права 0755 (chmod +x runtime/node) — ` +
          'распакуйте комплект архиватором, сохраняющим Unix-режимы',
      );
    }
  }
  const result = spawnSync(nodePath, ['--version'], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  if (result.error) {
    throw new KitSmokeError(
      `не удалось запустить ${nodePath}: ${result.error.message}`,
    );
  }
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  if (result.status !== 0) {
    throw new KitSmokeError(
      `не удалось запустить ${nodePath} --version (код ${result.status}): ${output || 'без вывода'}`,
    );
  }
  const match = /v?(\d+)\.(\d+)\.(\d+)/.exec(output);
  if (!match) {
    throw new KitSmokeError(
      `не удалось разобрать версию Node из "${output}" (${nodePath})`,
    );
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (
    major < MIN_NODE_VERSION[0] ||
    (major === MIN_NODE_VERSION[0] && minor < MIN_NODE_VERSION[1])
  ) {
    throw new KitSmokeError(
      `Node ${match[0]} старше требуемого ${MIN_NODE_VERSION.join('.')}: ` +
        'start.js/launcher.mjs требуют Node.js >= 22.12',
    );
  }
  return match[0];
}

/** Наблюдатель за выходом лаунчера: exit/error → одно разрешённое значение. */
function createExitWatcher(child) {
  let info = null;
  let resolveExit;
  const exitPromise = new Promise((resolve) => {
    resolveExit = resolve;
  });
  const settle = (next) => {
    if (info) return;
    info = next;
    resolveExit(next);
  };
  child.once('exit', (code, signal) => settle({ code, signal }));
  child.once('error', (error) =>
    settle({ code: null, signal: null, error: error.message }),
  );
  return {
    exitPromise,
    get exited() {
      return info !== null;
    },
    get info() {
      return info;
    },
  };
}

function formatExit(info) {
  if (!info) return 'нет данных о выходе';
  if (info.error) return `ошибка запуска: ${info.error}`;
  if (info.signal) return `signal=${info.signal}, code=${info.code ?? 'null'}`;
  return `code=${info.code ?? 'null'}`;
}

/** Ждать выхода лаунчера до таймаута; null — не дождались. */
function waitForExit(watcher, timeoutMs) {
  if (watcher.exited) return Promise.resolve(watcher.info);
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    timer.unref?.();
    watcher.exitPromise.then((info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(info);
    });
  });
}

/** Linux/macOS: SIGTERM лаунчеру → ждём exit; при зависании — SIGKILL. */
async function stopPosix({ child, watcher, dataDir }) {
  if (watcher.exited) return { ...watcher.info, forced: false };
  try {
    child.kill('SIGTERM');
  } catch {
    /* процесс уже завершился */
  }
  const info = await waitForExit(watcher, STOP_TIMEOUT_MS);
  if (info) return { ...info, forced: false };
  const serverPid = readLockPid(dataDir);
  signalPid(serverPid, 'SIGKILL');
  signalPid(child.pid, 'SIGKILL');
  const killed = await waitForExit(watcher, FORCE_KILL_TIMEOUT_MS);
  return {
    ...(killed ?? { code: null, signal: 'SIGKILL' }),
    forced: true,
  };
}

/**
 * Windows: `taskkill /PID <launcher> /T /F` гасит дерево; затем проверяем, что
 * сервер из `.instance.lock` не жив и порт свободен. Код выхода лаунчера не
 * проверяем: принудительное завершение — осознанное отличие Windows.
 */
async function stopWindows({ child, watcher, dataDir, port }) {
  const launcherPid = child.pid ?? null;
  const serverPid = readLockPid(dataDir);
  const forced = [];
  if (launcherPid && !watcher.exited) {
    const kill = taskkillTree(launcherPid);
    if (!kill.ok) {
      forced.push(
        `taskkill launcher ${launcherPid}: ${kill.message || 'ошибка'}`,
      );
    }
  }
  let info = await waitForExit(watcher, 10_000);
  if (serverPid && isPidAlive(serverPid)) {
    const kill = taskkillTree(serverPid);
    if (!kill.ok) {
      forced.push(`taskkill server ${serverPid}: ${kill.message || 'ошибка'}`);
    }
  }
  if (!info && launcherPid && isPidAlive(launcherPid)) {
    taskkillTree(launcherPid);
    info = await waitForExit(watcher, 5_000);
  }
  let portFree = await waitForPortFree(port, WINDOWS_KILL_TIMEOUT_MS);
  if (!portFree && serverPid && isPidAlive(serverPid)) {
    taskkillTree(serverPid);
    portFree = await waitForPortFree(port, 5_000);
  }
  return {
    info: info ?? watcher.info,
    launcherPid,
    launcherAlive: launcherPid ? isPidAlive(launcherPid) : false,
    serverPid,
    serverAlive: serverPid ? isPidAlive(serverPid) : false,
    portFree,
    forced,
  };
}

/** Аварийное добивание при ошибке: не оставлять сервер на порту/в temp. */
async function forceStopForCleanup({ child, watcher, dataDir, platform }) {
  if (!child) return;
  const serverPid = dataDir ? readLockPid(dataDir) : null;
  if (platform === 'win32') {
    if (child.pid && isPidAlive(child.pid)) taskkillTree(child.pid);
    if (serverPid && isPidAlive(serverPid)) taskkillTree(serverPid);
    if (watcher) await waitForExit(watcher, 5_000);
    return;
  }
  if (watcher && !watcher.exited) {
    try {
      child.kill('SIGTERM');
    } catch {
      /* уже завершился */
    }
    const info = await waitForExit(watcher, 5_000);
    if (!info) {
      signalPid(serverPid, 'SIGKILL');
      signalPid(child.pid, 'SIGKILL');
      await waitForExit(watcher, 2_000);
    }
  }
  if (serverPid && isPidAlive(serverPid)) signalPid(serverPid, 'SIGKILL');
}

/** Заголовки Set-Cookie ответа (Node 22+ отдаёт массив через getSetCookie). */
function setCookieHeaders(response) {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie();
  }
  const raw = response.headers.get('set-cookie');
  return raw ? [raw] : [];
}

/** Короткий текст тела ответа для сообщения об ошибке (секреты режутся). */
async function responseSnippet(response, limit = 400) {
  try {
    const text = await response.text();
    return text.length > limit ? `${text.slice(0, limit)}…` : text;
  } catch {
    return '';
  }
}

async function main(argv) {
  let args;
  try {
    args = parseKitSmokeArgs(argv);
  } catch (error) {
    console.error(`[kit-smoke] ${errorMessage(error)}`);
    return 1;
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const startedAt = Date.now();
  const secrets = new Set();
  const registerSecret = (value) => {
    if (typeof value !== 'string' || value.length < 4) return;
    secrets.add(value);
    const encoded = encodeURIComponent(value);
    if (encoded !== value) secrets.add(encoded);
  };
  const ok = (message) => console.log(`[kit-smoke] ok   ${message}`);
  const note = (message) => console.log(`[kit-smoke] ...  ${message}`);
  const fail = (message) => {
    throw new KitSmokeError(message);
  };

  let tempRoot = '';
  let dataDir = '';
  let logFile = '';
  let launcherLog = '';
  let child = null;
  let watcher = null;
  let failure = null;
  let port = args.port;
  let baseUrl = '';
  let serverPid = null;
  let kitVersion = '';

  const request = async (url, options = {}) => {
    try {
      return await fetch(url, {
        redirect: 'manual',
        ...options,
        signal: AbortSignal.timeout(STEP_TIMEOUT_MS),
      });
    } catch (error) {
      throw new KitSmokeError(
        `запрос ${url} не удался: ${errorMessage(error)}`,
      );
    }
  };
  const postJson = async (pathname, body) => {
    return request(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify(body),
    });
  };
  const expectStatus = async (response, expected, label) => {
    if (response.status === expected) return;
    const snippet = redactSecrets(await responseSnippet(response), [
      ...secrets,
    ]);
    fail(
      `${label}: ожидался HTTP ${expected}, получен ${response.status}${snippet ? ` — ${snippet}` : ''}`,
    );
  };
  const assertLanCookies = (headers, label) => {
    const violations = cookieFlagViolations(headers);
    if (violations.length > 0) {
      fail(`Set-Cookie (${label}): ${violations.join('; ')}`);
    }
  };
  const sessionPairFrom = (headers, label) => {
    const pair = findCookiePair(headers, 'dcs_session');
    if (!pair) {
      const names = parseSetCookieHeaders(headers)
        .map((cookie) => cookie.name)
        .join(', ');
      fail(
        `${label}: в Set-Cookie нет dcs_session (есть: ${names || 'ничего'})`,
      );
    }
    return pair;
  };

  try {
    assertAppDir(args.appDir);
    const nodeVersion = assertNodeRunnable(args.nodePath);
    ok(`Node ${nodeVersion} (${args.nodePath})`);

    if (args.port) {
      if (!(await isPortFree(args.port))) {
        fail(
          `порт ${args.port} уже занят; укажите другой --port или не передавайте --port — свободный порт выбирается сам`,
        );
      }
      port = args.port;
    } else {
      port = await findFreePort();
    }
    baseUrl = buildBaseUrl(port);

    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-kit-smoke-'));
    dataDir = path.join(tempRoot, 'data');
    logFile = path.join(dataDir, 'logs', 'server.log');
    launcherLog = path.join(tempRoot, 'launcher.log');
    note(`временный data-dir: ${dataDir}`);

    const logFd = fs.openSync(launcherLog, 'a');
    try {
      child = spawn(
        args.nodePath,
        [
          'launcher.mjs',
          '--headless',
          '--data-dir',
          dataDir,
          '--port',
          String(port),
          '--no-open',
        ],
        {
          cwd: args.appDir,
          env: buildSmokeEnv(),
          stdio: ['ignore', logFd, logFd],
          windowsHide: true,
        },
      );
    } finally {
      fs.closeSync(logFd);
    }
    watcher = createExitWatcher(child);
    note(
      `запущен launcher.mjs --headless (PID ${child.pid ?? '?'}, ${baseUrl})`,
    );

    const health = await waitForHealth({
      baseUrl,
      timeoutMs: HEALTH_TIMEOUT_MS,
      shouldAbort: () =>
        watcher.exited
          ? `лаунчер завершился до готовности (${formatExit(watcher.info)}); смотрите лог: ${launcherLog}`
          : null,
    });
    ok(
      `GET /api/health -> 200 (status=${health.body?.status ?? 'ok'}, version=${health.body?.version ?? '?'})`,
    );

    serverPid = readLockPid(dataDir);
    if (!serverPid) {
      fail(
        `в ${dataDir} нет .instance.lock с PID сервера — сервер не удерживает data-dir?`,
      );
    }
    ok(`.instance.lock: сервер PID ${serverPid}`);

    const versionResponse = await request(`${baseUrl}/api/version`);
    await expectStatus(versionResponse, 200, 'GET /api/version');
    let appInfo;
    try {
      appInfo = await versionResponse.json();
    } catch {
      fail('GET /api/version: ответ не JSON');
    }
    if (!appInfo || typeof appInfo !== 'object') {
      fail('GET /api/version: ответ не JSON-объект');
    }
    kitVersion = typeof appInfo.version === 'string' ? appInfo.version : '';
    if (!kitVersion) fail('GET /api/version: нет поля version');
    const packageJson = readTextFile(path.join(args.appDir, 'package.json'));
    let packageVersion = null;
    try {
      packageVersion = JSON.parse(packageJson ?? '{}')?.version ?? null;
    } catch {
      fail(`не удалось прочитать package.json комплекта: ${args.appDir}`);
    }
    if (packageVersion && packageVersion !== kitVersion) {
      fail(
        `версия /api/version (${kitVersion}) не совпадает с package.json комплекта (${packageVersion})`,
      );
    }
    const commit = appInfo.commit ?? appInfo.commitShort ?? 'unknown';
    ok(`GET /api/version -> версия ${kitVersion}, commit ${commit}`);

    const privacyResponse = await request(`${baseUrl}/privacy`);
    await expectStatus(
      privacyResponse,
      404,
      'GET /privacy (ожидался 404: приватный пресет)',
    );
    ok('GET /privacy -> 404 (приватный пресет)');

    // Регистрация без consent: приватный пресет выключает политику и гейт.
    const username = 'kit-smoke';
    const password = `Smoke-${crypto.randomBytes(18).toString('base64url')}`;
    registerSecret(password);
    const recoveryPhrase = 'smoke anchor cedar drift ember flint';
    const registerResponse = await postJson('/api/auth/register', {
      username,
      password,
      displayName: 'Kit Smoke',
      recoveryPhrase,
    });
    await expectStatus(registerResponse, 200, 'POST /api/auth/register');
    const registerCookies = setCookieHeaders(registerResponse);
    if (registerCookies.length === 0) {
      fail('POST /api/auth/register: в ответе нет Set-Cookie');
    }
    assertLanCookies(registerCookies, 'POST /api/auth/register');
    const registerPair = sessionPairFrom(
      registerCookies,
      'POST /api/auth/register',
    );
    ok(
      'POST /api/auth/register -> 200; Set-Cookie dcs_session без Secure/__Host-',
    );

    const charactersWithRegister = await request(`${baseUrl}/api/characters`, {
      headers: { Cookie: registerPair },
    });
    await expectStatus(
      charactersWithRegister,
      200,
      'GET /api/characters (cookie регистрации)',
    );
    ok('GET /api/characters с cookie регистрации -> 200');

    const anonymousCharacters = await request(`${baseUrl}/api/characters`);
    await expectStatus(
      anonymousCharacters,
      401,
      'GET /api/characters без cookie',
    );
    ok('GET /api/characters без cookie -> 401');

    const loginResponse = await postJson('/api/auth', { username, password });
    await expectStatus(loginResponse, 200, 'POST /api/auth');
    const loginCookies = setCookieHeaders(loginResponse);
    if (loginCookies.length === 0) {
      fail('POST /api/auth: в ответе нет Set-Cookie');
    }
    assertLanCookies(loginCookies, 'POST /api/auth');
    const loginPair = sessionPairFrom(loginCookies, 'POST /api/auth');
    ok(
      'POST /api/auth (вход) -> 200; Set-Cookie dcs_session без Secure/__Host-',
    );

    const charactersWithLogin = await request(`${baseUrl}/api/characters`, {
      headers: { Cookie: loginPair },
    });
    await expectStatus(
      charactersWithLogin,
      200,
      'GET /api/characters (cookie входа)',
    );
    ok('GET /api/characters с cookie входа -> 200');

    // Пароль первого администратора не должен попасть в server.log: это
    // регрессия DCS_QUIET_ADMIN_CREDS/лаунчера. Файл создаётся bootstrap'ом.
    const adminFile = path.join(dataDir, '.initial-admin.txt');
    const adminText = await waitForAdminFile(adminFile, 5_000);
    if (adminText === null) {
      fail(`нет ${adminFile} — сервер не создал первого администратора?`);
    }
    const adminPassword = parseInitialAdminPassword(adminText);
    if (!adminPassword) {
      fail(`в ${adminFile} не найдена строка "Password: ..."`);
    }
    registerSecret(adminPassword);
    await sleep(250);
    const serverLog = readTextFile(logFile);
    if (serverLog === null) {
      fail(`нет ${logFile} — сервер не писал лог?`);
    }
    if (serverLog.includes(adminPassword)) {
      fail(
        `пароль первого администратора найден в server.log (${logFile}) — утечка пароля в лог`,
      );
    }
    if (serverLog.includes(password)) {
      fail(
        'пароль smoke-пользователя найден в server.log — утечка пароля в лог',
      );
    }
    ok(
      `пароль из .initial-admin.txt отсутствует в server.log (${serverLog.length} байт)`,
    );

    // Остановка и проверки после неё.
    const stopContext = { child, watcher, dataDir, port };
    if (process.platform === 'win32') {
      const stop = await stopWindows(stopContext);
      for (const message of stop.forced) note(message);
      if (stop.launcherAlive) {
        fail(
          `лаунчер (PID ${stop.launcherPid}) остался жив после taskkill /T /F`,
        );
      }
      if (stop.serverAlive) {
        fail(
          `дочерний сервер (PID ${stop.serverPid}) остался жив после taskkill /T /F`,
        );
      }
      let portFree = stop.portFree;
      if (!portFree) portFree = await waitForPortFree(port, 5_000);
      if (!portFree) {
        fail(`порт ${port} всё ещё занят после остановки дерева процессов`);
      }
      ok(
        `Windows: taskkill /PID ${stop.launcherPid ?? '?'} /T /F; дочерний сервер не остался, порт ${port} свободен`,
      );
      ok(
        'Windows: код выхода лаунчера не проверяется (жёсткое завершение — осознанное отличие)',
      );
    } else {
      const stop = await stopPosix(stopContext);
      if (stop.forced) {
        fail(
          `лаунчер не завершился по SIGTERM за ${Math.round(STOP_TIMEOUT_MS / 1000)} с; процесс добит принудительно`,
        );
      }
      if (stop.code !== 0) {
        fail(
          `лаунчер завершился после SIGTERM не с кодом 0: ${formatExit(stop)}`,
        );
      }
      // Лок снимается обработчиком exit; даём пару секунд на запись ФС.
      const lockPath = path.join(dataDir, '.instance.lock');
      const lockDeadline = Date.now() + LOCK_TIMEOUT_MS;
      while (fs.existsSync(lockPath) && Date.now() < lockDeadline) {
        await sleep(100);
      }
      if (fs.existsSync(lockPath)) {
        fail(`.instance.lock не снят после остановки: ${lockPath}`);
      }
      if (isPidAlive(serverPid)) {
        fail(`дочерний сервер (PID ${serverPid}) остался жив после остановки`);
      }
      const portFree = await waitForPortFree(port, PORT_FREE_TIMEOUT_MS);
      if (!portFree) {
        fail(
          `порт ${port} всё ещё занят после остановки (остался дочерний сервер?)`,
        );
      }
      ok(`SIGTERM -> exit 0, .instance.lock снят, порт ${port} свободен`);
    }
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error));
  } finally {
    if (failure && child) {
      try {
        await forceStopForCleanup({
          child,
          watcher,
          dataDir,
          platform: process.platform,
        });
      } catch {
        /* аварийная остановка не должна скрывать исходную ошибку */
      }
    }
    if (failure) {
      const adminText = dataDir
        ? readTextFile(path.join(dataDir, '.initial-admin.txt'))
        : null;
      const adminPassword = adminText
        ? parseInitialAdminPassword(adminText)
        : null;
      if (adminPassword) registerSecret(adminPassword);
      const safeSecrets = [...secrets];
      console.error(
        `[kit-smoke] ОШИБКА: ${redactSecrets(failure.message, safeSecrets)}`,
      );
      const serverTail = redactSecrets(readLogTail(logFile), safeSecrets);
      if (serverTail) {
        console.error('[kit-smoke] --- server.log (хвост) ---');
        console.error(serverTail);
        console.error('[kit-smoke] --- конец server.log ---');
      }
      const launcherTail = redactSecrets(
        readLogTail(launcherLog, 40),
        safeSecrets,
      );
      if (launcherTail) {
        console.error('[kit-smoke] --- launcher.log (хвост) ---');
        console.error(launcherTail);
        console.error('[kit-smoke] --- конец launcher.log ---');
      }
    }
    if (tempRoot) {
      if (args.keep) {
        note(`--keep: временный каталог сохранён: ${tempRoot}`);
      } else {
        try {
          fs.rmSync(tempRoot, {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 200,
          });
        } catch (error) {
          console.error(
            `[kit-smoke] не удалось удалить ${tempRoot}: ${errorMessage(error)}`,
          );
        }
      }
    }
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (failure) {
    console.error(`[kit-smoke] FAIL (${elapsed} с): ${args.appDir}`);
    return 1;
  }
  console.log(
    `[kit-smoke] OK (${elapsed} с): ${args.appDir}${kitVersion ? ` (версия ${kitVersion})` : ''}`,
  );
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
      console.error(
        `[kit-smoke] ОШИБКА: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      );
      process.exitCode = 1;
    },
  );
}
