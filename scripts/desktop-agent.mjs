/**
 * ─── LANDMARK: DESKTOP AGENT ────────────────────────────────────────────────
 * Скрытый Node-агент tray-режима: `launcher.mjs --desktop-agent`.
 *
 * Живёт ровно столько, сколько живёт трей; читает NDJSON-команды из stdin и
 * пишет NDJSON-события/ответы в stdout (контракт — `scripts/wintray/PROTOCOL.md`).
 * Владеет `desktop.json`, effective-путями, жизненным циклом сервера и
 * операциями с данными. Не присоединяется к чужому серверу: запускает только
 * свой дочерний процесс и уважает `.instance.lock`.
 *
 * Диагностика идёт в stderr (трей уводит её в desktop-agent.log); stdout
 * чистый, поэтому `launchServer` вызывается без mirror и с `upgradeStdio:'pipe'`.
 * Пароль первого входа читается только по команде `credentials` и не попадает
 * ни в события, ни в лог.
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import {
  createBackup,
  moveData,
  OpsError,
  recoverInterruptedMove,
  restoreData,
} from './desktop-ops.mjs';
import {
  createLineSplitter,
  formatError,
  formatEvent,
  formatSuccess,
  parseCommandLine,
  ProtocolError,
} from './desktop-protocol.mjs';
import {
  computeEffectivePaths,
  defaultDesktopSettings,
  readDesktopSettings,
  resolveDesktopPaths,
  SettingsError,
  validateLanguageSetting,
  validatePortSetting,
  withEffectivePaths,
  writeDesktopSettings,
} from './desktop-settings.mjs';
import {
  browserCommand,
  buildAccessUrls,
  buildBackupResetState,
  buildBrowserUrl,
  buildLauncherState,
  collectLanAddresses,
  INITIAL_ADMIN_FILE,
  isPortFree,
  LAUNCHER_STATE_FILE,
  LauncherError,
  launchServer,
  parseInitialAdminCredentials,
  parseLauncherState,
  probeHealth,
  readLogTail,
  redactSecrets,
  resolveAppLayout,
  resolveConfigChoice,
  serializeLauncherState,
  SERVER_LOG_FILE,
  stopChild,
} from './launcher.mjs';

/** Интервал и таймаут периодической проверки /api/health. */
export const AGENT_HEALTH_INTERVAL_MS = 1500;
export const AGENT_HEALTH_TIMEOUT_MS = 1200;
/** Сколько подряд неудачных health-проверок переводят running → degraded. */
export const AGENT_HEALTH_FAILURES = 2;
/** Сколько ждать освобождения порта после выхода сервера. */
export const AGENT_PORT_RELEASE_TIMEOUT_MS = 5000;
export const AGENT_LOG_TAIL_DEFAULT = 60;
export const AGENT_LOG_TAIL_MAX = 500;

export class AgentCommandError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = 'AgentCommandError';
    this.code = code;
  }
}

function errorInfo(error) {
  if (error instanceof ProtocolError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof AgentCommandError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof SettingsError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof LauncherError) {
    return { code: error.code ?? 'internal_error', message: error.message };
  }
  if (error instanceof OpsError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details ?? null,
    };
  }
  return {
    code: 'internal_error',
    message: error instanceof Error ? error.message : String(error),
  };
}

function formatExit(info) {
  if (!info) return 'нет данных о выходе';
  if (info.error) return `ошибка запуска: ${info.error.message ?? info.error}`;
  if (info.signal) return `сигнал ${info.signal}`;
  return `код ${info.code ?? '?'}`;
}

function logAgent(message) {
  try {
    process.stderr.write(`[desktop-agent] ${message}\n`);
  } catch {
    /* stderr закрыт */
  }
}

function sendLine(session, line) {
  if (session.closed) return;
  try {
    session.stdout.write(line);
  } catch {
    session.closed = true;
  }
}

/** Эмитировать фазу долгой операции (`event:"operation"` из PROTOCOL.md). */
function emitOperation(session, operation, phase, extra = {}) {
  const fields = { operation, phase };
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) fields[key] = value;
  }
  sendLine(session, formatEvent('operation', fields));
  if (session.operation?.operation === operation) {
    session.operation = { operation, phase };
  }
}

function beginOperation(session, operation, phase, extra = {}) {
  session.operation = { operation, phase };
  emitOperation(session, operation, phase, extra);
}

/** Общая проверка готовности агента для операций с данными. */
function assertAgentReady(session) {
  if (session.startupError) {
    throw new AgentCommandError(
      session.startupError.code,
      session.startupError.message,
    );
  }
}

/**
 * Перечитать `desktop.json`/effective-пути с диска. Нужно после `moveData`
 * (модуль сам переключает настройки) и при откате/восстановлении на старте.
 */
function reloadSessionPaths(session) {
  try {
    const loaded = readDesktopSettings({
      file: session.settingsFile,
      platform: session.platform,
      env: session.env,
      homedir: session.homedir,
    });
    session.settings = loaded.settings;
    if (loaded.movedTo) {
      logAgent(`повреждённый desktop.json переименован: ${loaded.movedTo}`);
    }
    refreshEffective(session, { persist: false });
  } catch (error) {
    const info = errorInfo(error);
    throw new AgentCommandError(
      info.code === 'internal_error' ? 'config_error' : info.code,
      info.message,
    );
  }
}

/**
 * После успешного бэкапа/восстановления обновить `launcher.json`
 * (lastBackupAt, счётчик и напоминание сбрасываются) — как меню лаунчера.
 * Ошибка записи не отменяет уже созданный архив/восстановление.
 */
