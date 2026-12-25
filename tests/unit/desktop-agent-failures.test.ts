import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  setupDesktopAgent,
  startDesktopAgent,
} from '@tests/support/desktop-agent';
import {
  cleanupLauncherTemps,
  freePort,
  waitForHealth,
  waitUntil,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT FAILURES ──────────────────────────────────────
 * Ошибочные и переходные состояния агента: чужой data-dir, занятый/сменный
 * порт, падение сервера без авто-перезапуска, degraded по health 503 и по
 * недоступному health, неподдерживаемая версия desktop.json, ошибки
 * протокола. Фейковый сервер, временные каталоги.
 */

afterAll(cleanupLauncherTemps);

function occupyPort(): Promise<{
  port: number;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

describe('desktop agent: single-instance и порт', () => {
  it('второй агент на том же data-dir получает data_dir_busy и не поднимает сервер', async () => {
    const setup = await setupDesktopAgent();
    const second = startDesktopAgent(setup.appDir, setup.env);
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const first = await setup.agent.send('start');
      expect(first).toMatchObject({ ok: true, state: 'running' });
      const port = Number(first.port);
      await waitForHealth(port, 200);

      const busy = await second.send('start');
      expect(busy).toMatchObject({ ok: false });
      expect(busy.error?.code).toBe('data_dir_busy');
      const errorState = await second.waitForState(
        (s) => s.state === 'error' && s.code === 'data_dir_busy',
      );
      expect(errorState.state).toBe('error');
      // Первый сервер продолжает работать и не перезапускался.
      await waitForHealth(port, 200);
      expect(
        fs.readFileSync(setup.marker, 'utf8').split('\n').filter(Boolean),
      ).toHaveLength(1);

      await setup.agent.send('stop');
      await waitUntil(
        () => !fs.existsSync(path.join(setup.dataDir, '.instance.lock')),
        'lock released',
      );
      const restarted = await second.send('start');
      expect(restarted).toMatchObject({ ok: true, state: 'running' });
      await waitForHealth(Number(restarted.port), 200);
    } finally {
      await second.close();
      await setup.agent.close();
    }
  }, 40_000);

  it('setPort: занятый порт — ошибка без остановки, свободный — перезапуск на новом', async () => {
    const setup = await setupDesktopAgent();
    const busyPort = await occupyPort();
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const started = await setup.agent.send('start');
      const oldPort = Number(started.port);
      expect(started).toMatchObject({ ok: true, state: 'running' });
      await waitForHealth(oldPort, 200);

      const refused = await setup.agent.send('setPort', {
        port: busyPort.port,
      });
      expect(refused).toMatchObject({ ok: false });
      expect(refused.error?.code).toBe('port_busy');
      // Старый сервер жив и настройка не поменялась.
      await waitForHealth(oldPort, 200);
      expect((await setup.agent.send('getSettings')).portSetting).toBe(0);
      expect(setup.agent.latestState()).toMatchObject({
        state: 'running',
        port: oldPort,
      });

      const free = await freePort();
      const switched = await setup.agent.send('setPort', { port: free });
      expect(switched).toMatchObject({
        ok: true,
        state: 'running',
        port: free,
        portSetting: free,
        portMode: 'fixed',
      });
      await waitForHealth(free, 200);
      await waitUntil(async () => {
        const probe = net.connect({ port: oldPort, host: '127.0.0.1' });
        return new Promise<boolean>((resolve) => {
          probe.once('connect', () => {
            probe.destroy();
            resolve(false);
          });
          probe.once('error', () => resolve(true));
          probe.setTimeout(400, () => {
            probe.destroy();
            resolve(true);
          });
        });
      }, 'old port free');
      expect((await setup.agent.send('getSettings')).portSetting).toBe(free);
      expect(fs.readFileSync(setup.stopOut, 'utf8')).toContain('ipc');
    } finally {
      await busyPort.close();
      await setup.agent.close();
    }
  }, 40_000);

  it('auto→fixed на том же порту не перезапускает сервер; restart поднимает новый', async () => {
    const setup = await setupDesktopAgent();
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const started = await setup.agent.send('start');
      const port = Number(started.port);
      const before = fs
        .readFileSync(setup.marker, 'utf8')
        .split('\n')
        .filter(Boolean).length;
      const fixed = await setup.agent.send('setPort', { port });
      expect(fixed).toMatchObject({
        ok: true,
        portSetting: port,
        portMode: 'fixed',
        restarted: false,
      });
      const afterFix = fs
        .readFileSync(setup.marker, 'utf8')
        .split('\n')
        .filter(Boolean).length;
      expect(afterFix).toBe(before);

      const restarted = await setup.agent.send('restart');
      expect(restarted).toMatchObject({ ok: true, state: 'running' });
      await waitForHealth(Number(restarted.port), 200);
      const afterRestart = fs
        .readFileSync(setup.marker, 'utf8')
        .split('\n')
        .filter(Boolean).length;
      expect(afterRestart).toBe(before + 1);
    } finally {
      await setup.agent.close();
    }
  }, 40_000);
});

