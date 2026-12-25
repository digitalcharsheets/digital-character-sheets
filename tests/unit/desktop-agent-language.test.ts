import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  setupDesktopAgent,
  startDesktopAgent,
} from '@tests/support/desktop-agent';
import { cleanupLauncherTemps } from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT LANGUAGE ──────────────────────────────────────
 * `getSettings.language` и команда `setLanguage` (0.60.0-rc.2): язык
 * `auto`/`en`/`ru` пишется в desktop.json, сервер не перезапускается,
 * state-событие не эмитится; неизвестное значение → `invalid_language` без
 * изменения файла; минимальный файл установщика `{"version":1,"language":"ru"}`
 * и старый файл без language читаются агентом.
 */

afterAll(cleanupLauncherTemps);

function rawSettings(settingsFile: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<
    string,
    unknown
  >;
}

function markerLines(marker: string): number {
  return fs.existsSync(marker)
    ? fs.readFileSync(marker, 'utf8').split('\n').filter(Boolean).length
    : 0;
}

describe('desktop agent: язык интерфейса', () => {
  it('getSettings отдаёт language=auto; setLanguage на остановленном сохраняет язык и не запускает сервер', async () => {
    const setup = await setupDesktopAgent();
    const { agent, settingsFile, marker } = setup;
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const initial = await agent.send('getSettings');
      expect(initial).toMatchObject({ ok: true, language: 'auto' });
      const before = rawSettings(settingsFile);
      expect(before).toMatchObject({ version: 1, language: 'auto' });

      const result = await agent.send('setLanguage', { language: 'ru' });
      expect(result).toMatchObject({
        ok: true,
        protocol: 1,
        language: 'ru',
        state: 'stopped',
        port: 0,
        portSetting: 0,
        portMode: 'auto',
        dataDir: '',
        backupDir: '',
        firstRunSeen: false,
        hasCredentials: false,
      });
      expect(result.effectiveDataDir).toBe(setup.dataDir);
      expect(result.effectiveBackupDir).toBe(
        path.join(path.dirname(setup.dataDir), 'backups'),
      );
      // В desktop.json изменился только язык; версия формата осталась 1.
      const after = rawSettings(settingsFile);
      expect(after.language).toBe('ru');
      expect({ ...after, language: 'auto' }).toEqual(before);
      expect((await agent.send('getSettings')).language).toBe('ru');
      // Сервер не запускался: маркер стартов не создан.
      expect(markerLines(marker)).toBe(0);
      expect(agent.latestState()?.state).toBe('stopped');
    } finally {
      await agent.close();
    }
  });

  it('setLanguage при работающем сервере: сервер не перезапускается, state-событие не эмитится', async () => {
    const setup = await setupDesktopAgent();
    const { agent, settingsFile, marker } = setup;
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const started = await agent.send('start');
      expect(started.ok).toBe(true);
      const port = Number(started.port);
      await agent.waitForState((s) => s.state === 'running');
      const startsBefore = markerLines(marker);
      const stateEventsBefore = agent.events.filter(
        (event) => event.event === 'state',
      ).length;
      const before = rawSettings(settingsFile);

      const result = await agent.send('setLanguage', { language: 'en' });
      expect(result).toMatchObject({
        ok: true,
        language: 'en',
        state: 'running',
        port,
      });
      expect(result.effectiveDataDir).toBe(setup.dataDir);
      const after = rawSettings(settingsFile);
      expect(after.language).toBe('en');
      expect({ ...after, language: before.language }).toEqual(before);
      expect((await agent.send('getSettings')).language).toBe('en');

      // Ни перезапуска сервера, ни нового state-события.
      expect(markerLines(marker)).toBe(startsBefore);
      expect(
        agent.events.filter((event) => event.event === 'state').length,
      ).toBe(stateEventsBefore);
      const status = await agent.send('status');
      expect(status).toMatchObject({ ok: true, state: 'running', port });
    } finally {
      await agent.close();
    }
  });

  it('недопустимый language: invalid_language, файл и работающий сервер не тронуты', async () => {
    const setup = await setupDesktopAgent();
    const { agent, settingsFile, marker } = setup;
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      await agent.send('start');
      const started = await agent.send('status');
      const port = Number(started.port);
      const startsBefore = markerLines(marker);
      const rawBefore = fs.readFileSync(settingsFile, 'utf8');

      const badValues: unknown[] = [
        undefined,
        null,
        '',
        42,
        true,
        'fr',
        'AUTO',
        ' ru ',
        'de-DE',
      ];
      for (const value of badValues) {
        const result =
          value === undefined
            ? await agent.send('setLanguage')
            : await agent.send('setLanguage', { language: value });
        expect(result.ok, JSON.stringify(value)).toBe(false);
        expect(result.error?.code, JSON.stringify(value)).toBe(
          'invalid_language',
        );
        expect(String(result.error?.message), JSON.stringify(value)).toMatch(
          /auto, en, ru/,
        );
      }
      // Ни файл, ни сервер не изменились.
      expect(fs.readFileSync(settingsFile, 'utf8')).toBe(rawBefore);
      expect((await agent.send('getSettings')).language).toBe('auto');
      expect(markerLines(marker)).toBe(startsBefore);
      expect(await agent.send('status')).toMatchObject({
        ok: true,
        state: 'running',
        port,
      });
    } finally {
      await agent.close();
    }
  });

  it('setLanguage с тем же значением идемпотентен: ok:true и файл не переписывается', async () => {
    const setup = await setupDesktopAgent();
    const { agent, settingsFile } = setup;
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const first = await agent.send('setLanguage', { language: 'ru' });
      expect(first).toMatchObject({ ok: true, language: 'ru' });
      const statBefore = fs.statSync(settingsFile);
      const rawBefore = fs.readFileSync(settingsFile, 'utf8');
      await new Promise((resolve) => setTimeout(resolve, 30));
      const second = await agent.send('setLanguage', { language: 'ru' });
      expect(second).toMatchObject({
        ok: true,
        language: 'ru',
        state: 'stopped',
      });
      const statAfter = fs.statSync(settingsFile);
      expect(rawBefore).toBe(fs.readFileSync(settingsFile, 'utf8'));
      expect(statAfter.ino).toBe(statBefore.ino);
      expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
    } finally {
      await agent.close();
    }
  });

  it('setLanguage переживает перезапуск агента: язык читается из desktop.json', async () => {
    const setup = await setupDesktopAgent();
    await setup.agent.waitForState((s) => s.state === 'stopped');
    const saved = await setup.agent.send('setLanguage', { language: 'en' });
    expect(saved).toMatchObject({ ok: true, language: 'en' });
    await setup.agent.close();
    const agent = startDesktopAgent(setup.appDir, setup.env);
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      expect(await agent.send('getSettings')).toMatchObject({
        ok: true,
        language: 'en',
      });
      expect(rawSettings(setup.settingsFile).language).toBe('en');
    } finally {
      await agent.close();
    }
  });

  it('минимальный desktop.json установщика {version,language}: агент читает ru и сохраняет поле', async () => {
    const setup = await setupDesktopAgent();
    await setup.agent.close();
    fs.writeFileSync(
      setup.settingsFile,
      `${JSON.stringify({ version: 1, language: 'ru' })}\n`,
    );
    const agent = startDesktopAgent(setup.appDir, setup.env);
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const settings = await agent.send('getSettings');
      expect(settings).toMatchObject({
        ok: true,
        language: 'ru',
        port: 0,
        portSetting: 0,
        portMode: 'auto',
        dataDir: '',
        backupDir: '',
        firstRunSeen: false,
        hasCredentials: false,
      });
      const saved = rawSettings(setup.settingsFile);
      expect(saved).toMatchObject({ version: 1, language: 'ru' });
      expect(saved.effectiveDataDir).toBe(setup.dataDir);

      const changed = await agent.send('setLanguage', { language: 'auto' });
      expect(changed).toMatchObject({ ok: true, language: 'auto' });
      expect(rawSettings(setup.settingsFile).language).toBe('auto');
    } finally {
      await agent.close();
    }
  });

  it('старый desktop.json без language: агент читает auto и дописывает поле', async () => {
    const setup = await setupDesktopAgent();
    await setup.agent.close();
    fs.writeFileSync(
      setup.settingsFile,
      `${JSON.stringify({ version: 1, port: 0, firstRunSeen: true })}\n`,
    );
    const agent = startDesktopAgent(setup.appDir, setup.env);
    try {
      await agent.waitForState((s) => s.state === 'stopped');
      const settings = await agent.send('getSettings');
      expect(settings).toMatchObject({
        ok: true,
        language: 'auto',
        firstRunSeen: true,
      });
      const saved = rawSettings(setup.settingsFile);
      expect(saved).toMatchObject({
        version: 1,
        language: 'auto',
        firstRunSeen: true,
      });
    } finally {
      await agent.close();
    }
  });
});