function recordBackupState(
  session,
  { portHint = null, now = new Date() } = {},
) {
  const dataDir = session.effective?.dataDir;
  if (!dataDir) {
    return {
      updated: false,
      warning: 'каталог данных не определён',
    };
  }
  const statePath = path.join(dataDir, LAUNCHER_STATE_FILE);
  const current = readLauncherStateFile(statePath);
  const hint =
    Number.isInteger(portHint) && portHint > 0
      ? portHint
      : (session.server?.port ?? null);
  const port = current?.port ?? hint ?? null;
  if (port === null) {
    const warning = 'не найден порт для launcher.json';
    logAgent(`операция с данными выполнена, но ${warning}`);
    return { updated: false, warning };
  }
  const tmp = `${statePath}.${process.pid}.tmp`;
  try {
    mkdirSync(dataDir, { recursive: true });
    const next = buildLauncherState({
      port,
      version: session.version,
      now,
      backup: buildBackupResetState({ now }),
    });
    writeFileSync(tmp, serializeLauncherState(next));
    renameSync(tmp, statePath);
    return { updated: true, warning: null };
  } catch (error) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* best effort */
    }
    const warning = error instanceof Error ? error.message : String(error);
    logAgent(
      `операция с данными выполнена, но launcher.json не обновлён: ${warning}`,
    );
    return { updated: false, warning };
  }
}

function hasCredentials(session) {
  const dataDir = session.effective?.dataDir;
  if (!dataDir) return false;
  return existsSync(path.join(dataDir, INITIAL_ADMIN_FILE));
}

function urlsFor(port) {
  const urls = buildAccessUrls({
    addresses: collectLanAddresses(os.networkInterfaces()),
    port,
  });
  return {
    url: urls.primary,
    connectUrl: buildBrowserUrl({ primary: urls.primary, openConnect: true }),
    loopbackUrl: urls.loopback,
  };
}

function degradedInfo(health) {
  const data = health?.dataDirCheck ?? 'error';
  const disk = health?.diskCheck;
  if (disk === 'low' && data === 'ok') {
    return {
      reason: 'disk',
      message: 'Свободное место на диске ниже порога (checks.disk=low)',
    };
  }
  if (disk === 'low') {
    return {
      reason: 'data_dir_and_disk',
      message:
        'Каталог данных недоступен и свободное место на диске ниже порога',
    };
  }
  return {
    reason: 'data_dir',
    message: 'Каталог данных недоступен (checks.dataDir=error)',
  };
}

/** Поля состояния по контракту; одинаковые состояния не дублируются. */
function stateFields(session, state, extra = {}) {
  const port =
    extra.port ??
    session.server?.port ??
    (state === 'stopped' ? 0 : (session.lastPort ?? 0));
  const fields = {
    state,
    port,
    version: session.version ?? null,
    portSetting: session.settings?.port ?? 0,
    effectiveDataDir: session.effective?.dataDir ?? '',
    effectiveBackupDir: session.effective?.backupDir ?? '',
    firstRunSeen: session.settings?.firstRunSeen === true,
    hasCredentials: hasCredentials(session),
  };
  if (state === 'running' || state === 'degraded') {
    Object.assign(fields, urlsFor(port));
  }
  if (extra.code) fields.code = extra.code;
  if (extra.message) fields.message = extra.message;
  if (extra.reason) fields.reason = extra.reason;
  if (extra.exitCode !== undefined && extra.exitCode !== null) {
    fields.exitCode = extra.exitCode;
  }
  return fields;
}

function setState(session, state, extra = {}) {
  const fields = stateFields(session, state, extra);
  if (Number.isInteger(fields.port) && fields.port > 0) {
    session.lastPort = fields.port;
  }
  session.state = state;
  if (state === 'error') {
    session.error = {
      code: fields.code ?? 'internal_error',
      message: fields.message ?? '',
      exitCode: fields.exitCode ?? null,
      port: fields.port,
    };
    session.degraded = null;
  } else if (state === 'degraded') {
    session.degraded = {
      reason: fields.reason ?? 'health_unreachable',
      message: fields.message ?? '',
    };
    session.error = null;
  } else {
    session.error = null;
    session.degraded = null;
  }
  const signature = JSON.stringify(fields);
  if (session.lastStateSignature === signature) return fields;
  session.lastStateSignature = signature;
  sendLine(session, formatEvent('state', fields));
  return fields;
}

/** Поля для ответа status/state с учётом текущей ошибки/деградации. */
function statePayload(session) {
  let extra = {};
  if (session.state === 'error' && session.error) {
    extra = {
      code: session.error.code,
      message: session.error.message,
      exitCode: session.error.exitCode,
      port: session.error.port,
    };
  } else if (session.state === 'degraded' && session.degraded) {
    extra = {
      reason: session.degraded.reason,
      message: session.degraded.message,
    };
  }
  const fields = stateFields(session, session.state, extra);
  if (session.operation) fields.operation = session.operation;
  return fields;
}

/** Переэмитить текущее состояние после смены настроек (не теряя error/degraded). */
function emitCurrentState(session) {
  if (session.state === 'error' && session.error) {
    setState(session, 'error', {
      code: session.error.code,
      message: session.error.message,
      exitCode: session.error.exitCode,
      port: session.error.port,
    });
  } else if (session.state === 'degraded' && session.degraded) {
    setState(session, 'degraded', {
      port: session.server?.port ?? 0,
      reason: session.degraded.reason,
      message: session.degraded.message,
    });
  } else {
    setState(session, session.state, {
      port: session.server?.port ?? 0,
    });
  }
}

function settingsPayload(session) {
  const portSetting = session.settings?.port ?? 0;
  return {
    version: session.version ?? null,
    port: session.server?.port ?? 0,
    portSetting,
    portMode: portSetting === 0 ? 'auto' : 'fixed',
    language: session.settings?.language ?? 'auto',
    dataDir: session.settings?.dataDir ?? '',
    backupDir: session.settings?.backupDir ?? '',
    effectiveDataDir: session.effective?.dataDir ?? '',
    effectiveBackupDir: session.effective?.backupDir ?? '',
    firstRunSeen: session.settings?.firstRunSeen === true,
    hasCredentials: hasCredentials(session),
  };
}

function cancelHealth(session) {
  session.healthToken = (session.healthToken ?? 0) + 1;
  if (session.healthTimer) {
    clearTimeout(session.healthTimer);
    session.healthTimer = null;
  }
}

