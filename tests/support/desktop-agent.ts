import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  baseEnv,
  collectOutput,
  FAKE_PASSWORD,
  fakeBrowser,
  freePort,
  makeFakeApp,
  tempDir,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT TEST CLIENT ───────────────────────────────────
 * Запускает `launcher.mjs --desktop-agent` как процесс, собирает NDJSON из
 * stdout и даёт тестам отправлять команды, ждать ответы/события состояния.
 * Ошибки протокола и таймауты возвращаются тесту, а не теряются в буфере.
 */

export interface AgentMessage {
  protocol?: number;
  event?: string;
  state?: string;
  id?: number | string;
  ok?: boolean;
  code?: string;
  error?: { code?: string; message?: string };
  [key: string]: unknown;
}

export interface AgentRunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface AgentProc {
  child: ChildProcess;
  messages: AgentMessage[];
  events: AgentMessage[];
  stderr(): string;
  stdout(): string;
  send(
    cmd: string,
    fields?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<AgentMessage>;
  sendRaw(line: string, timeoutMs?: number): Promise<AgentMessage>;
  write(line: string): void;
  latestState(): AgentMessage | null;
  waitForState(
    predicate: (state: AgentMessage) => boolean,
    timeoutMs?: number,
  ): Promise<AgentMessage>;
  waitForEvent(
    predicate: (event: AgentMessage) => boolean,
    timeoutMs?: number,
  ): Promise<AgentMessage>;
  waitExit(timeoutMs?: number): Promise<AgentRunResult>;
  close(): Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export function startDesktopAgent(
  appDir: string,
  env: NodeJS.ProcessEnv,
): AgentProc {
  const child = spawn(
    process.execPath,
    [path.join(appDir, 'launcher.mjs'), '--desktop-agent'],
    {
      cwd: appDir,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    },
  );
  const output = collectOutput(child);
  const messages: AgentMessage[] = [];
  const events: AgentMessage[] = [];
  const waiters: Array<{
    predicate: (message: AgentMessage) => boolean;
    resolve: (message: AgentMessage) => void;
  }> = [];
  const pending = new Map<
    string,
    { resolve: (message: AgentMessage) => void; reject: (error: Error) => void }
  >();
  let buffer = '';
  let nextId = 1;
  let exitInfo: AgentRunResult | null = null;
  const exitPromise = new Promise<AgentRunResult>((resolve) => {
    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      resolve(exitInfo);
    });
  });
  const notify = (message: AgentMessage) => {
    messages.push(message);
    if (message.event) events.push(message);
    if (message.id !== undefined && message.ok !== undefined) {
      const key = String(message.id);
      const waiter = pending.get(key);
      if (waiter) {
        pending.delete(key);
        waiter.resolve(message);
      }
    }
    for (const waiter of [...waiters]) {
      if (waiter.predicate(message)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
    }
  };
  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line !== '') {
        try {
          notify(JSON.parse(line) as AgentMessage);
        } catch {
          /* не-JSON в stdout — тест увидит по отсутствию ответа */
        }
      }
      index = buffer.indexOf('\n');
    }
  });

  const waitFor = (
    predicate: (message: AgentMessage) => boolean,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    label = 'agent message',
  ): Promise<AgentMessage> => {
    const existing = messages.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.findIndex((item) => item.resolve === wrapped);
        if (index !== -1) waiters.splice(index, 1);
        reject(
          new Error(
            `timeout waiting ${label}; messages=${JSON.stringify(messages)} stderr=${output.stderr()}`,
          ),
        );
      }, timeoutMs);
      const wrapped = (message: AgentMessage) => {
        clearTimeout(timer);
        resolve(message);
      };
      waiters.push({ predicate, resolve: wrapped });
    });
  };

  const sendRaw = async (line: string, timeoutMs = DEFAULT_TIMEOUT_MS) => {
    const idMatch = /"id":(\d+)/.exec(line);
    const key = idMatch ? idMatch[1] : null;
    const response = new Promise<AgentMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (key) pending.delete(key);
        reject(
          new Error(
            `timeout waiting response id=${key}; stderr=${output.stderr()}`,
          ),
        );
      }, timeoutMs);
      const wrapped = (message: AgentMessage) => {
        clearTimeout(timer);
        resolve(message);
      };
      if (key) pending.set(key, { resolve: wrapped, reject });
    });
    child.stdin?.write(`${line}\n`);
    return response;
  };

  return {
    child,
    messages,
    events,
    stderr: output.stderr,
    stdout: output.stdout,
    send: (cmd, fields = {}, timeoutMs = DEFAULT_TIMEOUT_MS) => {
      const id = nextId;
      nextId += 1;
      return sendRaw(
        JSON.stringify({ id, cmd, protocol: 1, ...fields }),
        timeoutMs,
      );
    },
    sendRaw,
    write: (line) => {
      child.stdin?.write(`${line}\n`);
    },
    latestState: () => {
      for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index].event === 'state') return events[index];
      }
      return null;
    },
    waitForState: (predicate, timeoutMs = DEFAULT_TIMEOUT_MS) =>
      waitFor(
        (message) => message.event === 'state' && predicate(message),
        timeoutMs,
        'state',
      ),
    waitForEvent: (predicate, timeoutMs = DEFAULT_TIMEOUT_MS) =>
      waitFor(predicate, timeoutMs, 'event'),
    waitExit: (timeoutMs = DEFAULT_TIMEOUT_MS) => {
      if (exitInfo) return Promise.resolve(exitInfo);
      return Promise.race([
        exitPromise,
        new Promise<AgentRunResult>((_, reject) => {
          setTimeout(
            () =>
              reject(
                new Error(
                  `timeout waiting agent exit; stderr=${output.stderr()}`,
                ),
              ),
            timeoutMs,
          ).unref?.();
        }),
      ]);
    },
    close: async () => {
      if (exitInfo) return;
      try {
        child.stdin?.end();
      } catch {
        /* закрыт */
      }
      const finished = await Promise.race([
        exitPromise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (!finished) {
        try {
          child.kill('SIGKILL');
        } catch {
          /* уже завершился */
        }
        await exitPromise;
      }
    },
  };
}

