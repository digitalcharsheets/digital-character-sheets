#!/usr/bin/env node
/**
 * LAN e2e (SELFHOST, этап 2): вход по LAN-IP, приватный пресет и столы.
 *
 * Не входит в `npm run verify` и CI: нужен свежий production-build, реальный
 * не-loopback LAN-интерфейс (RFC1918) и Chromium Playwright. Проверяет то,
 * что юнит-тесты увидеть не могут: браузер по http://<lan-ip>:<port>
 * принимает cookie без Secure/__Host-, сессия переживает перезагрузку,
 * регистрация и вход проходят без consent и без consents.jsonl, а стол,
 * приглашение и display-ссылка открываются с другого контекста.
 *
 * Запуск:
 *   npm run test:lan
 *   npm run test:lan -- --keep
 *   npm run test:lan -- --help
 *
 * Сервер поднимается через `node scripts/start.mjs -H 0.0.0.0 -p <port>` с
 * временным DCS_DATA_DIR и приватным пресетом dcs.config.private.example.json.
 * Пароли, recovery-фразы, код приглашения и display-токен не печатаются.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const START_SCRIPT = 'scripts/start.mjs';
const PRIVATE_CONFIG = path.join(APP_DIR, 'dcs.config.private.example.json');
const BUILD_ID_FILE = path.join(APP_DIR, '.next', 'BUILD_ID');

const HEALTH_TIMEOUT_MS = 75_000;
const SHUTDOWN_TIMEOUT_MS = 20_000;
const STEP_TIMEOUT_MS = 30_000;
const LOG_TAIL_LINES = 200;

// Локальные браузеры/библиотеки — как в scripts/stand-smoke.mjs и visual.sh.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  const localBrowsers = path.join(APP_DIR, '.playwright-browsers');
  if (fs.existsSync(localBrowsers)) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;
  }
}
const chromiumLibs = [
  path.join(APP_DIR, '.chromium-deps/root/usr/lib/x86_64-linux-gnu'),
  path.join(APP_DIR, '.chromium-deps/root/lib/x86_64-linux-gnu'),
].filter((dir) => fs.existsSync(dir));
if (chromiumLibs.length > 0) {
  process.env.LD_LIBRARY_PATH = [...chromiumLibs, process.env.LD_LIBRARY_PATH]
    .filter(Boolean)
    .join(':');
}

const HELP = `LAN e2e: вход по LAN-IP, приватный пресет, столы, /join и /display.

Запуск:
  npm run test:lan            полный сценарий (нужен свежий npm run build)
  npm run test:lan -- --keep  не удалять временный data-dir и лог сервера
  npm run test:lan -- --help  эта справка

Что делает:
  • поднимает production-сервер: node scripts/start.mjs -H 0.0.0.0 -p <port>
    с NODE_ENV=production, DCS_LAN=1, DCS_EDGE=local, временным DCS_DATA_DIR,
    DCS_CONFIG_PATH=dcs.config.private.example.json и тестовым DCS_INVITE_KEY;
  • берёт LAN-IP из os.networkInterfaces() (RFC1918, не internal) и открывает
    http://<lan-ip>:<port> в Chromium Playwright (не localhost);
  • проверяет private-instance-notice, отсутствие ссылок Privacy/Terms в
    футере и на /about, регистрацию через UI без consent, вход без consent,
    reload (сессия жива), cookie dcs_session и dcs_language без Secure и
    __Host-, /api/characters 200, /privacy 404, отсутствие consents.jsonl;
  • создаёт стол и приглашение через API, вступает вторым аккаунтом по
    /join/<code> и открывает /display/<token> без авторизации;
  • останавливает сервер по SIGTERM (по таймауту — SIGKILL), удаляет
    временный data-dir; при ошибке показывает хвост лога сервера (секреты
    вырезаны).

Требования:
  • свежая production-сборка: в корне есть .next/BUILD_ID (npm run build);
  • не-internal IPv4 из RFC1918 (10/8, 172.16/12, 192.168/16). Если адреса
    нет, скрипт падает с понятной ошибкой и кодом 1, а не «зелёным» skip;
    выбор можно переопределить: DCS_LAN_TEST_IP=<ipv4>;
  • Chromium Playwright: .playwright-browsers или PLAYWRIGHT_BROWSERS_PATH;
  • приватный пресет dcs.config.private.example.json в корне.

Коды выхода: 0 — все проверки прошли; 1 — ошибка, нет LAN-IP, сервер не
поднялся или не остановился по SIGTERM.
`;

// ── аргументы ───────────────────────────────────────────────────────────────
let keep = false;
for (const arg of process.argv.slice(2)) {
  if (arg === '--keep') {
    keep = true;
  } else if (arg === '--help' || arg === '-h') {
    console.log(HELP);
    process.exit(0);
  } else {
    console.error(`[lan-login] неизвестный аргумент: ${arg}`);
    console.error('[lan-login] запустите с --help');
    process.exit(1);
  }
}

// ── состояние прогона ───────────────────────────────────────────────────────
class LanE2eError extends Error {}

const secrets = new Set();
const pageErrors = [];
let lanAddress = '';
let lanSource = '';
let port = 0;
let baseUrl = '';
let tmpRoot = '';
let dataDir = '';
let logFile = '';
let serverChild = null;
let serverExit = null;
let browser = null;
let failure = null;

// ── вывод и редакция секретов ───────────────────────────────────────────────
const ok = (message) => console.log(`[lan-login] ✓ ${message}`);
const fail = (message) => {
  throw new LanE2eError(message);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const normalizeText = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Запомнить секрет (и его варианты), чтобы не напечатать его в логе. */
function registerSecret(value) {
  if (typeof value !== 'string' || value.length < 4) return;
  secrets.add(value);
  secrets.add(value.toUpperCase());
  if (/^[a-z0-9]{8}$/i.test(value)) {
    const upper = value.toUpperCase();
    secrets.add(`${upper.slice(0, 4)}-${upper.slice(4)}`);
  }
}

