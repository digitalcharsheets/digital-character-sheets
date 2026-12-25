#!/usr/bin/env node
/**
 * Фейковый NDJSON-агент для Windows-smoke трея (`tests/windows/win11-smoke.ps1`).
 *
 * В фейковом kit этот файл копируется как `launcher.mjs` и запускается треем
 * ровно так же, как настоящий: `runtime\node.exe launcher.mjs --desktop-agent`.
 * Он говорит по PROTOCOL.md (hello/state/operation/response), но вместо Next-
 * сервера поднимает безобидный дочерний `runtime\node.exe -e setInterval(...)`
 * и пишет маркеры в `$DCS_FAKE_STATE_DIR`:
 *
 *   agent.pid      PID фейкового агента
 *   child.pid      PID «сервера» (дочернего node.exe), пока он запущен
 *   state.json     текущее состояние/порт/pid
 *   commands.log   полученные команды (имя, id, без секретов)
 *   events.log     отправленные события/ответы (кроме credentials)
 *   open.log       вызовы `open` (target + url) — маркер вместо браузера
 *   data/logs/server.log — «журнал сервера» для logTail/Open log
 *
 * Настоящий Next и сеть не нужны; это проверка трея (окно/иконка/меню/
 * команды/Job Object/выход), а не приложения. Реальный агент — в
 * `scripts/desktop-agent.mjs` (этап 2).
 */
import { spawn } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE_DIR =
  process.env.DCS_FAKE_STATE_DIR ||
  path.join(os.tmpdir(), 'dcs-wintray-fake-state');
const DATA_DIR = path.join(STATE_DIR, 'data');
const BACKUP_DIR = path.join(STATE_DIR, 'backups');
const LOG_DIR = path.join(DATA_DIR, 'logs');
const SERVER_LOG = path.join(LOG_DIR, 'server.log');
const PORT = Number.parseInt(process.env.DCS_FAKE_PORT || '31100', 10);
// Этап 4: первый вход/автозапуск. Базовый сценарий запускает агента с
// hasCredentials=true и firstRunSeen=true (меню «Данные первого входа»
// доступно, но авто-диалог не блокирует прогон); first-run сценарий
// выставляет DCS_FAKE_FIRST_RUN_UNSEEN=1.
const HAS_CREDENTIALS = process.env.DCS_FAKE_HAS_CREDENTIALS !== '0';
const FIRST_RUN_UNSEEN = process.env.DCS_FAKE_FIRST_RUN_UNSEEN === '1';

function readVersion() {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(HERE, 'package.json'), 'utf8'),
    );
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0-fake';
  } catch {
    return '0.0.0-fake';
  }
}

const VERSION = readVersion();
const startedAt = new Date().toISOString();

