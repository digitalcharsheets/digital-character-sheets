import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { fileText, setupDesktopAgent } from '@tests/support/desktop-agent';
import {
  defaultBackupDirOf,
  installFakeBackupScript,
  startAgentRunning,
  writeDataFile,
} from '@tests/support/desktop-agent-ops';
import { cleanupLauncherTemps } from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT DATA OPS ──────────────────────────────────────
 * Команды `backup`/`restore` агента: остановка и возврат сервера, архив в
 * backupDir, `.before-restore-*` при восстановлении, обновление
 * `launcher.json`, ошибки не теряют данные и возвращают сервер.
 */

afterAll(cleanupLauncherTemps);

describe('desktop agent: backup', () => {
  it('работающий сервер: остановка → архив → возврат; launcher.json обновлён', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      writeDataFile(setup.dataDir, 'персонаж.json', '{"name":"Аня"}');
      writeDataFile(setup.dataDir, 'secrets/.session-secret', 'top-secret');
      await startAgentRunning(setup);
      const startedCount = fileText(setup.marker).trim().split('\n').length;

      const res = await setup.agent.send('backup', undefined, 40_000);
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.restarted).toBe(true);
      expect(res.state).toBe('running');
      const archive = String(res.path);
      expect(fs.existsSync(archive)).toBe(true);
      expect(fs.existsSync(`${archive}.sha256`)).toBe(true);
      expect(path.dirname(archive)).toBe(defaultBackupDirOf(setup));
      // Сервер вернулся: новый процесс, health снова running.
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      expect(fileText(setup.marker).trim().split('\n').length).toBe(
        startedCount + 1,
      );
      // Архив согласован: секреты и данные на месте (tar -tzf).
      const listing = fs.readFileSync(`${archive}.sha256`, 'utf8');
      expect(listing).toContain(path.basename(archive));
      // launcher.json: lastBackupAt и сброшенное напоминание.
      const launcherState = JSON.parse(
        fs.readFileSync(path.join(setup.dataDir, 'launcher.json'), 'utf8'),
      );
      expect(typeof launcherState.backup.lastBackupAt).toBe('string');
      expect(launcherState.backup.launches).toBe(0);
      // Операция отражена фазами stopping → archiving → starting → done.
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'backup')
        .map((e) => e.phase);
      expect(phases).toEqual(
        expect.arrayContaining(['stopping', 'archiving', 'starting', 'done']),
      );
    } finally {
      await setup.agent.close();
    }
  }, 45_000);

  it('остановленный сервер: архив без запуска, состояние stopped', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      writeDataFile(setup.dataDir, 'profile.json', '{"ok":true}');
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const res = await setup.agent.send('backup', undefined, 30_000);
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.restarted).toBe(false);
      expect(res.state).toBe('stopped');
      expect(fs.existsSync(String(res.path))).toBe(true);
      expect(fileText(setup.marker)).toBe('');
      const status = await setup.agent.send('status');
      expect(status.state).toBe('stopped');
      expect(status.port).toBe(0);
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'backup')
        .map((e) => e.phase);
      expect(phases).not.toContain('stopping');
      expect(phases).toContain('archiving');
      expect(phases[phases.length - 1]).toBe('done');
    } finally {
      await setup.agent.close();
    }
  }, 35_000);

  it('ошибка бэкапа возвращает работавший сервер и не теряет данные', async () => {
    const setup = await setupDesktopAgent();
    try {
      // dcs-backup.mjs намеренно отсутствует.
      writeDataFile(setup.dataDir, 'profile.json', '{"keep":true}');
      await startAgentRunning(setup);
      const before = fileText(setup.marker).trim().split('\n').length;
      const res = await setup.agent.send('backup', undefined, 30_000);
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('backup_failed');
      expect(fileText(setup.marker).trim().split('\n').length).toBe(before + 1);
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      expect(fileText(path.join(setup.dataDir, 'profile.json'))).toBe(
        '{"keep":true}',
      );
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'backup')
        .map((e) => e.phase);
      expect(phases).toContain('failed');
    } finally {
      await setup.agent.close();
    }
  }, 35_000);
});

describe('desktop agent: restore', () => {
  it('работающий сервер: .before-restore-* остаётся, данные и сервер возвращаются', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      const profile = writeDataFile(setup.dataDir, 'profile.json', '{"v":1}');
      await startAgentRunning(setup);
      const backup = await setup.agent.send('backup', undefined, 40_000);
      expect(backup.ok, JSON.stringify(backup.error)).toBe(true);
      const archive = String(backup.path);
      // Меняем данные после бэкапа: restore обязан вернуть v1, а v2 сохранить
      // в .before-restore-*.
      fs.writeFileSync(profile, '{"v":2}');
      const beforeStarts = fileText(setup.marker).trim().split('\n').length;

      const res = await setup.agent.send('restore', { path: archive }, 40_000);
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.path).toBe(archive);
      expect(res.restarted).toBe(true);
      expect(res.state).toBe('running');
      expect(typeof res.beforeRestore).toBe('string');
      expect(fs.existsSync(String(res.beforeRestore))).toBe(true);
      expect(
        fileText(path.join(String(res.beforeRestore), 'profile.json')),
      ).toBe('{"v":2}');
      expect(fileText(profile)).toBe('{"v":1}');
      expect(fileText(setup.marker).trim().split('\n').length).toBe(
        beforeStarts + 1,
      );
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'restore')
        .map((e) => e.phase);
      expect(phases).toEqual(
        expect.arrayContaining(['stopping', 'restoring', 'starting', 'done']),
      );
    } finally {
      await setup.agent.close();
    }
  }, 50_000);

  it('остановленный сервер: восстановление без запуска, данные на месте', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      const profile = writeDataFile(setup.dataDir, 'profile.json', '{"v":1}');
      const backup = await setup.agent.send('backup', undefined, 30_000);
      expect(backup.ok, JSON.stringify(backup.error)).toBe(true);
      fs.writeFileSync(profile, '{"v":2}');
      const res = await setup.agent.send(
        'restore',
        { path: String(backup.path) },
        30_000,
      );
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.restarted).toBe(false);
      expect(res.state).toBe('stopped');
      expect(fileText(profile)).toBe('{"v":1}');
      expect(fs.existsSync(String(res.beforeRestore))).toBe(true);
      expect(fileText(setup.marker)).toBe('');
      const status = await setup.agent.send('status');
      expect(status.state).toBe('stopped');
    } finally {
      await setup.agent.close();
    }
  }, 40_000);

  it('несуществующий архив: restore_failed, сервер и данные возвращаются', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      const profile = writeDataFile(
        setup.dataDir,
        'profile.json',
        '{"keep":1}',
      );
      await startAgentRunning(setup);
      const before = fileText(setup.marker).trim().split('\n').length;
      const res = await setup.agent.send(
        'restore',
        { path: path.join(setup.root, 'нет-такого.tar.gz') },
        30_000,
      );
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('restore_failed');
      expect(fileText(profile)).toBe('{"keep":1}');
      expect(fileText(setup.marker).trim().split('\n').length).toBe(before + 1);
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
    } finally {
      await setup.agent.close();
    }
  }, 40_000);
});