function startHealthMonitor(session, server) {
  cancelHealth(session);
  const token = session.healthToken;
  let failures = 0;
  const schedule = () => {
    if (session.server !== server || session.closed) return;
    session.healthTimer = setTimeout(tick, AGENT_HEALTH_INTERVAL_MS);
    session.healthTimer.unref?.();
  };
  const tick = async () => {
    session.healthTimer = null;
    if (session.server !== server || session.healthToken !== token) return;
    if (session.state !== 'running' && session.state !== 'degraded') return;
    let health;
    try {
      health = await probeHealth(server.port, {
        timeoutMs: AGENT_HEALTH_TIMEOUT_MS,
      });
    } catch {
      health = { kind: 'foreign' };
    }
    if (session.server !== server || session.healthToken !== token) return;
    if (health.kind === 'healthy') {
      failures = 0;
      setState(session, 'running', { port: server.port });
    } else if (health.kind === 'degraded') {
      failures = 0;
      setState(session, 'degraded', {
        port: server.port,
        ...degradedInfo(health),
      });
    } else {
      failures += 1;
      if (failures >= AGENT_HEALTH_FAILURES) {
        setState(session, 'degraded', {
          port: server.port,
          reason: 'health_unreachable',
          message: `Health недоступен (${failures} проверок подряд)`,
        });
      }
    }
    schedule();
  };
  schedule();
}

function attachServerExit(session, server) {
  server.tracker.exitPromise.then((info) => {
    if (session.server !== server || server.intentional) return;
    cancelHealth(session);
    session.server = null;
    setState(session, 'error', {
      code: 'server_exited',
      message: `Сервер завершился (${formatExit(info)})`,
      exitCode: info?.code ?? null,
      port: server.port,
    });
  });
}

async function waitPortFree(port, timeoutMs) {
  if (!Number.isInteger(port) || port <= 0) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortFree(port)) return true;
    await sleep(100);
  }
  return isPortFree(port);
}

function readLauncherStateFile(statePath) {
  try {
    return parseLauncherState(readFileSync(statePath, 'utf8'));
  } catch {
    return null;
  }
}

/** Контекст, который ждёт `launchServer` (аналог prepareContext у CLI). */
function buildContext(session) {
  const statePath = path.join(session.effective.dataDir, LAUNCHER_STATE_FILE);
  const launcherState = readLauncherStateFile(statePath);
  const configChoice = resolveConfigChoice({
    env: session.env,
    appDir: session.appDir,
    invocationCwd: session.appDir,
  });
  return {
    args: {
      port: session.settings.port || null,
      portable: false,
      dataDir: null,
      noOpen: true,
      headless: true,
      connect: false,
      openConnect: false,
      desktopAgent: true,
      help: false,
    },
    env: session.env,
    platform: session.platform,
    invocationCwd: session.appDir,
    launcherDir: session.launcherDir,
    appDir: session.appDir,
    layout: session.layout,
    dataDir: session.effective.dataDir,
    dataDirSource: session.effective.dataDirSource,
    environmentPort: null,
    statePath,
    logFile: path.join(session.effective.dataDir, 'logs', SERVER_LOG_FILE),
    version: session.version,
    savedPort: launcherState?.port ?? null,
    launcherState,
    configChoice,
  };
}

/** Пересчитать effective-пути и записать снимок в desktop.json. */
function refreshEffective(session, { persist = true } = {}) {
  const effective = computeEffectivePaths({
    settings: session.settings,
    platform: session.platform,
    env: session.env,
    homedir: session.homedir,
    appDir: session.appDir,
    invocationCwd: session.appDir,
  });
  session.effective = effective;
  if (persist) {
    const updated = withEffectivePaths(session.settings, effective);
    if (
      updated.effectiveDataDir !== session.settings.effectiveDataDir ||
      updated.effectiveBackupDir !== session.settings.effectiveBackupDir
    ) {
      session.settings = writeDesktopSettings(session.settingsFile, updated, {
        platform: session.platform,
      });
    }
  }
  return effective;
}

/** Сохранить патч настроек в desktop.json и пересчитать effective-пути. */
function persistSettings(session, patch) {
  const next = writeDesktopSettings(
    session.settingsFile,
    { ...session.settings, ...patch },
    { platform: session.platform },
  );
  session.settings = next;
  refreshEffective(session);
  return session.settings;
}

async function startServer(session) {
  if (session.startupError) {
    throw new AgentCommandError(
      session.startupError.code,
      session.startupError.message,
    );
  }
  if (session.server && !session.server.tracker.exited) {
    return statePayload(session);
  }
  const portHint = session.settings.port || 0;
  setState(session, 'starting', { port: portHint });

  let ctx;
  try {
    ctx = buildContext(session);
  } catch (error) {
    const info = errorInfo(error);
    setState(session, 'error', {
      code: info.code === 'internal_error' ? 'config_error' : info.code,
      message: info.message,
      port: portHint,
    });
    throw new AgentCommandError(
      info.code === 'internal_error' ? 'config_error' : info.code,
      info.message,
    );
  }

  let result;
  try {
    result = await launchServer(ctx, {
      mirror: false,
      controller: null,
      strict: true,
      keepDegraded: true,
      upgradeStdio: 'pipe',
    });
  } catch (error) {
    const info = errorInfo(error);
    setState(session, 'error', {
      code: info.code,
      message: info.message,
      port: portHint,
    });
    throw new AgentCommandError(info.code, info.message);
  }

  if (result.outcome === 'error') {
    const code = result.code ?? 'start_failed';
    setState(session, 'error', {
      code,
      message: result.message,
      exitCode: result.exitCode ?? null,
      port: result.port ?? portHint,
    });
    throw new AgentCommandError(code, result.message);
  }

  if (result.outcome === 'started' || result.outcome === 'degraded') {
    const server = {
      child: result.child,
      tracker: result.tracker,
      port: result.port,
      logFile: result.logFile ?? ctx.logFile,
      ctx,
      intentional: false,
      startedAt: Date.now(),
    };
    session.server = server;
    attachServerExit(session, server);
    if (result.outcome === 'degraded') {
      setState(session, 'degraded', {
        port: result.port,
        ...degradedInfo(result.health),
      });
    } else {
      setState(session, 'running', { port: result.port });
    }
    startHealthMonitor(session, server);
    return statePayload(session);
  }

  const message = 'Сервер не запущен: неожиданный результат запуска';
  setState(session, 'error', {
    code: 'start_failed',
    message,
    port: portHint,
  });
  throw new AgentCommandError('start_failed', message);
}