const session = {
  state: 'stopped',
  port: 0,
  portSetting: 0,
  firstRunSeen: !FIRST_RUN_UNSEEN,
  hasCredentials: HAS_CREDENTIALS,
  child: null,
  childPid: null,
  quitting: false,
  closed: false,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDirs() {
  for (const dir of [STATE_DIR, DATA_DIR, BACKUP_DIR, LOG_DIR]) {
    mkdirSync(dir, { recursive: true });
  }
}

function appendJsonl(file, value) {
  try {
    appendFileSync(file, `${JSON.stringify(value)}\n`, 'utf8');
  } catch {
    /* маркерный файл — не критичен для работы агента */
  }
}

function appendServerLog(line) {
  try {
    appendFileSync(SERVER_LOG, `${line}\n`, 'utf8');
  } catch {
    /* журнал — не критичен */
  }
}

function writeJson(file, value) {
  try {
    writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  } catch {
    /* маркерный файл — не критичен */
  }
}

function logStderr(message) {
  try {
    process.stderr.write(`[fake-agent] ${message}\n`);
  } catch {
    /* stderr закрыт */
  }
}

function send(message) {
  if (session.closed) return;
  try {
    process.stdout.write(`${JSON.stringify({ protocol: 1, ...message })}\n`);
  } catch {
    session.closed = true;
  }
}

function sendEvent(event, fields) {
  const payload = { event, ...fields };
  appendJsonl(path.join(STATE_DIR, 'events.log'), {
    ts: new Date().toISOString(),
    ...payload,
  });
  send(payload);
}

function urlFields() {
  const base = `http://127.0.0.1:${PORT}`;
  return {
    url: base,
    connectUrl: `${base}/connect`,
    loopbackUrl: base,
  };
}

function stateFields(state, extra = {}) {
  const port = extra.port ?? (state === 'stopped' ? 0 : session.port || PORT);
  const fields = {
    state,
    port,
    version: VERSION,
    portSetting: session.portSetting,
    effectiveDataDir: DATA_DIR,
    effectiveBackupDir: BACKUP_DIR,
    firstRunSeen: session.firstRunSeen,
    hasCredentials: session.hasCredentials,
  };
  if (state === 'running' || state === 'degraded') {
    Object.assign(fields, urlFields());
  }
  if (extra.reason) fields.reason = extra.reason;
  if (extra.message) fields.message = extra.message;
  if (extra.code) fields.code = extra.code;
  if (extra.exitCode !== undefined) fields.exitCode = extra.exitCode;
  return fields;
}

function sendState(state, extra = {}) {
  const fields = stateFields(state, extra);
  session.state = state;
  if (fields.port > 0 && state !== 'stopped') session.port = fields.port;
  if (state === 'stopped') session.port = 0;
  sendEvent('state', fields);
  writeJson(path.join(STATE_DIR, 'state.json'), {
    ts: new Date().toISOString(),
    state,
    port: fields.port,
    childPid: session.childPid,
    firstRunSeen: session.firstRunSeen,
    portSetting: session.portSetting,
  });
  return fields;
}

function statePayload() {
  const extra = {};
  if (session.state === 'degraded') {
    extra.reason = process.env.DCS_FAKE_DEGRADE_REASON || 'data_dir';
    extra.message = 'Фейковый degraded для проверки трея';
  }
  return stateFields(session.state, extra);
}

function updateStateFile() {
  writeJson(path.join(STATE_DIR, 'state.json'), {
    ts: new Date().toISOString(),
    state: session.state,
    port: session.port,
    childPid: session.childPid,
    firstRunSeen: session.firstRunSeen,
    portSetting: session.portSetting,
  });
}

async function waitChildExit(child, timeoutMs = 3000) {
  if (!child || child.exitCode !== null) return true;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, timeoutMs);
    child.once('exit', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(true);
      }
    });
  });
}

async function stopChild() {
  const child = session.child;
  const pid = session.childPid;
  session.child = null;
  session.childPid = null;
  try {
    rmSync(path.join(STATE_DIR, 'child.pid'), { force: true });
  } catch {
    /* нет файла */
  }
  if (!child) return;
  try {
    child.kill();
  } catch {
    /* уже завершён */
  }
  if (!(await waitChildExit(child, 3000))) {
    try {
      process.kill(pid);
    } catch {
      /* уже завершён */
    }
    await waitChildExit(child, 1000);
  }
  appendServerLog(`[fake] http server stopped (pid ${pid})`);
}

async function startServer() {
  if (session.child && session.child.exitCode === null) {
    return statePayload();
  }
  const startError = process.env.DCS_FAKE_START_ERROR;
  if (startError) {
    const message = `Фейковая ошибка запуска: ${startError}`;
    sendState('error', { code: startError, message, port: PORT });
    throw Object.assign(new Error(message), { code: startError });
  }
  sendState('starting', { port: PORT });
  await sleep(400);
  const child = spawn(
    process.execPath,
    ['-e', 'setInterval(() => {}, 1000);'],
    {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, DCS_FAKE_CHILD: '1' },
    },
  );
  child.on('error', (error) => {
    logStderr(`не удалось запустить дочерний процесс: ${error.message}`);
  });
  session.child = child;
  session.childPid = child.pid ?? null;
  if (session.childPid) {
    writeJson(path.join(STATE_DIR, 'child.pid'), {
      pid: session.childPid,
      startedAt: new Date().toISOString(),
    });
  }
  appendServerLog(
    `[fake] http server started on ${PORT} pid ${session.childPid ?? '?'}`,
  );
  await sleep(150);
  if (process.env.DCS_FAKE_DEGRADE === '1') {
    sendState('degraded', {
      port: PORT,
      reason: process.env.DCS_FAKE_DEGRADE_REASON || 'data_dir',
      message: 'Фейковый degraded для проверки трея',
    });
    return statePayload();
  }
  sendState('running', { port: PORT });
  return statePayload();
}