describe('desktop agent: падение и degraded', () => {
  it('падение сервера даёт error server_exited без авто-перезапуска', async () => {
    const setup = await setupDesktopAgent({ FAKE_EXIT_AFTER_MS: '400' });
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const started = await setup.agent.send('start');
      expect(started).toMatchObject({ ok: true, state: 'running' });
      await waitForHealth(Number(started.port), 200);
      const error = await setup.agent.waitForState(
        (s) => s.state === 'error' && s.code === 'server_exited',
        10_000,
      );
      expect(error.state).toBe('error');
      expect(Number(error.exitCode)).toBe(3);
      // Авто-перезапуска нет: второй сервер не стартовал.
      await new Promise((resolve) => setTimeout(resolve, 800));
      expect(
        fs.readFileSync(setup.marker, 'utf8').split('\n').filter(Boolean),
      ).toHaveLength(1);
      const status = await setup.agent.send('status');
      expect(status).toMatchObject({ ok: true, state: 'error' });
      expect(status.code).toBe('server_exited');
    } finally {
      await setup.agent.close();
    }
  }, 30_000);

  it('health 503 при старте — degraded с причиной data_dir, сервер не гасится', async () => {
    const setup = await setupDesktopAgent({ FAKE_HEALTH: 'degraded' });
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const started = await setup.agent.send('start');
      expect(started).toMatchObject({
        ok: true,
        state: 'degraded',
        reason: 'data_dir',
      });
      const degraded = await setup.agent.waitForState(
        (s) => s.state === 'degraded',
      );
      expect(degraded.reason).toBe('data_dir');
      expect(String(degraded.message)).toContain('dataDir');
      expect(degraded.port).toBe(started.port);
      const status = await setup.agent.send('status');
      expect(status).toMatchObject({ ok: true, state: 'degraded' });
      const stopped = await setup.agent.send('stop');
      expect(stopped).toMatchObject({ ok: true, state: 'stopped' });
    } finally {
      await setup.agent.close();
    }
  }, 30_000);

  it('health перестал отвечать при живом процессе — degraded health_unreachable', async () => {
    const setup = await setupDesktopAgent({ FAKE_HEALTH_FAIL_AFTER_MS: '500' });
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const started = await setup.agent.send('start');
      expect(started).toMatchObject({ ok: true, state: 'running' });
      const port = Number(started.port);
      await waitForHealth(port, 200);
      const degraded = await setup.agent.waitForState(
        (s) => s.state === 'degraded' && s.reason === 'health_unreachable',
        12_000,
      );
      expect(degraded.reason).toBe('health_unreachable');
      expect(degraded.port).toBe(port);
      expect(await setup.agent.send('stop')).toMatchObject({
        ok: true,
        state: 'stopped',
      });
    } finally {
      await setup.agent.close();
    }
  }, 40_000);
});

describe('desktop agent: ошибки настроек и протокола', () => {
  it('desktop.json новее поддерживаемой версии — error settings_unsupported, файл не тронут', async () => {
    const setup = await setupDesktopAgent();
    await setup.agent.close();
    fs.mkdirSync(path.dirname(setup.settingsFile), { recursive: true });
    const original = JSON.stringify({ version: 99, port: 3000 });
    fs.writeFileSync(setup.settingsFile, original);
    const agent = startDesktopAgent(setup.appDir, setup.env);
    try {
      const error = await agent.waitForState(
        (s) => s.state === 'error' && s.code === 'settings_unsupported',
      );
      expect(error.code).toBe('settings_unsupported');
      const started = await agent.send('start');
      expect(started).toMatchObject({ ok: false });
      expect(started.error?.code).toBe('settings_unsupported');
      expect(fs.readFileSync(setup.settingsFile, 'utf8')).toBe(original);
    } finally {
      await agent.close();
    }
  }, 20_000);

  it('битый JSON, вложенные поля, неизвестная команда и невалидный порт — коды ошибок', async () => {
    const setup = await setupDesktopAgent();
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      setup.agent.write('not json');
      const badJson = await setup.agent.waitForEvent(
        (m) => m.ok === false && m.error?.code === 'bad_json',
      );
      expect(badJson.id).toBeNull();

      setup.agent.write('{"id":77,"cmd":"moveData","path":{"a":1}}');
      const nested = await setup.agent.waitForEvent(
        (m) => m.id === 77 && m.ok === false,
      );
      expect(nested.error?.code).toBe('bad_request');

      const unknown = await setup.agent.send('nope');
      expect(unknown.error?.code).toBe('unknown_command');
      const badPort = await setup.agent.send('setPort', { port: 70000 });
      expect(badPort.error?.code).toBe('invalid_port');
      // backup уже реализован (этап 8); в фейковом app нет dcs-backup.mjs.
      const backup = await setup.agent.send('backup');
      expect(backup.error?.code).toBe('backup_failed');

      const quit = await setup.agent.send('quit');
      expect(quit.ok).toBe(true);
      expect((await setup.agent.waitExit()).code).toBe(0);
    } finally {
      await setup.agent.close();
    }
  }, 20_000);
});