function redact(text) {
  let safe = String(text ?? '');
  for (const secret of secrets) {
    if (!secret || secret.length < 4) continue;
    safe = safe.split(secret).join('[redacted]');
    const encoded = encodeURIComponent(secret);
    if (encoded !== secret) safe = safe.split(encoded).join('[redacted]');
  }
  safe = safe.replace(/dcs_session=[^;\s"']+/g, 'dcs_session=[redacted]');
  safe = safe.replace(
    /("(?:token|code|password|recoveryPhrase|secret)"\s*:\s*")[^"]*(")/g,
    '$1[redacted]$2',
  );
  return safe;
}

function readServerLogTail() {
  if (!logFile) return { text: '', truncated: false, total: 0 };
  let raw = '';
  try {
    raw = fs.readFileSync(logFile, 'utf8');
  } catch {
    return { text: '', truncated: false, total: 0 };
  }
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.trim() !== '');
  const tail = lines.slice(-LOG_TAIL_LINES);
  return {
    text: redact(tail.join('\n')),
    truncated: lines.length > LOG_TAIL_LINES,
    total: lines.length,
  };
}

/**
 * Сервер при первом старте печатает сгенерированный пароль служебного
 * администратора в лог. Это временный data-dir, но пароль всё равно не должен
 * попасть в вывод теста: читаем его из `.initial-admin.txt` и вырезаем.
 */
function collectBootstrapSecrets() {
  if (!dataDir) return;
  try {
    const text = fs.readFileSync(
      path.join(dataDir, '.initial-admin.txt'),
      'utf8',
    );
    const match = /^Password:\s+(\S+)\s*$/m.exec(text);
    if (match?.[1]) registerSecret(match[1]);
  } catch {
    // Файла ещё нет (сервер не дошёл до bootstrap) — скрывать нечего.
  }
}

function showServerLog() {
  collectBootstrapSecrets();
  const { text, truncated, total } = readServerLogTail();
  console.error('[lan-login] --- лог сервера ---');
  if (!text) {
    console.error('[lan-login] (лог пуст)');
  } else {
    if (truncated) {
      console.error(
        `[lan-login] последние ${LOG_TAIL_LINES} из ${total} строк:`,
      );
    }
    console.error(text);
  }
  console.error('[lan-login] --- конец лога ---');
}

// ── LAN-IP, порт, окружение ─────────────────────────────────────────────────
const RFC1918_RE = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

/** Не-internal IPv4: 10/8, 172.16/12, 192.168/16. */
function isPrivateIpv4(address) {
  return net.isIP(address) === 4 && RFC1918_RE.test(address);
}

function isUsableOverride(address) {
  return (
    net.isIP(address) === 4 &&
    !address.startsWith('127.') &&
    !address.startsWith('169.254.') &&
    !address.startsWith('224.') &&
    address !== '0.0.0.0' &&
    address !== '255.255.255.255'
  );
}

function interfaceRank(name) {
  if (/^(?:eth|en|wl|wlan)/i.test(name)) return 0;
  if (/^(?:docker|br-|veth|virbr|vmnet|tun|tap|tailscale|zt|wg)/i.test(name)) {
    return 2;
  }
  return 1;
}

function rangeRank(address) {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  return 2;
}

function compareCandidates(a, b) {
  return (
    interfaceRank(a.name) - interfaceRank(b.name) ||
    rangeRank(a.address) - rangeRank(b.address) ||
    a.name.localeCompare(b.name) ||
    a.address.localeCompare(b.address)
  );
}

/**
 * LAN-IP для браузера. Берём RFC1918 с не-internal интерфейса (физические
 * интерфейсы и 192.168.* — первыми). DCS_LAN_TEST_IP переопределяет выбор,
 * если автоопределение в машине с Docker/VPN выбрало не тот адрес.
 */
function resolveLanAddress() {
  const override = (process.env.DCS_LAN_TEST_IP ?? '').trim();
  if (override) {
    if (!isUsableOverride(override)) {
      fail(
        `DCS_LAN_TEST_IP="${override}" не подходит: нужен IPv4 LAN-адрес (не 127.*, не 0.0.0.0, не 169.254.*)`,
      );
    }
    return { address: override, source: 'DCS_LAN_TEST_IP' };
  }

  const candidates = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal) continue;
      const family =
        typeof entry.family === 'string'
          ? entry.family
          : entry.family === 4
            ? 'IPv4'
            : '';
      if (family !== 'IPv4' || !isPrivateIpv4(entry.address)) continue;
      candidates.push({ name, address: entry.address });
    }
  }
  if (candidates.length === 0) {
    fail(
      'не найден LAN-IP: нет не-internal IPv4 из RFC1918 (10/8, 172.16/12, 192.168/16). ' +
        'Подключите машину к локальной сети или задайте DCS_LAN_TEST_IP=<ip>; ' +
        'проверять LAN-вход по localhost тест не будет.',
    );
  }
  candidates.sort(compareCandidates);
  const best = candidates[0];
  return { address: best.address, source: `интерфейс ${best.name}` };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '0.0.0.0', () => {
      const address = server.address();
      const picked = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(picked));
    });
  });
}

/** Самая свежая mtime в src/ и next.config.ts: подсказка про устаревший .next. */
function newestSourceMtime() {
  let newest = 0;
  const stack = [
    path.join(APP_DIR, 'src'),
    path.join(APP_DIR, 'next.config.ts'),
  ];
  while (stack.length > 0) {
    const current = stack.pop();
    let stat;
    try {
      stat = fs.statSync(current);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      let entries = [];
      try {
        entries = fs.readdirSync(current);
      } catch {
        continue;
      }
      for (const entry of entries) stack.push(path.join(current, entry));
    } else if (stat.mtimeMs > newest) {
      newest = stat.mtimeMs;
    }
  }
  return newest;
}

function assertPrerequisites() {
  if (!fs.existsSync(path.join(APP_DIR, START_SCRIPT))) {
    fail(`нет ${START_SCRIPT} в ${APP_DIR}`);
  }
  if (!fs.existsSync(BUILD_ID_FILE)) {
    fail(
      'нет production-сборки: .next/BUILD_ID отсутствует. Выполните npm run build в корне проекта.',
    );
  }
  if (!fs.existsSync(PRIVATE_CONFIG)) {
    fail(
      'нет приватного пресета dcs.config.private.example.json в корне: без него проверка приватного режима бессмысленна.',
    );
  }
  const buildTime = fs.statSync(BUILD_ID_FILE).mtimeMs;
  if (newestSourceMtime() > buildTime) {
    console.warn(
      '[lan-login] внимание: .next выглядит старше исходников — возможно, сборка устарела. При ошибках выполните npm run build.',
    );
  }
}