async function stopServer() {
  if (!session.child) {
    if (session.state !== 'stopped' && session.state !== 'error') {
      sendState('stopped');
    } else if (session.state === 'stopped') {
      updateStateFile();
    }
    return statePayload();
  }
  sendState('stopping', { port: session.port || PORT });
  await sleep(250);
  await stopChild();
  sendState('stopped');
  return statePayload();
}

async function restartServer() {
  if (session.child) await stopServer();
  return startServer();
}

function openCommand(rawTarget) {
  const target = rawTarget === undefined ? 'app' : rawTarget;
  if (target !== 'app' && target !== 'connect') {
    throw Object.assign(new Error('target должен быть "app" или "connect"'), {
      code: 'bad_request',
    });
  }
  if (!session.child || session.child.exitCode !== null) {
    throw Object.assign(new Error('сервер не запущен'), {
      code: 'server_not_running',
    });
  }
  const base = `http://127.0.0.1:${PORT}`;
  const url = target === 'connect' ? `${base}/connect` : base;
  appendJsonl(path.join(STATE_DIR, 'open.log'), {
    ts: new Date().toISOString(),
    target,
    url,
  });
  appendServerLog(`[fake] open ${target}: ${url}`);
  return { url };
}

function logTailCommand(rawLines) {
  let lines = 60;
  if (rawLines !== undefined) {
    if (!Number.isInteger(rawLines) || rawLines < 1 || rawLines > 500) {
      throw Object.assign(new Error('lines должен быть целым 1..500'), {
        code: 'bad_request',
      });
    }
    lines = rawLines;
  }
  const exists = existsSync(SERVER_LOG);
  const text = exists ? readFileSync(SERVER_LOG, 'utf8') : '';
  const all = text === '' ? [] : text.replace(/\n$/, '').split('\n');
  return {
    path: SERVER_LOG,
    lines: Math.min(lines, all.length),
    text: all.slice(-lines).join('\n'),
    exists,
  };
}

function setPortCommand(rawPort) {
  const port = rawPort;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw Object.assign(new Error('port должен быть целым 0..65535'), {
      code: 'invalid_port',
    });
  }
  session.portSetting = port;
  updateStateFile();
  return {
    portSetting: session.portSetting,
    port: session.port || 0,
    state: session.state,
  };
}