async function stopServer(session) {
  const server = session.server;
  if (!server) {
    if (session.state !== 'error') setState(session, 'stopped');
    return statePayload(session);
  }
  server.intentional = true;
  cancelHealth(session);
  setState(session, 'stopping', { port: server.port });
  let method = 'ipc';
  try {
    const stopped = await stopChild(server.child, server.tracker, {
      logFile: server.logFile,
    });
    method = stopped.method;
  } catch (error) {
    const info = errorInfo(error);
    session.server = null;
    setState(session, 'error', {
      code: 'stop_timeout',
      message: `Не удалось остановить сервер: ${info.message}`,
      port: server.port,
    });
    throw new AgentCommandError('stop_timeout', info.message);
  }
  if (method !== 'ipc' && method !== 'none') {
    logAgent(
      `сервер остановлен fallback-путём (${method}); подробности в server.log`,
    );
  }
  const portFree = await waitPortFree(
    server.port,
    AGENT_PORT_RELEASE_TIMEOUT_MS,
  );
  session.server = null;
  if (!portFree) {
    const message = `Порт ${server.port} не освободился после остановки сервера`;
    setState(session, 'error', {
      code: 'port_not_released',
      message,
      port: server.port,
    });
    throw new AgentCommandError('port_not_released', message);
  }
  setState(session, 'stopped');
  return statePayload(session);
}

async function restartServer(session) {
  if (session.server && !session.server.tracker.exited) {
    await stopServer(session);
  }
  return startServer(session);
}

async function setPortCommand(session, rawPort) {
  if (session.startupError) {
    throw new AgentCommandError(
      session.startupError.code,
      session.startupError.message,
    );
  }
  const next = validatePortSetting(rawPort);
  const previousSetting = session.settings.port ?? 0;
  if (next === previousSetting) {
    return {
      ...settingsPayload(session),
      state: session.state,
      restarted: false,
    };
  }
  const server = session.server;
  const wasRunning = Boolean(server && !server.tracker.exited);
  const ownPort = server?.port === next;
  if (next !== 0 && !ownPort && !(await isPortFree(next))) {
    throw new AgentCommandError(
      'port_busy',
      `порт ${next} занят другим процессом; выберите другой порт или авто-режим`,
    );
  }
  // Авто → фиксированный на том же фактическом порту: перезапуск не нужен.
  if (wasRunning && ownPort) {
    persistSettings(session, { port: next });
    emitCurrentState(session);
    return {
      ...settingsPayload(session),
      state: session.state,
      restarted: false,
    };
  }
  persistSettings(session, { port: next });
  if (!wasRunning) {
    emitCurrentState(session);
    return {
      ...settingsPayload(session),
      state: session.state,
      restarted: false,
    };
  }
  try {
    await stopServer(session);
    const payload = await startServer(session);
    return {
      ...payload,
      portSetting: next,
      portMode: next === 0 ? 'auto' : 'fixed',
      restarted: true,
    };
  } catch (error) {
    const info = errorInfo(error);
    let rollbackNote = '';
    try {
      persistSettings(session, { port: previousSetting });
      if (!session.server) {
        const restored = await startServer(session);
        rollbackNote =
          restored.state === 'running'
            ? '; сервер возвращён на прежний порт'
            : `; сервер на прежнем порту в состоянии ${restored.state}`;
      }
    } catch (rollbackError) {
      rollbackNote = `; откат не удался: ${errorInfo(rollbackError).message}`;
    }
    throw new AgentCommandError(info.code, info.message + rollbackNote);
  }
}

function setFirstRunSeenCommand(session) {
  if (session.startupError) {
    throw new AgentCommandError(
      session.startupError.code,
      session.startupError.message,
    );
  }
  persistSettings(session, { firstRunSeen: true });
  emitCurrentState(session);
  return { firstRunSeen: true };
}

/**
 * Команда `setLanguage`: сохранить язык интерфейса трея/установщика в
 * `desktop.json` (`auto` — как в Windows, `en`/`ru` — принудительно). Сервер
 * не перезапускается и state-событие не эмитится: поля состояния не меняются,
 * трей обновляет язык по ответу/getSettings. `persistSettings` пишет файл
 * атомарно и пересчитывает effective-пути, не трогая запущенный сервер.
 */
function setLanguageCommand(session, rawLanguage) {
  if (session.startupError) {
    throw new AgentCommandError(
      session.startupError.code,
      session.startupError.message,
    );
  }
  let language;
  try {
    language = validateLanguageSetting(rawLanguage);
  } catch (error) {
    const info = errorInfo(error);
    throw new AgentCommandError('invalid_language', info.message);
  }
  if ((session.settings?.language ?? 'auto') !== language) {
    persistSettings(session, { language });
  }
  return { ...settingsPayload(session), state: session.state };
}

function credentialsCommand(session) {
  const dataDir = session.effective?.dataDir;
  if (!dataDir) {
    throw new AgentCommandError(
      'no_credentials',
      'каталог данных не определён',
    );
  }
  const file = path.join(dataDir, INITIAL_ADMIN_FILE);
  let raw;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new AgentCommandError(
      'no_credentials',
      'файл данных первого входа не найден',
    );
  }
  const credentials = parseInitialAdminCredentials(raw);
  if (!credentials) {
    throw new AgentCommandError(
      'no_credentials',
      'файл данных первого входа не удалось разобрать',
    );
  }
  return {
    username: credentials.username,
    password: credentials.password,
    created: credentials.created ?? null,
  };
}