/** Окружение изолировано от текущей оболочки: только то, что нужно LAN-стенду. */
function buildServerEnv() {
  const env = { ...process.env };
  for (const key of [
    'NODE_ENV',
    'PORT',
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
  ]) {
    delete env[key];
  }
  return {
    ...env,
    NODE_ENV: 'production',
    PORT: String(port),
    DCS_LAN: '1',
    DCS_EDGE: 'local',
    DCS_DATA_DIR: dataDir,
    DCS_CONFIG_PATH: PRIVATE_CONFIG,
    // 32 байта base64, детерминированно: приглашения и display-токены
    // выводятся из него, а не из случайного session-secret.
    DCS_INVITE_KEY: crypto
      .createHash('sha256')
      .update('dcs-lan-login-e2e-invite-key')
      .digest('base64'),
  };
}

// ── сервер: старт, health, SIGTERM/SIGKILL ──────────────────────────────────
function startServer() {
  fs.writeFileSync(logFile, '');
  const logFd = fs.openSync(logFile, 'a');
  let child;
  try {
    child = spawn(
      process.execPath,
      [START_SCRIPT, '-H', '0.0.0.0', '-p', String(port)],
      {
        cwd: APP_DIR,
        env: buildServerEnv(),
        stdio: ['ignore', logFd, logFd],
        // Своя группа процессов: по таймауту можно добить и next-server.
        detached: process.platform !== 'win32',
      },
    );
  } finally {
    fs.closeSync(logFd);
  }
  child.on('error', (error) => {
    serverExit = { code: 1, signal: null };
    try {
      fs.appendFileSync(logFile, `[lan-login] spawn error: ${error.message}\n`);
    } catch {
      // Лог мог не открыться — ошибка всё равно попадёт в сообщение.
    }
  });
  child.on('exit', (code, signal) => {
    serverExit = { code, signal };
  });
  return child;
}

async function waitForHealth(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = 'запросов ещё не было';
  while (Date.now() < deadline) {
    if (serverExit) {
      fail(
        `сервер завершился до готовности (code=${serverExit.code ?? 'null'}, signal=${serverExit.signal ?? 'нет'})`,
      );
    }
    try {
      const response = await fetch(`${url}/api/health`, {
        signal: AbortSignal.timeout(4_000),
      });
      if (response.ok) {
        const body = await response.json().catch(() => null);
        if (body?.status === 'ok' && body?.checks?.dataDir === 'ok')
          return body;
        last = `HTTP ${response.status}, status=${body?.status ?? '?'}, dataDir=${body?.checks?.dataDir ?? '?'}`;
      } else {
        last = `HTTP ${response.status}`;
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await sleep(500);
  }
  if (serverExit) {
    fail(
      `сервер завершился до готовности (code=${serverExit.code ?? 'null'}, signal=${serverExit.signal ?? 'нет'})`,
    );
  }
  const hint =
    lanSource === 'DCS_LAN_TEST_IP'
      ? `; проверьте, что DCS_LAN_TEST_IP=${lanAddress} принадлежит этой машине`
      : '';
  fail(
    `/api/health не ответил 200 за ${Math.round(timeoutMs / 1000)} с по ${url}: ${last}${hint}`,
  );
}

function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

function killProcessTree(child, signal) {
  if (!child?.pid) return;
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Группы нет (или процесс уже завершился) — добиваем сам процесс.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Процесс уже завершился.
  }
}

/**
 * SIGTERM → ждём выход. Если start.mjs/next не уложились в таймаут, шлём
 * SIGKILL всей группе процессов, чтобы не оставить next-server на порту.
 */
async function stopServer(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return {
      code: child?.exitCode ?? null,
      signal: child?.signalCode ?? null,
      forced: false,
    };
  }
  if (!child.pid) {
    return { code: null, signal: null, forced: false };
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // Процесс уже завершился.
  }
  const graceful = await waitForExit(child, SHUTDOWN_TIMEOUT_MS);
  if (graceful) return { ...graceful, forced: false };
  killProcessTree(child, 'SIGKILL');
  const killed = await waitForExit(child, 5_000);
  return { ...(killed ?? { code: null, signal: 'SIGKILL' }), forced: true };
}

// ── Playwright: имена, cookie, навигация ────────────────────────────────────
function watchPage(page, label) {
  page.on('pageerror', (error) => {
    pageErrors.push(`${label}: ${error.message}`);
  });
}

function setCookieHeaders(response) {
  if (!response) return [];
  try {
    if (typeof response.headersArray === 'function') {
      return response
        .headersArray()
        .filter((header) => header.name.toLowerCase() === 'set-cookie')
        .map((header) => header.value);
    }
    const raw = response.headers()['set-cookie'];
    return raw ? [raw] : [];
  } catch {
    return [];
  }
}

function assertLanSessionHeader(header, label) {
  if (!header.startsWith('dcs_session=')) {
    fail(`${label}: в Set-Cookie нет dcs_session`);
  }
  if (/__Host-|__Secure-/i.test(header)) {
    fail(`${label}: dcs_session получил префикс __Host-/__Secure-`);
  }
  if (/;\s*Secure\b/i.test(header)) {
    fail(`${label}: dcs_session получил Secure на HTTP LAN`);
  }
  if (!/;\s*HttpOnly\b/i.test(header)) {
    fail(`${label}: dcs_session без HttpOnly`);
  }
  if (!/;\s*SameSite=Lax\b/i.test(header)) {
    fail(`${label}: dcs_session без SameSite=Lax`);
  }
  registerSecret(header.slice('dcs_session='.length).split(';')[0]);
}

function assertLanguageHeader(header, label) {
  if (!header.startsWith('dcs_language=')) {
    fail(`${label}: в Set-Cookie нет dcs_language`);
  }
  if (/__Host-|__Secure-/i.test(header)) {
    fail(`${label}: dcs_language получил префикс __Host-/__Secure-`);
  }
  if (/;\s*Secure\b/i.test(header)) {
    fail(`${label}: dcs_language получил Secure на HTTP LAN`);
  }
}