export interface DesktopAgentSetup {
  root: string;
  appDir: string;
  agent: AgentProc;
  env: NodeJS.ProcessEnv;
  dataDir: string;
  settingsFile: string;
  stopOut: string;
  marker: string;
  browser: ReturnType<typeof fakeBrowser>;
}

/**
 * Фейковое приложение + изолированные HOME/XDG-каталоги + запущенный агент.
 * Окружение чистится `cleanupLauncherTemps` (afterAll в тесте).
 */
export async function setupDesktopAgent(
  extraEnv: Record<string, string | undefined> = {},
): Promise<DesktopAgentSetup> {
  const root = tempDir('dcs-agent-');
  const { appDir } = makeFakeApp();
  const home = path.join(root, 'home');
  const configRoot = path.join(root, 'config');
  const dataRoot = path.join(root, 'data');
  const dataDir = path.join(dataRoot, 'digital-charsheets', 'data');
  fs.mkdirSync(home, { recursive: true });
  // Авто-режим агента предпочитает сохранённый порт из launcher.json: даём
  // каждому тесту свой свободный порт, чтобы параллельные тесты не цепляли
  // серверы друг друга на 3000.
  const preferredPort = await freePort();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'launcher.json'),
    `${JSON.stringify({
      port: preferredPort,
      version: '9.9.9',
      updatedAt: new Date().toISOString(),
      backup: { launches: 0 },
    })}\n`,
  );
  const browser = fakeBrowser();
  const marker = path.join(root, 'starts.log');
  const stopOut = path.join(root, 'stop.log');
  const env = (browser?.env({
    HOME: home,
    XDG_CONFIG_HOME: configRoot,
    XDG_DATA_HOME: dataRoot,
    FAKE_PASSWORD,
    FAKE_MARKER: marker,
    FAKE_STOP_OUT: stopOut,
    ...extraEnv,
  }) ?? baseEnv({ HOME: home, ...extraEnv })) as NodeJS.ProcessEnv;
  const agent = startDesktopAgent(appDir, env);
  return {
    root,
    appDir,
    agent,
    env,
    dataDir,
    settingsFile: path.join(configRoot, 'digital-charsheets', 'desktop.json'),
    stopOut,
    marker,
    browser,
  };
}

/** Проверить, что файл существует и содержит/не содержит подстроки. */

export function fileText(file: string): string {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}
