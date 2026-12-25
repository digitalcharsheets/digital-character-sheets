import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  fileText,
  setupDesktopAgent,
  startDesktopAgent,
} from '@tests/support/desktop-agent';
import {
  baseEnv,
  cleanupLauncherTemps,
  FAKE_PASSWORD,
  freePort,
  makeFakeApp,
  portBusy,
  tempDir,
  waitForHealth,
  waitUntil,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT LIFECYCLE ─────────────────────────────────────
 * `launcher.mjs --desktop-agent` как процесс: hello/state, getSettings,
 * start → running (health 200), credentials только по запросу, logTail с
 * редакцией пароля, open (браузер через команду), stop → stopped с
 * освобождённым портом, quit → exit 0; пароль не попадает в события,
 * desktop.json и server.log. Фейковый сервер и подставной браузер.
 */

afterAll(cleanupLauncherTemps);

describe('desktop agent: запуск, состояние и команды', () => {
  it('hello → stopped → start → running → credentials → open → stop → quit', async () => {
    const setup = await setupDesktopAgent();
    const { agent, dataDir, settingsFile, marker } = setup;
    try {
      const hello = await agent.waitForEvent((m) => m.event === 'hello');
      expect(hello).toMatchObject({
        protocol: 1,
        agent: 'dcs-desktop',
        version: '9.9.9',
      });
      const stopped = await agent.waitForState((s) => s.state === 'stopped');
      expect(stopped).toMatchObject({
        port: 0,
        version: '9.9.9',
        portSetting: 0,
        firstRunSeen: false,
        hasCredentials: false,
      });

      const settings = await agent.send('getSettings');
      expect(settings).toMatchObject({
        protocol: 1,
        ok: true,
        version: '9.9.9',
        port: 0,
        portSetting: 0,
        portMode: 'auto',
        language: 'auto',
        dataDir: '',
        backupDir: '',
        firstRunSeen: false,
        hasCredentials: false,
      });
      expect(settings.effectiveDataDir).toBe(dataDir);
      expect(settings.effectiveBackupDir).toBe(
        path.join(path.dirname(dataDir), 'backups'),
      );
      expect((await agent.send('credentials')).error?.code).toBe(
        'no_credentials',
      );
      expect((await agent.send('open')).error?.code).toBe('server_not_running');

      const started = await agent.send('start');
      expect(started).toMatchObject({
        ok: true,
        state: 'running',
        version: '9.9.9',
      });
      const port = Number(started.port);
      expect(port).toBeGreaterThan(0);
      expect(String(started.url)).toMatch(/^http:\/\//);
      expect(String(started.connectUrl)).toContain(`:${port}/connect`);
      expect(String(started.loopbackUrl)).toBe(`http://127.0.0.1:${port}`);
      await waitForHealth(port, 200);
      const running = await agent.waitForState((s) => s.state === 'running');
      expect(running).toMatchObject({
        port,
        url: started.url,
        connectUrl: started.connectUrl,
        hasCredentials: true,
      });
      expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(true);

      // Повторный start не поднимает второй сервер.
      const again = await agent.send('start');
      expect(again).toMatchObject({ ok: true, state: 'running', port });
      expect(
        fs.readFileSync(marker, 'utf8').split('\n').filter(Boolean),
      ).toHaveLength(1);

      const credentials = await agent.send('credentials');
      expect(credentials).toMatchObject({
        ok: true,
        username: 'admin',
        password: FAKE_PASSWORD,
      });

      const status = await agent.send('status');
      expect(status).toMatchObject({
        ok: true,
        state: 'running',
        port,
        hasCredentials: true,
      });

      const tail = await agent.send('logTail', { lines: 20 });
      expect(tail.ok).toBe(true);
      expect(String(tail.text)).toContain('fake.start');
      expect(String(tail.text)).not.toContain(FAKE_PASSWORD);
      expect(tail.exists).toBe(true);

      const opened = await agent.send('open', { target: 'app' });
      expect(opened.ok).toBe(true);
      expect(String(opened.url)).toContain(`:${port}`);
      if (setup.browser) {
        await waitUntil(
          () => setup.browser?.url() !== null,
          'fake browser opened',
        );
        expect(setup.browser.url()).toBe(String(opened.url));
      }

      const connect = await agent.send('open', { target: 'connect' });
      expect(String(connect.url)).toContain(`:${port}/connect`);

      const openedDesktop = await agent.send('setFirstRunSeen');
      expect(openedDesktop).toMatchObject({ ok: true, firstRunSeen: true });
      const marked = await agent.waitForState(
        (s) => s.state === 'running' && s.firstRunSeen === true,
      );
      expect(marked.firstRunSeen).toBe(true);
      const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      expect(saved.firstRunSeen).toBe(true);
      expect(saved.effectiveDataDir).toBe(dataDir);

      const stoppedAgain = await agent.send('stop');
      expect(stoppedAgain).toMatchObject({
        ok: true,
        state: 'stopped',
        port: 0,
      });
      expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
      await waitUntil(async () => !(await portBusy(port)), 'port free');

      const quit = await agent.send('quit');
      expect(quit.ok).toBe(true);
      const exit = await agent.waitExit();
      expect(exit.code).toBe(0);

      // Пароль не попал в события состояния, desktop.json и журнал сервера.
      const stateEvents = agent.events.filter((e) => e.event === 'state');
      expect(JSON.stringify(stateEvents)).not.toContain(FAKE_PASSWORD);
      expect(fs.readFileSync(settingsFile, 'utf8')).not.toContain(
        FAKE_PASSWORD,
      );
      const serverLog = fileText(path.join(dataDir, 'logs', 'server.log'));
      expect(serverLog).toContain('fake.start');
      expect(serverLog).not.toContain(FAKE_PASSWORD);
      // Ответы getSettings/status/logTail тоже без пароля.
      expect(JSON.stringify(settings)).not.toContain(FAKE_PASSWORD);
      expect(JSON.stringify(tail)).not.toContain(FAKE_PASSWORD);
    } finally {
      await agent.close();
    }
  }, 30_000);

  it('EOF у stdin (смерть трея) гасит сервер и завершает агента', async () => {
    const setup = await setupDesktopAgent();
    const { agent, dataDir } = setup;
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const started = await agent.send('start');
      const port = Number(started.port);
      await waitForHealth(port, 200);
      await agent.waitForState((s) => s.state === 'running');

      agent.child.stdin?.end();
      const exit = await agent.waitExit();
      expect(exit.code).toBe(0);
      await waitUntil(async () => !(await portBusy(port)), 'port free');
      expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
      const log = fileText(path.join(dataDir, 'logs', 'server.log'));
      expect(log).toContain('"event":"shutdown.start"');
      expect(log).toContain('"event":"shutdown.done"');
    } finally {
      await agent.close();
    }
  }, 30_000);

  it('битый desktop.json переименовывается в .corrupt-*, агент стартует с умолчаний', async () => {
    const root = tempDir('dcs-agent-corrupt-');
    const { appDir } = makeFakeApp();
    const home = path.join(root, 'home');
    const configRoot = path.join(root, 'config');
    const dataRoot = path.join(root, 'data');
    fs.mkdirSync(home, { recursive: true });
    const settingsFile = path.join(
      configRoot,
      'digital-charsheets',
      'desktop.json',
    );
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, '{broken');
    const dataDir = path.join(dataRoot, 'digital-charsheets', 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(
      path.join(dataDir, 'launcher.json'),
      `${JSON.stringify({
        port: await freePort(),
        version: '9.9.9',
        updatedAt: new Date().toISOString(),
        backup: { launches: 0 },
      })}\n`,
    );
    const env = baseEnv({
      HOME: home,
      XDG_CONFIG_HOME: configRoot,
      XDG_DATA_HOME: dataRoot,
    });
    const agent = startDesktopAgent(appDir, env);
    try {
      const stopped = await agent.waitForState((s) => s.state === 'stopped');
      expect(stopped.state).toBe('stopped');
      const entries = fs.readdirSync(path.dirname(settingsFile));
      expect(
        entries.some((name) => name.startsWith('desktop.json.corrupt-')),
      ).toBe(true);
      // Агент пересоздаёт desktop.json с умолчаниями и effective-путями.
      expect(JSON.parse(fs.readFileSync(settingsFile, 'utf8'))).toMatchObject({
        version: 1,
        dataDir: '',
        backupDir: '',
        port: 0,
        firstRunSeen: false,
      });
      const started = await agent.send('start');
      expect(started.ok).toBe(true);
    } finally {
      await agent.close();
    }
  }, 30_000);
});