function logTailCommand(session, rawLines) {
  let lines = AGENT_LOG_TAIL_DEFAULT;
  if (rawLines !== undefined) {
    if (
      !Number.isInteger(rawLines) ||
      rawLines < 1 ||
      rawLines > AGENT_LOG_TAIL_MAX
    ) {
      throw new AgentCommandError(
        'bad_request',
        `lines должен быть целым 1..${AGENT_LOG_TAIL_MAX}`,
      );
    }
    lines = rawLines;
  }
  const dataDir = session.effective?.dataDir;
  const file = dataDir ? path.join(dataDir, 'logs', SERVER_LOG_FILE) : '';
  const exists = Boolean(file) && existsSync(file);
  let text = file ? readLogTail(file, lines) : '';
  if (text !== '') {
    const secrets = [];
    try {
      const credentials = parseInitialAdminCredentials(
        readFileSync(path.join(dataDir, INITIAL_ADMIN_FILE), 'utf8'),
      );
      if (credentials?.password) secrets.push(credentials.password);
    } catch {
      /* файла кредов нет — редактировать нечего */
    }
    if (secrets.length > 0) text = redactSecrets(text, secrets);
  }
  return {
    path: file,
    lines: text === '' ? 0 : text.split('\n').length,
    text,
    exists,
  };
}

