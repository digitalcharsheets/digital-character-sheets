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
 * ─── LANDMARK: DESKTOP AGENT MOVEDATA ─────────────────────────────────────
 * Интеграция `moveData` в агент: транзакционный перенос data+backups на
 * новый каталог с пробелом/кириллицей, health на новом пути, удаление старого
 * только после успеха, возврат сервера; ошибки до переключения не трогают
 * данные и не останавливают работающий сервер.
 */

afterAll(cleanupLauncherTemps);

function targetPaths(
  root: string,
  name = 'DCS данные',
): {
  dataDir: string;
  backupDir: string;
} {
  const dataDir = path.join(root, 'moved-диск', name);
  return { dataDir, backupDir: path.join(path.dirname(dataDir), 'backups') };
}

function prepareTarget(targetDataDir: string): void {
  fs.mkdirSync(path.dirname(targetDataDir), { recursive: true });
}

function journalPath(setup: Awaited<ReturnType<typeof setupDesktopAgent>>) {
  return path.join(path.dirname(setup.settingsFile), 'data-move.json');
}

describe('desktop agent: moveData', () => {
  it('работающий сервер: перенос, health на новом пути, старые каталоги удалены', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      writeDataFile(setup.dataDir, 'персонаж.json', '{"name":"Аня"}');
      writeDataFile(setup.dataDir, 'sub/data.txt', 'payload');
      await startAgentRunning(setup);
      const target = targetPaths(setup.root);
      prepareTarget(target.dataDir);
      const oldBackupDir = defaultBackupDirOf(setup);
      const startsBefore = fileText(setup.marker).trim().split('\n').length;

      const res = await setup.agent.send(
        'moveData',
        { path: target.dataDir },
        50_000,
      );
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.dataDir).toBe(target.dataDir);
      expect(res.backupDir).toBe(target.backupDir);
      expect(res.effectiveDataDir).toBe(target.dataDir);
      expect(res.effectiveBackupDir).toBe(target.backupDir);
      expect(res.previousDataDir).toBe(setup.dataDir);
      expect(res.restarted).toBe(true);
      expect(res.state).toBe('running');
      expect(res.cleanupPending).toBe(false);
      // Данные на новом месте, старые data/backups удалены.
      expect(fileText(path.join(target.dataDir, 'персонаж.json'))).toBe(
        '{"name":"Аня"}',
      );
      expect(fileText(path.join(target.dataDir, 'sub/data.txt'))).toBe(
        'payload',
      );
      expect(fs.existsSync(setup.dataDir)).toBe(false);
      expect(fs.existsSync(oldBackupDir)).toBe(false);
      // Пре-бэкап доступен в новом backupDir.
      expect(typeof res.preBackupPath).toBe('string');
      expect(fs.existsSync(String(res.preBackupPath))).toBe(true);
      expect(path.dirname(String(res.preBackupPath))).toBe(target.backupDir);
      // desktop.json, журнал и состояние сервера отражают новый путь.
      const desktop = JSON.parse(fs.readFileSync(setup.settingsFile, 'utf8'));
      expect(desktop.dataDir).toBe(target.dataDir);
      expect(desktop.backupDir).toBe(target.backupDir);
      const journal = JSON.parse(fs.readFileSync(journalPath(setup), 'utf8'));
      expect(journal.phase).toBe('done');
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      expect(status.effectiveDataDir).toBe(target.dataDir);
      const settings = await setup.agent.send('getSettings');
      expect(settings.effectiveDataDir).toBe(target.dataDir);
      expect(settings.effectiveBackupDir).toBe(target.backupDir);
      expect(settings.language).toBe('auto');
      expect(fileText(setup.marker).trim().split('\n').length).toBe(
        startsBefore + 1,
      );
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'moveData')
        .map((e) => e.phase);
      expect(phases).toEqual(
        expect.arrayContaining([
          'preflight',
          'backing_up',
          'copying',
          'verifying',
          'switching',
          'starting',
          'health',
          'deleting',
          'done',
        ]),
      );
      expect(phases).not.toContain('rollback');
    } finally {
      await setup.agent.close();
    }
  }, 60_000);

  it('остановленный сервер: перенос без остаточного сервера, restarted=false', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      writeDataFile(setup.dataDir, 'profile.json', '{"ok":1}');
      await setup.agent.waitForState((s) => s.state === 'stopped');
      const target = targetPaths(setup.root, 'DCS data 2');
      prepareTarget(target.dataDir);
      const res = await setup.agent.send(
        'moveData',
        { path: target.dataDir },
        50_000,
      );
      expect(res.ok, JSON.stringify(res.error)).toBe(true);
      expect(res.restarted).toBe(false);
      expect(res.state).toBe('stopped');
      expect(fileText(path.join(target.dataDir, 'profile.json'))).toBe(
        '{"ok":1}',
      );
      expect(fs.existsSync(setup.dataDir)).toBe(false);
      const status = await setup.agent.send('status');
      expect(status.state).toBe('stopped');
      expect(status.port).toBe(0);
      expect(status.effectiveDataDir).toBe(target.dataDir);
      // Сервер поднимался только для health и был остановлен.
      const phases = setup.agent.events
        .filter((e) => e.event === 'operation' && e.operation === 'moveData')
        .map((e) => e.phase);
      expect(phases[phases.length - 1]).toBe('done');
    } finally {
      await setup.agent.close();
    }
  }, 60_000);

  it('относительный путь: invalid_path, сервер и данные не тронуты', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      const profile = writeDataFile(
        setup.dataDir,
        'profile.json',
        '{"keep":1}',
      );
      await startAgentRunning(setup);
      const res = await setup.agent.send(
        'moveData',
        { path: 'relative/data' },
        20_000,
      );
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('invalid_path');
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      expect(status.effectiveDataDir).toBe(setup.dataDir);
      expect(fileText(profile)).toBe('{"keep":1}');
      expect(fs.existsSync(setup.dataDir)).toBe(true);
    } finally {
      await setup.agent.close();
    }
  }, 35_000);

  it('занятая цель: target_not_empty, сервер продолжает работать на старом пути', async () => {
    const setup = await setupDesktopAgent();
    try {
      installFakeBackupScript(setup.appDir);
      writeDataFile(setup.dataDir, 'profile.json', '{"keep":1}');
      await startAgentRunning(setup);
      const target = targetPaths(setup.root, 'busy target');
      fs.mkdirSync(target.dataDir, { recursive: true });
      fs.writeFileSync(path.join(target.dataDir, 'чужой.txt'), 'не трогать');
      const res = await setup.agent.send(
        'moveData',
        { path: target.dataDir },
        20_000,
      );
      expect(res.ok).toBe(false);
      expect(res.error?.code).toBe('target_not_empty');
      const status = await setup.agent.send('status');
      expect(status.state).toBe('running');
      expect(status.effectiveDataDir).toBe(setup.dataDir);
      expect(fileText(path.join(target.dataDir, 'чужой.txt'))).toBe(
        'не трогать',
      );
      expect(fileText(path.join(setup.dataDir, 'profile.json'))).toBe(
        '{"keep":1}',
      );
    } finally {
      await setup.agent.close();
    }
  }, 35_000);
});
