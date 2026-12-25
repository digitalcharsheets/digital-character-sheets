import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  fileText,
  setupDesktopAgent,
  startDesktopAgent,
  type DesktopAgentSetup,
} from '@tests/support/desktop-agent';
import {
  installFakeBackupScript,
  startAgentRunning,
} from '@tests/support/desktop-agent-ops';
import { cleanupLauncherTemps } from '@tests/support/launcher';

/**
 * ─── LANDMARK: DESKTOP AGENT STARTUP RECOVERY ──────────────────────────────
 * На старте агент читает `data-move.json` до запуска сервера: битый журнал
 * даёт error/move_failed и не поднимает сервер; завершённый перенос
 * (`phase:'done'`) не мешает запуску и оставляет новые пути активными.
 */

afterAll(cleanupLauncherTemps);

function journalFileOf(setup: DesktopAgentSetup): string {
  return path.join(path.dirname(setup.settingsFile), 'data-move.json');
}

describe('desktop agent: восстановление после переноса', () => {
  it('битый data-move.json: error/move_failed, сервер не стартует', async () => {
    const setup = await setupDesktopAgent();
    let second: ReturnType<typeof startDesktopAgent> | null = null;
    try {
      await setup.agent.waitForState((s) => s.state === 'stopped');
      await setup.agent.close();
      fs.writeFileSync(journalFileOf(setup), '{ "phase": "copying", ');
      second = startDesktopAgent(setup.appDir, setup.env);
      const errorState = await second.waitForState(
        (s) => s.state === 'error',
        20_000,
      );
      expect(errorState.code).toBe('move_failed');
      expect(String(errorState.message)).toContain('data-move.json');
      const failedOp = await second.waitForEvent(
        (e) =>
          e.event === 'operation' &&
          e.operation === 'moveData' &&
          e.phase === 'failed' &&
          e.recovery === true,
        10_000,
      );
      expect(failedOp.code).toBe('move_failed');
      const started = await second.send('start');
      expect(started.ok).toBe(false);
      expect(started.error?.code).toBe('move_failed');
      expect(fileText(setup.marker)).toBe('');
    } finally {
      await second?.close();
      await setup.agent.close();
    }
  }, 35_000);

  it('завершённый перенос (phase=done) не блокирует старт; активны новые пути', async () => {
    const setup = await setupDesktopAgent();
    let second: ReturnType<typeof startDesktopAgent> | null = null;
    try {
      installFakeBackupScript(setup.appDir);
      fs.writeFileSync(path.join(setup.dataDir, 'profile.json'), '{"v":1}');
      await startAgentRunning(setup);
      const target = path.join(setup.root, 'moved', 'DCS data');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const moved = await setup.agent.send(
        'moveData',
        { path: target },
        50_000,
      );
      expect(moved.ok, JSON.stringify(moved.error)).toBe(true);
      const journal = JSON.parse(fs.readFileSync(journalFileOf(setup), 'utf8'));
      expect(journal.phase).toBe('done');
      await setup.agent.close();

      second = startDesktopAgent(setup.appDir, setup.env);
      const stopped = await second.waitForState(
        (s) => s.state === 'stopped',
        20_000,
      );
      expect(stopped.effectiveDataDir).toBe(target);
      const started = await second.send('start');
      expect(started.ok, JSON.stringify(started.error)).toBe(true);
      await second.waitForState((s) => s.state === 'running');
      const status = await second.send('status');
      expect(status.effectiveDataDir).toBe(target);
      expect(fileText(path.join(target, 'profile.json'))).toBe('{"v":1}');
    } finally {
      await second?.close();
      await setup.agent.close();
    }
  }, 60_000);
});