function openCommand(session, rawTarget) {
  const target = rawTarget === undefined ? 'app' : rawTarget;
  if (target !== 'app' && target !== 'connect') {
    throw new AgentCommandError(
      'bad_request',
      'target должен быть "app" или "connect"',
    );
  }
  const server = session.server;
  if (!server || server.tracker.exited) {
    throw new AgentCommandError('server_not_running', 'сервер не запущен');
  }
  const urls = urlsFor(server.port);
  const url = buildBrowserUrl({
    primary: urls.url,
    openConnect: target === 'connect',
  });
  const { command, args } = browserCommand(session.platform, url);
  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', (error) => {
      logAgent(
        `не удалось открыть браузер (${command}): ${error instanceof Error ? error.message : String(error)}`,
      );
    });
    child.unref();
  } catch (error) {
    throw new AgentCommandError(
      'open_failed',
      `не удалось открыть браузер: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { url };
}

async function quitCommand(session) {
  session.quitRequested = true;
  let payload;
  try {
    payload = await stopServer(session);
  } catch (error) {
    // Сервер уже не остановить штатно: quit всё равно завершает агента, но
    // трей должен увидеть причину в ответе/состоянии.
    const info = errorInfo(error);
    throw new AgentCommandError(info.code, info.message);
  }
  return { state: payload.state };
}

/**
 * Команда `backup`: согласованный архив data-dir. При работающем сервере
 * останавливает его, создаёт/проверяет архив (desktop-ops.createBackup) и
 * возвращает сервер; при остановленном — не запускает. Ошибка бэкапа
 * возвращает сервер в прежнее состояние.
 */
async function backupCommand(session) {
  assertAgentReady(session);
  const dataDir = session.effective?.dataDir ?? '';
  const backupDir = session.effective?.backupDir ?? '';
  if (!dataDir || !backupDir) {
    throw new AgentCommandError(
      'config_error',
      'каталоги данных и бэкапов не определены',
    );
  }
  const wasRunning = Boolean(session.server && !session.server.tracker.exited);
  const portHint =
    session.server?.port ?? session.lastPort ?? session.settings?.port ?? 0;
  beginOperation(session, 'backup', 'preflight', {
    dataDir,
    backupDir,
    wasRunning,
  });
  let stoppedForBackup = false;
  let restartTried = false;
  let backupPath = null;
  try {
    if (wasRunning) {
      emitOperation(session, 'backup', 'stopping', {
        message: 'Останавливаю сервер',
      });
      await stopServer(session);
      stoppedForBackup = true;
      emitOperation(session, 'backup', 'stopped', {
        message: 'Сервер остановлен',
      });
    }
    emitOperation(session, 'backup', 'archiving', {
      message: 'Создаю архив данных',
    });
    const archive = await createBackup({
      appDir: session.appDir,
      dataDir,
      backupDir,
      platform: session.platform,
      env: session.env,
      nodePath: process.execPath,
    });
    backupPath = archive.path;
    if (wasRunning) {
      emitOperation(session, 'backup', 'starting', {
        message: 'Возвращаю сервер',
      });
      restartTried = true;
      await startServer(session);
    }
    const stateUpdate = recordBackupState(session, { portHint });
    if (!stateUpdate.updated) {
      logAgent(
        `бэкап готов, но launcher.json не обновлён: ${stateUpdate.warning}`,
      );
    }
    const restarted = wasRunning && Boolean(session.server);
    emitOperation(session, 'backup', 'done', {
      path: archive.path,
      restarted,
      state: session.state,
    });
    return { path: archive.path, restarted, state: session.state };
  } catch (error) {
    const info = errorInfo(error);
    let message = info.message;
    const code = info.code;
    if (backupPath) {
      message = `Бэкап создан (${backupPath}), но операция завершилась ошибкой: ${message}`;
    }
    if (wasRunning && stoppedForBackup && !session.server && !restartTried) {
      emitOperation(session, 'backup', 'starting', {
        message: 'Возвращаю сервер после ошибки',
      });
      try {
        await startServer(session);
      } catch (restartError) {
        const restartInfo = errorInfo(restartError);
        message = `${message}; сервер не удалось вернуть: ${restartInfo.message}`;
      }
    }
    emitOperation(session, 'backup', 'failed', {
      code,
      message,
      ...(backupPath ? { path: backupPath } : {}),
    });
    throw new AgentCommandError(code, message);
  } finally {
    session.operation = null;
  }
}

/**
 * Команда `restore`: остановить сервер (если работал), восстановить data-dir
 * из архива через `restoreBackup` (старый каталог остаётся в
 * `.before-restore-*`), вернуть сервер. При ошибке restore старые данные и
 * сервер возвращаются; при ошибке старта после restore данные уже
 * восстановлены, сервер остаётся в error.
 */
async function restoreCommand(session, rawPath) {
  assertAgentReady(session);
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new AgentCommandError(
      'bad_request',
      'path обязателен: путь к архиву .tar.gz',
    );
  }
  const archivePath = rawPath.trim();
  const dataDir = session.effective?.dataDir ?? '';
  if (!dataDir) {
    throw new AgentCommandError('config_error', 'каталог данных не определён');
  }
  const wasRunning = Boolean(session.server && !session.server.tracker.exited);
  const portHint =
    session.server?.port ?? session.lastPort ?? session.settings?.port ?? 0;
  beginOperation(session, 'restore', 'preflight', {
    path: archivePath,
    wasRunning,
  });
  let stoppedForRestore = false;
  let restartTried = false;
  let restored = null;
  try {
    if (wasRunning) {
      emitOperation(session, 'restore', 'stopping', {
        message: 'Останавливаю сервер',
      });
      await stopServer(session);
      stoppedForRestore = true;
      emitOperation(session, 'restore', 'stopped', {
        message: 'Сервер остановлен',
      });
    }
    emitOperation(session, 'restore', 'restoring', {
      path: archivePath,
      message: 'Восстанавливаю данные из архива',
    });
    restored = await restoreData({ archivePath, dataDir });
    if (wasRunning) {
      emitOperation(session, 'restore', 'starting', {
        message: 'Возвращаю сервер',
      });
      restartTried = true;
      await startServer(session);
    }
    const stateUpdate = recordBackupState(session, { portHint });
    if (!stateUpdate.updated) {
      logAgent(
        `восстановление готово, но launcher.json не обновлён: ${stateUpdate.warning}`,
      );
    }
    const restarted = wasRunning && Boolean(session.server);
    const result = {
      path: restored.archivePath,
      beforeRestore: restored.beforeRestore ?? null,
      restarted,
      state: session.state,
    };
    emitOperation(session, 'restore', 'done', result);
    return result;
  } catch (error) {
    const info = errorInfo(error);
    let message = info.message;
    const code = info.code;
    if (restored) {
      message = `Данные восстановлены (${restored.archivePath}), но сервер не запустился: ${message}`;
    }
    if (
      !restored &&
      stoppedForRestore &&
      wasRunning &&
      !session.server &&
      !restartTried
    ) {
      emitOperation(session, 'restore', 'starting', {
        message: 'Возвращаю сервер после ошибки восстановления',
      });
      try {
        await startServer(session);
      } catch (restartError) {
        const restartInfo = errorInfo(restartError);
        message = `${message}; сервер не удалось вернуть: ${restartInfo.message}`;
      }
    }
    emitOperation(session, 'restore', 'failed', {
      code,
      message,
      path: archivePath,
    });
    throw new AgentCommandError(code, message);
  } finally {
    session.operation = null;
    if (session.server) emitCurrentState(session);
  }
}

/**
 * Команда `moveData`: транзакционный перенос data-dir + backup-dir на новый
 * локальный каталог (desktop-ops.moveData). Серверными callback-ами служат
 * stopServer/startServer агента; startServer перечитывает desktop.json, т.к.
 * модуль сам переключает/откатывает настройки. Фазы журнала транслируются в
 * `event:"operation"`; `rolled_back`/`rollback_failed`/`cleanup_pending`
 * нормализуются к фазам протокола.
 */
async function moveDataCommand(session, rawPath) {
  assertAgentReady(session);
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new AgentCommandError(
      'invalid_path',
      'не передан новый каталог данных (path)',
    );
  }
  const targetDataDir = rawPath.trim();
  const wasRunning = Boolean(session.server && !session.server.tracker.exited);
  const phaseAliases = {
    backup: 'backing_up',
    rolled_back: 'rollback',
    rollback_failed: 'failed',
    cleanup_pending: 'done',
  };
  let lastPhase = null;
  session.operation = { operation: 'moveData', phase: 'preflight' };
  const onPhase = (phase, details = {}) => {
    const mapped = phaseAliases[phase] ?? phase;
    const extra = { ...details };
    if (phase === 'rolled_back') extra.result = 'rolled_back';
    if (phase === 'rollback_failed') {
      extra.result = 'rollback_failed';
      extra.code = extra.code ?? 'rollback_failed';
      extra.rollback = true;
    }
    if (phase === 'cleanup_pending') {
      extra.result = 'cleanup_pending';
      extra.cleanupPending = true;
    }
    lastPhase = mapped;
    emitOperation(session, 'moveData', mapped, extra);
  };
  try {
    const result = await moveData({
      appDir: session.appDir,
      platform: session.platform,
      env: session.env,
      homedir: session.homedir,
      settingsFile: session.settingsFile,
      desktopDir: session.desktopDir,
      targetDataDir,
      version: session.version,
      server: {
        wasRunning,
        stopServer: async () => {
          await stopServer(session);
        },
        startServer: async () => {
          reloadSessionPaths(session);
          return await startServer(session);
        },
      },
      onPhase,
    });
    reloadSessionPaths(session);
    const cleanupPending = result.cleanupPending === true;
    return {
      dataDir: result.dataDir,
      backupDir: result.backupDir,
      effectiveDataDir: session.effective.dataDir,
      effectiveBackupDir: session.effective.backupDir,
      previousDataDir: result.previousDataDir,
      previousBackupDir: result.previousBackupDir,
      restarted: result.restarted === true,
      state: session.state,
      cleanupPending,
      ...(cleanupPending
        ? { remainingOldPaths: result.remainingOldPaths ?? [] }
        : {}),
      ...(result.preBackupPath ? { preBackupPath: result.preBackupPath } : {}),
      ...(result.journalFile ? { journalFile: result.journalFile } : {}),
    };
  } catch (error) {
    const info = errorInfo(error);
    try {
      reloadSessionPaths(session);
    } catch (reloadError) {
      logAgent(
        `не удалось перечитать настройки после ошибки переноса: ${errorInfo(reloadError).message}`,
      );
    }
    const cause = info.details?.causeCode;
    const message =
      cause && !String(info.message).includes(String(cause))
        ? `${info.message} (${cause})`
        : info.message;
    // Терминальный rollback/rollback_failed уже сообщён модулем (rollback
    // нормализован в rollback/failed); не дублируем failed после отката.
    if (lastPhase !== 'failed' && lastPhase !== 'rollback') {
      emitOperation(session, 'moveData', 'failed', {
        code: info.code,
        message,
      });
    }
    throw new AgentCommandError(info.code, message);
  } finally {
    session.operation = null;
    if (session.server) emitCurrentState(session);
  }
}

async function dispatch(session, command) {
  switch (command.cmd) {
    case 'status':
      return statePayload(session);
    case 'start':
      return await startServer(session);
    case 'stop':
      return await stopServer(session);
    case 'restart':
      return await restartServer(session);
    case 'getSettings':
      return settingsPayload(session);
    case 'setPort':
      return await setPortCommand(session, command.port);
    case 'setFirstRunSeen':
      return setFirstRunSeenCommand(session);
    case 'setLanguage':
      return setLanguageCommand(session, command.language);
    case 'credentials':
      return credentialsCommand(session);
    case 'logTail':
      return logTailCommand(session, command.lines);
    case 'open':
      return openCommand(session, command.target);
    case 'backup':
      return await backupCommand(session);
    case 'restore':
      return await restoreCommand(session, command.path);
    case 'moveData':
      return await moveDataCommand(session, command.path);
    case 'quit':
      return await quitCommand(session);
    default:
      throw new AgentCommandError(
        'unknown_command',
        `неизвестная команда: ${command.cmd}`,
      );
  }
}

async function finish(session, code = 0) {
  session.closing = true;
  cancelHealth(session);
  try {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1000);
      timer.unref?.();
      try {
        session.stdout.write('', () => {
          clearTimeout(timer);
          resolve();
        });
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  } catch {
    /* вывод уже закрыт */
  }
  process.exit(code);
}

async function shutdownFromParent(session, reason) {
  if (session.quitting || session.closing) return;
  session.quitting = true;
  logAgent(`завершение агента: ${reason}`);
  cancelHealth(session);
  // Даём текущей команде шанс завершиться, но не ждём её дольше 5 секунд:
  // если сервер уже запущен, его IPC-канал закроется с выходом агента и
  // сервер погасится сам (disconnect в start.js/start.mjs).
  await Promise.race([session.queue, sleep(5000)]);
  try {
    if (session.server) await stopServer(session);
  } catch (error) {
    logAgent(`ошибка остановки при выходе: ${errorInfo(error).message}`);
  }
  await finish(session, 0);
}

async function handleLine(session, line) {
  if (session.quitting || session.closing) return;
  let command;
  try {
    command = parseCommandLine(line);
  } catch (error) {
    const info = errorInfo(error);
    const id = error instanceof ProtocolError ? error.id : null;
    sendLine(session, formatError(id, info.code, info.message));
    return;
  }
  if (!command) return;
  try {
    const result = await dispatch(session, command);
    sendLine(session, formatSuccess(command.id, result));
  } catch (error) {
    const info = errorInfo(error);
    sendLine(session, formatError(command.id, info.code, info.message));
  }
  if (session.quitRequested) {
    await finish(session, 0);
  }
}

function createSession() {
  const launcherDir = path.dirname(fileURLToPath(import.meta.url));
  const layout = resolveAppLayout({ launcherDir, exists: existsSync });
  const appDir = layout.appDir;
  try {
    process.chdir(appDir);
  } catch {
    /* работаем из текущего каталога */
  }
  let version = null;
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(appDir, 'package.json'), 'utf8'),
    );
    if (typeof pkg?.version === 'string') version = pkg.version;
  } catch {
    /* версия останется null */
  }
  return {
    appDir,
    launcherDir,
    layout,
    version,
    platform: process.platform,
    env: process.env,
    homedir: os.homedir(),
    settingsFile: '',
    desktopDir: '',
    moveJournalFile: '',
    settings: defaultDesktopSettings(),
    effective: {
      dataDir: '',
      backupDir: '',
      dataDirSource: 'unknown',
      backupDirSource: 'unknown',
    },
    startupError: null,
    state: 'stopped',
    server: null,
    error: null,
    degraded: null,
    operation: null,
    lastPort: 0,
    lastStateSignature: null,
    healthTimer: null,
    healthToken: 0,
    queue: Promise.resolve(),
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    quitRequested: false,
    quitting: false,
    closing: false,
    closed: false,
  };
}

function loadSessionSettings(session) {
  const paths = resolveDesktopPaths({
    platform: session.platform,
    env: session.env,
    homedir: session.homedir,
  });
  session.desktopDir = paths.desktopDir;
  session.settingsFile = paths.settingsFile;
  session.moveJournalFile = paths.moveJournalFile;
  try {
    const loaded = readDesktopSettings({
      file: paths.settingsFile,
      platform: session.platform,
      env: session.env,
      homedir: session.homedir,
    });
    session.settings = loaded.settings;
    if (loaded.movedTo) {
      logAgent(`повреждённый desktop.json переименован: ${loaded.movedTo}`);
    }
  } catch (error) {
    const info = errorInfo(error);
    session.settings = defaultDesktopSettings();
    session.startupError = {
      code: info.code === 'internal_error' ? 'config_error' : info.code,
      message: info.message,
    };
    return;
  }
  try {
    refreshEffective(session);
  } catch (error) {
    const info = errorInfo(error);
    session.startupError = {
      code: info.code === 'internal_error' ? 'invalid_path' : info.code,
      message: info.message,
    };
    session.effective = {
      dataDir:
        session.settings.effectiveDataDir || session.settings.dataDir || '',
      backupDir:
        session.settings.effectiveBackupDir || session.settings.backupDir || '',
      dataDirSource: 'unknown',
      backupDirSource: 'unknown',
    };
  }
}

function startProtocolLoop(session) {
  session.stdin.setEncoding('utf8');
  const splitter = createLineSplitter((line) => {
    if (session.quitting || session.closing) return;
    session.queue = session.queue
      .then(() => handleLine(session, line))
      .catch((error) => {
        logAgent(`очередь команд: ${errorInfo(error).message}`);
      });
  });
  session.stdin.on('data', (chunk) => {
    if (!session.quitting && !session.closing) splitter.push(chunk);
  });
  session.stdin.on('end', () => {
    try {
      splitter.flush();
    } catch {
      /* неполная строка при обрыве */
    }
    void shutdownFromParent(session, 'stdin_end');
  });
  session.stdin.on('error', () => {
    void shutdownFromParent(session, 'stdin_error');
  });
  session.stdout.on('error', () => {
    session.closed = true;
    void shutdownFromParent(session, 'stdout_error');
  });
  process.on('SIGINT', () => {
    void shutdownFromParent(session, 'SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdownFromParent(session, 'SIGTERM');
  });
  process.on('uncaughtException', (error) => {
    logAgent(
      `необработанная ошибка: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
  });
  process.on('unhandledRejection', (error) => {
    logAgent(
      `необработанный rejection: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    );
  });
}

/**
 * Завершить/откатить прерванный перенос данных до запуска сервера
 * (`data-move.json`, этап 9). При `rolled_back`/`completed`/`cleanup_pending`
 * перечитывает desktop.json и сообщает трею событием operation; при
 * повреждённом журнале или `rollback_failed` — выставляет startupError, чтобы
 * сервер не стартовал на непроверенных путях.
 */
async function recoverInterruptedMoveOnStartup(session) {
  if (session.startupError) return;
  let result;
  try {
    result = await recoverInterruptedMove({
      appDir: session.appDir,
      platform: session.platform,
      env: session.env,
      homedir: session.homedir,
      settingsFile: session.settingsFile,
      desktopDir: session.desktopDir,
      moveJournalFile: session.moveJournalFile,
      version: session.version,
    });
  } catch (error) {
    const info = errorInfo(error);
    const code = info.code === 'internal_error' ? 'rollback_failed' : info.code;
    session.startupError = { code, message: info.message };
    logAgent(`восстановление прерванного переноса: ${info.message}`);
    sendLine(
      session,
      formatEvent('operation', {
        operation: 'moveData',
        phase: 'failed',
        code,
        message: info.message,
        recovery: true,
      }),
    );
    return;
  }
  if (result.action === 'none') {
    if (result.journalCorrupt || result.error) {
      const code = result.error?.code ?? 'move_failed';
      const message =
        result.message ??
        result.error?.message ??
        'журнал переноса данных повреждён';
      session.startupError = { code, message };
      logAgent(`восстановление прерванного переноса: ${message}`);
      sendLine(
        session,
        formatEvent('operation', {
          operation: 'moveData',
          phase: 'failed',
          code,
          message,
          recovery: true,
        }),
      );
    }
    return;
  }
  try {
    reloadSessionPaths(session);
  } catch (error) {
    const info = errorInfo(error);
    session.startupError = { code: info.code, message: info.message };
    logAgent(`восстановление прерванного переноса: ${info.message}`);
    sendLine(
      session,
      formatEvent('operation', {
        operation: 'moveData',
        phase: 'failed',
        code: info.code,
        message: info.message,
        recovery: true,
      }),
    );
    return;
  }
  const details = {
    recovery: true,
    action: result.action,
    activeDataDir: result.activeDataDir,
    activeBackupDir: result.activeBackupDir,
    wasRunning: result.wasRunning === true,
    cleanupPending: result.cleanupPending === true,
  };
  if (
    Array.isArray(result.remainingOldPaths) &&
    result.remainingOldPaths.length > 0
  ) {
    details.remainingOldPaths = result.remainingOldPaths;
  }
  logAgent(
    `восстановление прерванного переноса: ${result.action}` +
      (details.remainingOldPaths
        ? `; осталось удалить: ${details.remainingOldPaths.join(', ')}`
        : ''),
  );
  if (result.action === 'rolled_back') {
    sendLine(
      session,
      formatEvent('operation', {
        operation: 'moveData',
        phase: 'rollback',
        ...details,
        message: 'Прерванный перенос отменён, активны прежние пути',
      }),
    );
  } else {
    sendLine(
      session,
      formatEvent('operation', {
        operation: 'moveData',
        phase: 'done',
        ...details,
        message: 'Прерванный перенос завершён',
      }),
    );
  }
}

/**
 * Точка входа режима `--desktop-agent`. Не возвращает управление до выхода
 * процесса (quit/EOF/сигнал); stdout — только NDJSON, диагностика — в stderr.
 */
export async function runDesktopAgent() {
  const session = createSession();
  loadSessionSettings(session);

  sendLine(
    session,
    formatEvent('hello', {
      agent: 'dcs-desktop',
      version: session.version,
      pid: process.pid,
    }),
  );
  if (session.startupError) {
    setState(session, 'error', {
      code: session.startupError.code,
      message: session.startupError.message,
      port: 0,
    });
  } else {
    setState(session, 'stopped');
  }
  // Восстановление прерванного переноса — до старта сервера и до обработки
  // команд; трей уже получил hello/state и может слать start, он подождёт.
  await recoverInterruptedMoveOnStartup(session);
  if (session.startupError) {
    setState(session, 'error', {
      code: session.startupError.code,
      message: session.startupError.message,
      port: 0,
    });
  } else {
    emitCurrentState(session);
  }
  startProtocolLoop(session);
  // Ждём завершения через finish()/shutdownFromParent().
  await new Promise(() => {});
}