async function handleCommand(command) {
  if (command.cmd !== 'credentials') {
    appendJsonl(path.join(STATE_DIR, 'commands.log'), {
      ts: new Date().toISOString(),
      id: command.id,
      cmd: command.cmd,
      fields: Object.fromEntries(
        Object.entries(command).filter(
          ([key]) => !['id', 'cmd', 'protocol'].includes(key),
        ),
      ),
    });
  }
  switch (command.cmd) {
    case 'status':
      return statePayload();
    case 'start':
      return startServer();
    case 'stop':
      return stopServer();
    case 'restart':
      return restartServer();
    case 'getSettings':
      return {
        version: VERSION,
        port: session.port || 0,
        portSetting: session.portSetting,
        portMode: session.portSetting ? 'fixed' : 'auto',
        dataDir: '',
        backupDir: '',
        effectiveDataDir: DATA_DIR,
        effectiveBackupDir: BACKUP_DIR,
        firstRunSeen: session.firstRunSeen,
        hasCredentials: session.hasCredentials,
      };
    case 'setPort':
      return setPortCommand(command.port);
    case 'setFirstRunSeen':
      session.firstRunSeen = true;
      updateStateFile();
      return { firstRunSeen: true };
    case 'credentials':
      if (!session.hasCredentials) {
        throw Object.assign(new Error('файл данных первого входа не найден'), {
          code: 'no_credentials',
        });
      }
      return {
        username: 'admin',
        password: 'fake-password-for-tray-smoke',
        created: '2026-01-01T00:00:00.000Z',
      };
    case 'logTail':
      return logTailCommand(command.lines);
    case 'open':
      return openCommand(command.target);
    case 'backup':
    case 'restore':
    case 'moveData':
      throw Object.assign(new Error('команда появится на этапе 8/9'), {
        code: 'not_implemented',
      });
    case 'quit': {
      session.quitting = true;
      const payload = await stopServer();
      return { state: payload.state ?? 'stopped' };
    }
    default:
      throw Object.assign(new Error(`неизвестная команда: ${command.cmd}`), {
        code: 'unknown_command',
      });
  }
}

function errorInfo(error) {
  const code =
    error && typeof error.code === 'string' ? error.code : 'internal_error';
  const message =
    error instanceof Error ? error.message : String(error ?? 'неизвестно');
  return { code, message };
}

async function handleLine(line) {
  if (session.quitting || session.closed) return;
  let command;
  try {
    command = JSON.parse(line);
    if (
      !command ||
      typeof command !== 'object' ||
      Array.isArray(command) ||
      command.id === undefined ||
      typeof command.cmd !== 'string'
    ) {
      throw Object.assign(new Error('команда без id/cmd'), {
        code: 'bad_request',
      });
    }
  } catch (error) {
    const info = errorInfo(error);
    send({
      id: null,
      ok: false,
      error: { code: info.code, message: info.message },
    });
    return;
  }
  try {
    const result = await handleCommand(command);
    send({ id: command.id, ok: true, ...result });
  } catch (error) {
    const info = errorInfo(error);
    send({
      id: command.id,
      ok: false,
      error: { code: info.code, message: info.message },
    });
  }
  if (session.quitting) {
    // Даём stdout дописаться и выходим, как настоящий агент после quit.
    setTimeout(() => process.exit(0), 120);
  }
}

async function shutdownFromParent() {
  if (session.quitting || session.closed) return;
  session.quitting = true;
  try {
    if (session.child) await stopServer();
  } catch (error) {
    logStderr(`ошибка остановки при EOF: ${errorInfo(error).message}`);
  }
  process.exit(0);
}

async function main() {
  ensureDirs();
  rmSync(path.join(STATE_DIR, 'child.pid'), { force: true });
  appendServerLog(`[fake] agent started pid ${process.pid} at ${startedAt}`);
  // Строка в stderr: трей перенаправляет его в desktop-agent.log; сценарий
  // проверяет, что stderr агента действительно туда попадает.
  logStderr(`agent started pid ${process.pid} version ${VERSION}`);
  writeFileSync(path.join(STATE_DIR, 'agent.pid'), `${process.pid}\n`, 'utf8');
  writeJson(path.join(STATE_DIR, 'agent.json'), {
    pid: process.pid,
    version: VERSION,
    startedAt,
    argv: process.argv,
  });
  sendEvent('hello', {
    agent: 'fake-dcs-desktop',
    version: VERSION,
    pid: process.pid,
  });
  sendState('stopped');

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    const text = line.trim();
    if (text === '') return;
    queue = queue
      .then(() => handleLine(text))
      .catch((error) =>
        logStderr(`очередь команд: ${errorInfo(error).message}`),
      );
  });
  rl.on('close', () => {
    queue = queue.then(() => shutdownFromParent());
  });
  process.stdin.on('error', () => {
    void shutdownFromParent();
  });
  process.on('SIGTERM', () => {
    void shutdownFromParent();
  });
  process.on('SIGINT', () => {
    void shutdownFromParent();
  });
}

await main();
