import { EventEmitter } from 'node:events';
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
 * ─── LANDMARK: LAUNCHER GRACEFUL STOP ──────────────────────────────────────
 * Штатная остановка сервера на Windows идёт командой `{type:'shutdown'}` по
 * Node IPC, а не `child.kill('SIGTERM')`; сигнал и принудительный kill —
 * только fallback, причём принудительный пишется в журнал событием
 * `shutdown.fallback`. Процессный тест проверяет проводку до фейкового сервера,
 * прямой — обе ветки fallback (POSIX SIGTERM и Windows SIGKILL).
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

interface FakeChild extends EventEmitter {
  connected: boolean;
  pid: number;
  sent: unknown[];
  kills: string[];
  send(message: unknown): void;
  kill(signal?: string): boolean;
}

interface FakeTracker {
  exitPromise: Promise<{ code: number | null; signal: string | null }>;
  exited: boolean;
  stopPromise: Promise<unknown> | null;
  exitInfo: { code: number | null; signal: string | null } | null;
  settle(code: number | null, signal?: string | null): void;
}

function makeFakeChild({
  ignoreIpc = false,
  ignoreSignal = false,
}: { ignoreIpc?: boolean; ignoreSignal?: boolean } = {}): {
  child: FakeChild;
  tracker: FakeTracker;
} {
  const child = new EventEmitter() as FakeChild;
  child.connected = true;
  child.pid = 4242;
  child.sent = [];
  child.kills = [];
  let resolveExit!: (info: {
    code: number | null;
    signal: string | null;
  }) => void;
  const exitPromise = new Promise<{
    code: number | null;
    signal: string | null;
  }>((resolve) => {
    resolveExit = resolve;
  });
  const tracker: FakeTracker = {
    exitPromise,
    exited: false,
    stopPromise: null,
    exitInfo: null,
    settle(code, signal = null) {
      if (tracker.exited) return;
      tracker.exited = true;
      tracker.exitInfo = { code, signal };
      resolveExit(tracker.exitInfo);
    },
  };
  child.send = (message: unknown) => {
    child.sent.push(message);
    if (!ignoreIpc) setImmediate(() => tracker.settle(0));
  };
  child.kill = (signal = 'SIGTERM') => {
    child.kills.push(signal);
    if (signal === 'SIGKILL') {
      setImmediate(() => tracker.settle(null, 'SIGKILL'));
    } else if (!ignoreSignal) {
      setImmediate(() => tracker.settle(0));
    }
    return true;
  };
  return { child, tracker };
}

function fallbackEvents(logFile: string): string[] {
  if (!fs.existsSync(logFile)) return [];
  return fs
    .readFileSync(logFile, 'utf8')
    .split('\n')
    .filter((line) => line.includes('shutdown.fallback'));
}

describe('stopChild: штатная остановка и fallback', () => {
  it('IPC: шлёт shutdown один раз, ждёт выхода и не трогает kill', async () => {
    const logFile = path.join(tempDir(), 'server.log');
    fs.writeFileSync(logFile, '');
    const { child, tracker } = makeFakeChild();
    const result = await launcher.stopChild(child, tracker, {
      graceMs: 200,
      fallbackMs: 20,
      killMs: 20,
      logFile,
    });

    expect(result).toEqual({ method: 'ipc', exited: true });
    expect(child.sent).toEqual([{ type: 'shutdown' }]);
    expect(child.kills).toEqual([]);
    expect(fallbackEvents(logFile)).toEqual([]);
  });

  it('повторный вызов возвращает ту же остановку и не дублирует shutdown', async () => {
    const { child, tracker } = makeFakeChild();
    const first = launcher.stopChild(child, tracker, {
      graceMs: 200,
      fallbackMs: 20,
      killMs: 20,
    });
    const second = launcher.stopChild(child, tracker, {
      graceMs: 200,
      fallbackMs: 20,
      killMs: 20,
    });
    expect(second).toBe(first);
    await expect(first).resolves.toEqual({ method: 'ipc', exited: true });
    expect(child.sent).toHaveLength(1);
  });

  it('Windows без ответа IPC: принудительный kill и событие в журнале', async () => {
    const logFile = path.join(tempDir(), 'server.log');
    fs.writeFileSync(logFile, '');
    const { child, tracker } = makeFakeChild({ ignoreIpc: true });
    const result = await launcher.stopChild(child, tracker, {
      graceMs: 20,
      fallbackMs: 20,
      killMs: 200,
      logFile,
      platform: 'win32',
    });

    expect(result).toEqual({ method: 'forced', exited: true });
    expect(child.kills).toEqual(['SIGKILL']);
    const events = fallbackEvents(logFile);
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0])).toMatchObject({
      event: 'shutdown.fallback',
      method: 'forced',
      pid: 4242,
    });
  });

  it('POSIX: старый сервер без IPC останавливается SIGTERM как fallback', async () => {
    const logFile = path.join(tempDir(), 'server.log');
    fs.writeFileSync(logFile, '');
    const { child, tracker } = makeFakeChild({ ignoreIpc: true });
    const result = await launcher.stopChild(child, tracker, {
      graceMs: 20,
      fallbackMs: 200,
      killMs: 20,
      logFile,
      platform: 'linux',
    });

    expect(result).toEqual({ method: 'signal', exited: true });
    expect(child.kills).toEqual(['SIGTERM']);
    expect(JSON.parse(fallbackEvents(logFile)[0])).toMatchObject({
      event: 'shutdown.fallback',
      method: 'signal',
    });
  });

  it('POSIX: игнор IPC и сигнала доводит до SIGKILL с записью fallback', async () => {
    const logFile = path.join(tempDir(), 'server.log');
    fs.writeFileSync(logFile, '');
    const { child, tracker } = makeFakeChild({
      ignoreIpc: true,
      ignoreSignal: true,
    });
    const result = await launcher.stopChild(child, tracker, {
      graceMs: 20,
      fallbackMs: 20,
      killMs: 200,
      logFile,
      platform: 'linux',
    });

    expect(result).toEqual({ method: 'forced', exited: true });
    expect(child.kills).toEqual(['SIGTERM', 'SIGKILL']);
    expect(JSON.parse(fallbackEvents(logFile)[0])).toMatchObject({
      event: 'shutdown.fallback',
      method: 'forced',
    });
  });
});

describe('launcher --headless: остановка через IPC', () => {
  it('SIGTERM лаунчеру даёт shutdown.start/done, exit 0 и свободный порт', async () => {
    const { launcher: launcherPath } = makeFakeApp();
    const dataDir = tempDir('dcs stop-ipc-');
    const port = await freePort();
    const stopOut = path.join(tempDir(), 'stop.log');
    const env = baseEnv({ FAKE_PASSWORD, FAKE_STOP_OUT: stopOut });
    const proc = startLauncher(
      launcherPath,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      { env },
    );
    try {
      await waitForHealth(port, 200);
      await waitForOutput(proc, 'Digital Character Sheets запущен');

      proc.child.kill('SIGTERM');
      const result = await proc.wait();
      expect(result.status).toBe(0);
      expect(fs.readFileSync(stopOut, 'utf8').trim()).toBe('ipc');
      await waitUntil(async () => !(await portBusy(port)), 'port free');

      const log = fs.readFileSync(
        path.join(dataDir, 'logs', 'server.log'),
        'utf8',
      );
      expect(log).toContain('"event":"shutdown.start"');
      expect(log).toContain('"event":"shutdown.done"');
      expect(log).not.toContain('shutdown.fallback');
    } finally {
      stopQuietly(proc.child);
    }
  });
});