/**
 * Cookie jar LAN-сессии: `dcs_session` есть и без Secure/__Host-, ни одна
 * cookie не помечена Secure, а `dcs_language` (если требуется) тоже без Secure.
 */
async function readLanCookies(
  context,
  label,
  { requireLanguage = false } = {},
) {
  const cookies = await context.cookies(baseUrl);
  const names = cookies.map((cookie) => cookie.name);
  const prefixed = names.filter(
    (name) => name.startsWith('__Host-') || name.startsWith('__Secure-'),
  );
  if (prefixed.length > 0) {
    fail(
      `${label}: найдены cookie с префиксом __Host-/__Secure-: ${prefixed.join(', ')}`,
    );
  }
  const secure = cookies.filter((cookie) => cookie.secure !== false);
  if (secure.length > 0) {
    fail(
      `${label}: cookie с Secure на HTTP LAN: ${secure.map((cookie) => cookie.name).join(', ')}`,
    );
  }
  const session = cookies.find((cookie) => cookie.name === 'dcs_session');
  if (!session) {
    fail(
      `${label}: нет cookie dcs_session (есть: ${names.join(', ') || 'нет'})`,
    );
  }
  if (!session.value) fail(`${label}: cookie dcs_session пустая`);
  registerSecret(session.value);
  if (session.httpOnly !== true) {
    fail(`${label}: dcs_session без HttpOnly`);
  }
  if (session.sameSite !== 'Lax') {
    fail(
      `${label}: dcs_session SameSite=${session.sameSite ?? 'нет'} вместо Lax`,
    );
  }
  const language = cookies.find((cookie) => cookie.name === 'dcs_language');
  if (requireLanguage) {
    if (!language) fail(`${label}: нет cookie dcs_language`);
    registerSecret(language.value);
    if (language.httpOnly === true) {
      fail(`${label}: dcs_language не должна быть HttpOnly`);
    }
  }
  return { cookies, session, language };
}

async function waitForCookie(context, name, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const cookies = await context.cookies(baseUrl);
    const match = cookies.find(
      (cookie) => cookie.name === name && predicate(cookie),
    );
    if (match) return match;
    await sleep(100);
  }
  fail(`cookie ${name} не появилась за ${timeoutMs} мс`);
}

async function assertNoPrivacyLinks(page, label) {
  const footer = page.getByTestId('site-footer');
  await waitVisible(footer, `${label}: site-footer`);
  const count = await footer
    .locator('a[href="/privacy"], a[href="/terms"]')
    .count();
  if (count > 0) {
    fail(
      `${label}: в футере есть ссылки на отключённые /privacy или /terms (${count})`,
    );
  }
}

function assertLanOrigin(page, label) {
  const current = new URL(page.url());
  if (current.origin !== baseUrl) {
    fail(
      `${label}: страница открыта не по LAN-URL (${current.origin}), ожидался ${baseUrl}`,
    );
  }
}

async function goto(page, url, label, expectedStatus = 200) {
  let response;
  try {
    response = await page.goto(url, {
      waitUntil: 'domcontentloaded',
      timeout: STEP_TIMEOUT_MS,
    });
  } catch (error) {
    fail(
      `${label}: не удалось открыть страницу (${error instanceof Error ? error.message : String(error)})`,
    );
  }
  if (!response) fail(`${label}: нет HTTP-ответа навигации`);
  if (response.status() !== expectedStatus) {
    fail(`${label}: HTTP ${response.status()} вместо ${expectedStatus}`);
  }
  return response;
}

async function waitVisible(locator, label, timeout = STEP_TIMEOUT_MS) {
  try {
    await locator.waitFor({ state: 'visible', timeout });
  } catch (error) {
    const cause =
      error instanceof Error ? error.message.split('\n')[0] : String(error);
    fail(
      `${label}: элемент не появился за ${Math.round(timeout / 1000)} с (${cause})`,
    );
  }
}

/**
 * Дождаться гидратации элемента: до неё SSR-кнопка видна, но клик по ней
 * теряется (React ещё не повесил обработчики), и «Открыть регистрацию» молча
 * ничего не делает. `__reactFiber$`/`__reactProps$` появляются на DOM-узле
 * только после гидратации — тем же признаком пользуется scripts/dev-smoke.mjs.
 */
async function waitForHydration(
  page,
  selector,
  label,
  timeout = STEP_TIMEOUT_MS,
) {
  try {
    await page.waitForFunction(
      (target) => {
        const element = document.querySelector(target);
        if (!element) return false;
        return Object.keys(element).some(
          (key) =>
            key.startsWith('__reactFiber$') || key.startsWith('__reactProps$'),
        );
      },
      selector,
      { timeout },
    );
  } catch {
    fail(
      `${label}: React не гидрировал ${selector} за ${Math.round(timeout / 1000)} с`,
    );
  }
}

async function responseDetails(response) {
  try {
    const text = await response.text();
    if (!text) return '';
    try {
      const body = JSON.parse(text);
      const parts = [];
      if (typeof body.error === 'string') parts.push(body.error);
      if (typeof body.reason === 'string') parts.push(`reason=${body.reason}`);
      return parts.length > 0 ? `: ${parts.join('; ')}` : '';
    } catch {
      return `: ${text.slice(0, 160)}`;
    }
  } catch {
    return '';
  }
}

// ── сценарий ────────────────────────────────────────────────────────────────
async function run() {
  try {
    let chromium;
    try {
      ({ chromium } = await import('@playwright/test'));
    } catch (error) {
      fail(
        `не найден @playwright/test: выполните npm ci (${error instanceof Error ? error.message : String(error)})`,
      );
    }

    const resolved = resolveLanAddress();
    lanAddress = resolved.address;
    lanSource = resolved.source;
    assertPrerequisites();
    port = await freePort();
    if (!port) fail('не удалось выбрать свободный порт');
    baseUrl = `http://${lanAddress}:${port}`;

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-lan-e2e-'));
    dataDir = path.join(tmpRoot, 'data');
    logFile = path.join(tmpRoot, 'server.log');
    fs.mkdirSync(dataDir, { recursive: true });

    const runId = crypto.randomBytes(4).toString('hex');
    const gm = {
      username: `lan-e2e-gm-${runId}`,
      displayName: `LAN E2E GM ${runId}`,
      password: `LanE2e-GM-${crypto.randomBytes(12).toString('base64url')}`,
      recoveryPhrase: 'amber cobalt lantern silver ember frost',
    };
    const player = {
      username: `lan-e2e-player-${runId}`,
      displayName: `LAN E2E Player ${runId}`,
      password: `LanE2e-PL-${crypto.randomBytes(12).toString('base64url')}`,
      recoveryPhrase: 'copper willow harbor ember frost meadow',
    };
    for (const account of [gm, player]) {
      registerSecret(account.password);
      registerSecret(account.recoveryPhrase);
    }
    const tableName = `LAN e2e table ${runId}`;

    console.log(
      `[lan-login] LAN-IP: ${lanAddress} (${lanSource}), порт ${port}`,
    );
    console.log(
      `[lan-login] сервер: ${baseUrl} (NODE_ENV=production, DCS_LAN=1, DCS_EDGE=local, приватный пресет)`,
    );
    console.log(`[lan-login] data-dir: ${dataDir}`);

    serverChild = startServer();
    await waitForHealth(baseUrl, HEALTH_TIMEOUT_MS);
    ok('production-сервер поднят и отвечает /api/health 200 по LAN-IP');

    try {
      browser = await chromium.launch({ headless: true });
    } catch (error) {
      fail(
        `не удалось запустить Chromium Playwright: ${error instanceof Error ? error.message : String(error)}. Проверьте .playwright-browsers / PLAYWRIGHT_BROWSERS_PATH и зависимости браузера.`,
      );
    }

    // ── 1. Гостевая главная: уведомление и отсутствие Privacy в футере ──────
    const gmContext = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'en-US',
    });
    const gmPage = await gmContext.newPage();
    watchPage(gmPage, 'gm');

    await goto(gmPage, `${baseUrl}/`, 'гостевая главная');
    assertLanOrigin(gmPage, 'гостевая главная');
    const guestNotice = gmPage.getByTestId('private-instance-notice');
    await waitVisible(guestNotice, 'private-instance-notice на / (гость)');
    const guestNoticeText = normalizeText(await guestNotice.innerText());
    if (
      !/private instance/i.test(guestNoticeText) ||
      !/trusted local network/i.test(guestNoticeText)
    ) {
      fail('private-instance-notice на / (гость) не содержит ожидаемый текст');
    }
    await assertNoPrivacyLinks(gmPage, 'футер на / (гость)');
    ok(
      'гостевая / по LAN-IP: private-instance-notice виден, ссылок Privacy/Terms в футере нет',
    );

    // ── 2. Регистрация через UI без consent ────────────────────────────────
    await goto(gmPage, `${baseUrl}/login`, 'страница входа');
    const openRegister = gmPage.getByTestId('open-register');
    await waitVisible(openRegister, 'кнопка регистрации на /login');
    await waitForHydration(
      gmPage,
      '[data-testid="open-register"]',
      'страница входа',
    );
    if ((await gmPage.locator('a[href="/privacy"]').count()) !== 0) {
      fail('/login в приватном режиме всё ещё ссылается на /privacy');
    }
    await openRegister.click();
    const registerForm = gmPage.getByTestId('register-form');
    await waitVisible(registerForm, 'форма регистрации');
    if ((await gmPage.getByTestId('register-consent').count()) !== 0) {
      fail('в форме регистрации есть consent-чекбокс, хотя политика выключена');
    }
    if ((await registerForm.locator('a[href="/privacy"]').count()) !== 0) {
      fail('форма регистрации ссылается на /privacy при выключенной политике');
    }
    await gmPage.locator('#register-username').fill(gm.username);
    await gmPage.locator('#register-display-name').fill(gm.displayName);
    await gmPage.locator('#register-password').fill(gm.password);
    await gmPage.locator('#register-recovery-phrase').fill(gm.recoveryPhrase);
    const registerResponsePromise = gmPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/register' &&
        response.request().method() === 'POST',
      { timeout: STEP_TIMEOUT_MS },
    );
    await registerForm.locator('button[type="submit"]').click();
    const registerResponse = await registerResponsePromise.catch(() => null);
    if (!registerResponse) {
      fail('регистрация через UI: не дождались ответа POST /api/auth/register');
    }
    if (registerResponse.status() !== 200) {
      fail(
        `регистрация через UI: HTTP ${registerResponse.status()}${await responseDetails(registerResponse)}`,
      );
    }
    const registerBody = await registerResponse.json().catch(() => null);
    if (!registerBody?.success) fail('регистрация через UI: ответ без success');
    // Playwright обычно не отдаёт Set-Cookie у fetch-ответов, поэтому
    // основной источник — cookie jar ниже; заголовок проверяем, если он всё же
    // доступен (тогда ошибка флагов видна до проверки jar).
    const registerSetCookies = setCookieHeaders(registerResponse);
    if (
      registerSetCookies.some((header) => /__Host-|__Secure-/i.test(header))
    ) {
      fail('регистрация: в Set-Cookie есть __Host-/__Secure-');
    }
    const registerSessionHeader = registerSetCookies.find((header) =>
      header.startsWith('dcs_session='),
    );
    if (registerSessionHeader) {
      assertLanSessionHeader(registerSessionHeader, 'регистрация');
      ok(
        'Set-Cookie регистрации: dcs_session без Secure и __Host-, HttpOnly, SameSite=Lax',
      );
    }
    await gmPage.waitForURL(
      (url) => url.origin === baseUrl && url.pathname === '/',
      { timeout: STEP_TIMEOUT_MS },
    );
    await waitVisible(
      gmPage.getByTestId('app-header'),
      'шапка после регистрации',
    );
    await waitVisible(
      gmPage.getByTestId('private-instance-notice'),
      'private-instance-notice на / (после входа)',
    );
    await readLanCookies(gmContext, 'после регистрации');
    ok(
      'регистрация через UI без consent: аккаунт создан, cookie jar — dcs_session без Secure/__Host-',
    );

    const charactersResponse = await gmContext.request.get(
      `${baseUrl}/api/characters`,
    );
    if (charactersResponse.status() !== 200) {
      fail(
        `GET /api/characters: HTTP ${charactersResponse.status()}${await responseDetails(charactersResponse)}`,
      );
    }
    const charactersList = await charactersResponse.json().catch(() => null);
    if (!Array.isArray(charactersList)) {
      fail('GET /api/characters: ответ не массив');
    }
    ok('GET /api/characters через context.request → 200');

    // ── 3. Reload: сессия живёт ────────────────────────────────────────────
    await gmPage.reload({
      waitUntil: 'domcontentloaded',
      timeout: STEP_TIMEOUT_MS,
    });
    await waitVisible(gmPage.getByTestId('app-header'), 'шапка после reload');
    await waitVisible(
      gmPage.getByTestId('private-instance-notice'),
      'private-instance-notice после reload',
    );
    await readLanCookies(gmContext, 'после reload');
    ok('reload /: сессия сохраняется (app-header и cookie на месте)');

    // ── 4. Выход и вход через UI без consent ───────────────────────────────
    const logoutResponsePromise = gmPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/logout' &&
        response.request().method() === 'POST',
      { timeout: 15_000 },
    );
    await waitForHydration(
      gmPage,
      'button[aria-label^="Open user menu"]',
      'меню пользователя',
    );
    await gmPage.getByRole('button', { name: /open user menu/i }).click();
    await gmPage
      .getByRole('menuitem', { name: 'Log out', exact: true })
      .click();
    const logoutResponse = await logoutResponsePromise.catch(() => null);
    if (!logoutResponse) fail('выход: не дождались POST /api/auth/logout');
    if (logoutResponse.status() !== 200) {
      fail(`выход: HTTP ${logoutResponse.status()}`);
    }
    await waitVisible(
      gmPage.getByTestId('guest-header'),
      'гостевая шапка после выхода',
    );
    const afterLogout = await gmContext.request.get(
      `${baseUrl}/api/characters`,
    );
    if (afterLogout.status() !== 401) {
      fail(
        `после выхода GET /api/characters: HTTP ${afterLogout.status()} вместо 401`,
      );
    }
    ok('выход через меню: сессия погашена (GET /api/characters → 401)');

    await goto(gmPage, `${baseUrl}/login`, 'страница входа (после выхода)');
    await waitVisible(
      gmPage.getByTestId('open-register'),
      'форма входа после выхода',
    );
    if ((await gmPage.getByTestId('login-consent').count()) !== 0) {
      fail('на /login показан consent-чекбокс, хотя политика выключена');
    }
    await waitForHydration(
      gmPage,
      '#auth-username',
      'страница входа (после выхода)',
    );
    await gmPage.locator('#auth-username').fill(gm.username);
    await gmPage.locator('#auth-password').fill(gm.password);
    const loginResponsePromise = gmPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth' &&
        response.request().method() === 'POST',
      { timeout: STEP_TIMEOUT_MS },
    );
    await gmPage.locator('button[type="submit"]').click();
    const loginResponse = await loginResponsePromise.catch(() => null);
    if (!loginResponse) {
      fail('вход через UI: не дождались ответа POST /api/auth');
    }
    if (loginResponse.status() !== 200) {
      fail(
        `вход через UI без consent: HTTP ${loginResponse.status()}${await responseDetails(loginResponse)}`,
      );
    }
    const loginBody = await loginResponse.json().catch(() => null);
    if (!loginBody?.success) fail('вход через UI: ответ без success');
    const loginSetCookies = setCookieHeaders(loginResponse);
    if (loginSetCookies.some((header) => /__Host-|__Secure-/i.test(header))) {
      fail('вход: в Set-Cookie есть __Host-/__Secure-');
    }
    const loginSessionHeader = loginSetCookies.find((header) =>
      header.startsWith('dcs_session='),
    );
    if (loginSessionHeader) {
      assertLanSessionHeader(loginSessionHeader, 'вход');
      ok('Set-Cookie входа: dcs_session без Secure и __Host-');
    }
    await gmPage.waitForURL(
      (url) => url.origin === baseUrl && url.pathname === '/',
      { timeout: STEP_TIMEOUT_MS },
    );
    await waitVisible(gmPage.getByTestId('app-header'), 'шапка после входа');
    await readLanCookies(gmContext, 'после входа');
    await gmPage.reload({
      waitUntil: 'domcontentloaded',
      timeout: STEP_TIMEOUT_MS,
    });
    await waitVisible(
      gmPage.getByTestId('app-header'),
      'шапка после reload после входа',
    );
    ok('вход без consent и reload: сессия сохраняется');

    // ── 5. /about и /privacy в приватном пресете ───────────────────────────
    await goto(gmPage, `${baseUrl}/about`, 'страница /about');
    const aboutPrivateText =
      'This is a private instance: the operator is responsible for the data and for how it is stored and used.';
    await waitVisible(
      gmPage.getByText(aboutPrivateText, { exact: false }),
      'private-текст на /about',
    );
    const aboutText = normalizeText(await gmPage.locator('body').innerText());
    if (aboutText.toLowerCase().includes('privacy policy')) {
      fail('/about в приватном режиме всё ещё упоминает privacy policy');
    }
    const aboutLinks = await gmPage
      .locator('a[href="/privacy"], a[href="/terms"]')
      .count();
    if (aboutLinks > 0) {
      fail(`/about: найдены ссылки на /privacy или /terms (${aboutLinks})`);
    }
    ok('/about: private-текст на месте, ссылок Privacy/Terms нет');

    const privacyResponse = await gmContext.request.get(`${baseUrl}/privacy`, {
      maxRedirects: 0,
    });
    if (privacyResponse.status() !== 404) {
      fail(`GET /privacy: HTTP ${privacyResponse.status()} вместо 404`);
    }
    ok('GET /privacy → 404');

    // ── 6. Стол, приглашение и display через API ───────────────────────────
    const createPartyResponse = await gmContext.request.post(
      `${baseUrl}/api/parties`,
      { data: { name: tableName, systemId: 'dnd5e' } },
    );
    if (createPartyResponse.status() !== 201) {
      fail(
        `POST /api/parties: HTTP ${createPartyResponse.status()}${await responseDetails(createPartyResponse)}`,
      );
    }
    const created = await createPartyResponse.json().catch(() => null);
    const partyId = created?.party?.id;
    const inviteCode = created?.invite?.code;
    if (typeof partyId !== 'string' || partyId === '') {
      fail('POST /api/parties: в ответе нет party.id');
    }
    if (typeof inviteCode !== 'string' || inviteCode === '') {
      fail('POST /api/parties: в ответе нет invite.code');
    }
    registerSecret(inviteCode);
    ok('стол создан через API; код приглашения получен (не печатается)');

    const displayResponse = await gmContext.request.post(
      `${baseUrl}/api/parties/${partyId}/display`,
      { data: {} },
    );
    if (displayResponse.status() !== 200) {
      fail(
        `POST /api/parties/{id}/display: HTTP ${displayResponse.status()}${await responseDetails(displayResponse)}`,
      );
    }
    const displayBody = await displayResponse.json().catch(() => null);
    const displayToken = displayBody?.token;
    if (typeof displayToken !== 'string' || displayToken === '') {
      fail('POST /api/parties/{id}/display: в ответе нет token');
    }
    registerSecret(displayToken);
    if (displayBody?.path !== `/display/${displayToken}`) {
      fail(
        'POST /api/parties/{id}/display: path не совпадает с /display/<token>',
      );
    }
    const displayPath = displayBody.path;
    ok('display-ссылка выпущена (токен не печатается)');

    // ── 7. Второй игрок (телефон): регистрация и /join/<code> ──────────────
    // Игрок входит через UI, а не только cookie из API: приложение держит
    // снимок пользователя в localStorage, и «голый» cookie без входа UI
    // страница /join считает гостем и уводит на /login.
    const playerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: 'en-US',
    });
    const playerPage = await playerContext.newPage();
    watchPage(playerPage, 'player');
    await goto(playerPage, `${baseUrl}/login`, 'вход второго игрока');
    const playerOpenRegister = playerPage.getByTestId('open-register');
    await waitVisible(playerOpenRegister, 'кнопка регистрации (игрок)');
    await waitForHydration(
      playerPage,
      '[data-testid="open-register"]',
      'страница входа (игрок)',
    );
    await playerOpenRegister.click();
    const playerRegisterForm = playerPage.getByTestId('register-form');
    await waitVisible(playerRegisterForm, 'форма регистрации (игрок)');
    if ((await playerPage.getByTestId('register-consent').count()) !== 0) {
      fail('у игрока в форме регистрации есть consent-чекбокс');
    }
    await playerPage.locator('#register-username').fill(player.username);
    await playerPage.locator('#register-display-name').fill(player.displayName);
    await playerPage.locator('#register-password').fill(player.password);
    await playerPage
      .locator('#register-recovery-phrase')
      .fill(player.recoveryPhrase);
    const playerRegisterPromise = playerPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/register' &&
        response.request().method() === 'POST',
      { timeout: STEP_TIMEOUT_MS },
    );
    await playerRegisterForm.locator('button[type="submit"]').click();
    const playerRegister = await playerRegisterPromise.catch(() => null);
    if (!playerRegister) {
      fail(
        'регистрация второго игрока: не дождались ответа /api/auth/register',
      );
    }
    if (playerRegister.status() !== 200) {
      fail(
        `регистрация второго игрока: HTTP ${playerRegister.status()}${await responseDetails(playerRegister)}`,
      );
    }
    const playerRegisterBody = await playerRegister.json().catch(() => null);
    if (!playerRegisterBody?.success) {
      fail('регистрация второго игрока: ответ без success');
    }
    await playerPage.waitForURL(
      (url) => url.origin === baseUrl && url.pathname === '/',
      { timeout: STEP_TIMEOUT_MS },
    );
    await waitVisible(playerPage.getByTestId('app-header'), 'шапка игрока');
    await readLanCookies(playerContext, 'второй игрок');
    ok(
      'второй аккаунт (телефон) зарегистрирован через UI без consent; cookie сессии — LAN',
    );

    await goto(
      playerPage,
      `${baseUrl}/join/${encodeURIComponent(inviteCode)}`,
      'страница /join/<code> под игроком',
    );
    assertLanOrigin(playerPage, 'страница /join/<code>');
    await waitVisible(
      playerPage.getByTestId('join-confirm'),
      'подтверждение вступления на /join',
    );
    const codeInput = playerPage.getByTestId('join-code-value');
    await waitVisible(codeInput, 'поле кода приглашения');
    const shownCode = (await codeInput.inputValue())
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase();
    if (shownCode !== inviteCode.toLowerCase()) {
      fail('/join: в поле показан не тот код приглашения');
    }
    const joinPreview = playerPage.getByTestId('join-preview');
    await waitVisible(joinPreview, 'превью стола на /join');
    const previewText = normalizeText(await joinPreview.innerText());
    if (!previewText.includes(tableName)) {
      fail('/join: превью не содержит название стола');
    }
    ok('/join/<code>: подтверждение и превью стола открываются под игроком');

    await playerPage.getByTestId('join-submit').click();
    await playerPage.waitForURL(
      (url) => url.origin === baseUrl && url.pathname === `/tables/${partyId}`,
      { timeout: STEP_TIMEOUT_MS },
    );
    await waitVisible(
      playerPage.getByTestId('table-welcome'),
      'приветствие после вступления в стол',
    );
    await waitVisible(
      playerPage.getByTestId('tab-characters'),
      'вкладки стола после вступления',
    );
    assertLanOrigin(playerPage, 'стол игрока');
    ok(
      'вступление по коду: стол /tables/<id>?welcome=1 открывается под игроком',
    );

    // ── 8. /display/<token> без авторизации ────────────────────────────────
    const displayContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
    });
    const displayPage = await displayContext.newPage();
    watchPage(displayPage, 'display');
    await goto(
      displayPage,
      `${baseUrl}${displayPath}`,
      'экран /display/<token> без авторизации',
    );
    assertLanOrigin(displayPage, 'экран /display/<token>');
    await waitVisible(
      displayPage.getByTestId('display-screen'),
      'экран стола (/display)',
    );
    const displayText = normalizeText(
      await displayPage.locator('body').innerText(),
    );
    if (!displayText.includes(tableName)) {
      fail('/display: на экране нет названия стола');
    }
    const anonApi = await displayContext.request.get(
      `${baseUrl}/api/characters`,
    );
    if (anonApi.status() !== 401) {
      fail(
        `/display: анонимный GET /api/characters вернул HTTP ${anonApi.status()} вместо 401`,
      );
    }
    ok(
      '/display/<token> без авторизации: экран открывается (200), название стола на месте',
    );

    // ── 9. Язык: dcs_language без Secure и сохраняется после reload ────────
    await goto(gmPage, `${baseUrl}/`, 'главная перед сменой языка');
    await waitVisible(
      gmPage.getByTestId('app-header'),
      'шапка перед сменой языка',
    );
    const preferenceResponsePromise = gmPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/preferences' &&
        response.request().method() === 'PUT',
      { timeout: 15_000 },
    );
    const languageToggle = gmPage
      .locator('button[title="Switch to Russian"]')
      .first();
    await waitVisible(languageToggle, 'переключатель языка');
    await waitForHydration(
      gmPage,
      'button[title="Switch to Russian"]',
      'переключатель языка',
    );
    await languageToggle.click();
    const preferenceResponse = await preferenceResponsePromise.catch(
      () => null,
    );
    if (!preferenceResponse) {
      fail('смена языка: не дождались PUT /api/auth/preferences');
    }
    if (preferenceResponse.status() !== 200) {
      fail(
        `смена языка: HTTP ${preferenceResponse.status()}${await responseDetails(preferenceResponse)}`,
      );
    }
    const languageSetCookies = setCookieHeaders(preferenceResponse);
    const languageHeader = languageSetCookies.find((header) =>
      header.startsWith('dcs_language='),
    );
    if (languageHeader) {
      assertLanguageHeader(languageHeader, 'смена языка');
      ok('Set-Cookie языка: dcs_language без Secure');
    }
    await waitForCookie(
      gmContext,
      'dcs_language',
      (cookie) => cookie.value === 'ru' && cookie.secure === false,
      8_000,
    );
    await readLanCookies(gmContext, 'после смены языка', {
      requireLanguage: true,
    });
    ok('cookie dcs_language=ru без Secure; dcs_session по-прежнему без Secure');
    await gmPage.reload({
      waitUntil: 'domcontentloaded',
      timeout: STEP_TIMEOUT_MS,
    });
    const htmlLang = await gmPage.locator('html').getAttribute('lang');
    if (htmlLang !== 'ru') {
      fail(`после reload html lang="${htmlLang ?? '(нет)'}" вместо "ru"`);
    }
    await waitVisible(
      gmPage.getByTestId('app-header'),
      'шапка после reload на русском',
    );
    ok('язык сохраняется после reload (html lang=ru)');

    // ── 10. Итог: consents.jsonl не создан, ошибок страниц нет ─────────────
    const consentFile = path.join(dataDir, 'consents.jsonl');
    if (fs.existsSync(consentFile)) {
      fail('consents.jsonl создан в data-dir, хотя политика выключена');
    }
    ok(
      'consents.jsonl отсутствует в data-dir (регистрации прошли без consent)',
    );

    if (pageErrors.length > 0) {
      fail(`необработанные ошибки страницы: ${pageErrors.join(' | ')}`);
    }
    ok('необработанных ошибок страницы нет');
  } catch (error) {
    failure = error;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // Браузер уже мог закрыться после падения — временный каталог всё равно уберём.
      }
      browser = null;
    }

    if (serverChild) {
      try {
        const stop = await stopServer(serverChild);
        if (stop.forced) {
          failure ??= new LanE2eError(
            `сервер не завершился по SIGTERM за ${SHUTDOWN_TIMEOUT_MS / 1000} с — принудительный SIGKILL`,
          );
        } else if (stop.code !== 0 || stop.signal) {
          failure ??= new LanE2eError(
            `сервер при SIGTERM завершился с code=${stop.code ?? 'null'}, signal=${stop.signal ?? 'нет'}`,
          );
        } else if (!failure) {
          console.log('[lan-login] ✓ сервер остановлен по SIGTERM (exit 0)');
        }
      } catch (error) {
        failure ??= new LanE2eError(
          `ошибка остановки сервера: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (failure) {
      console.error(
        `[lan-login] ✗ ${redact(failure instanceof Error ? failure.message : String(failure))}`,
      );
      if (logFile) showServerLog();
    }

    if (tmpRoot) {
      if (keep) {
        console.log(
          `[lan-login] временный каталог сохранён (--keep): ${tmpRoot}`,
        );
      } else {
        try {
          fs.rmSync(tmpRoot, { recursive: true, force: true });
        } catch (error) {
          console.error(
            `[lan-login] не удалось удалить временный каталог: ${redact(error instanceof Error ? error.message : String(error))}`,
          );
          failure ??= new LanE2eError('не удалось удалить временный data-dir');
        }
      }
    }

    process.exitCode = failure ? 1 : 0;
    if (failure) {
      console.error('[lan-login] ПРОВАЛ');
    } else {
      console.log('[lan-login] ✓ все проверки пройдены');
    }
  }
}

// Ctrl+C во время прогона не должен оставлять next-server на порту.
let interrupted = false;
async function interrupt(signal) {
  if (interrupted) return;
  interrupted = true;
  console.error(`[lan-login] получен ${signal}, останавливаю сервер…`);
  if (browser) {
    try {
      await browser.close();
    } catch {
      // Браузер уже мог закрыться — сервер всё равно останавливаем.
    }
    browser = null;
  }
  if (serverChild) {
    try {
      await stopServer(serverChild);
    } catch {
      // Сервер уже мог выйти — временный каталог всё равно убираем.
    }
  }
  if (tmpRoot && !keep) {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // Каталог уже удалён или недоступен — выходим с ошибкой в любом случае.
    }
  }
  process.exit(1);
}
process.once('SIGINT', () => void interrupt('SIGINT'));
process.once('SIGTERM', () => void interrupt('SIGTERM'));

await run();
