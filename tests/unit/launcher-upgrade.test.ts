import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  baseEnv,
  cleanupLauncherTemps,
  freePort,
  makeFakeApp,
  markerCount,
  startLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
} from '@tests/support/launcher';

/**
 * Лаунчер вызывает `ops/data-upgrade.mjs --auto` до старта сервера: так
 * оператор видит прогресс и бэкап, а ожидание /api/health не включает
 * конвертацию. Ошибка конвертера не должна поднимать сервер; дочерний
 * процесс получает DCS_AUTO_UPGRADE=0, чтобы не сканировать данные дважды.
 */

afterAll(cleanupLauncherTemps);

const UPGRADE_STUB = [
  "import fs from 'node:fs';",
  'fs.appendFileSync(',
  '  process.env.UPGRADE_MARKER,',
  '  JSON.stringify({',
  '    argv: process.argv.slice(2),',
  '    dataDir: process.env.DCS_DATA_DIR,',
  '    auto: process.env.DCS_AUTO_UPGRADE ?? null,',
  "  }) + '\\n',",
  ');',
  'process.exit(Number(process.env.UPGRADE_EXIT || 0));',
].join('\n');

function addUpgradeStub(appDir: string): void {
  const opsDir = path.join(appDir, 'ops');
  fs.mkdirSync(opsDir, { recursive: true });
  fs.writeFileSync(path.join(opsDir, 'data-upgrade.mjs'), UPGRADE_STUB);
}

describe('launcher: автоматический data-upgrade перед стартом', () => {
  it('запускает конвертер --auto и передаёт серверу DCS_AUTO_UPGRADE=0', async () => {
    const { appDir, launcher } = makeFakeApp();
    addUpgradeStub(appDir);
    const dataDir = tempDir('dcs upgrade-');
    const port = await freePort();
    const upgradeMarker = path.join(tempDir(), 'upgrade.log');
    const serverMarker = path.join(tempDir(), 'starts.log');
    const envOut = path.join(tempDir(), 'env.json');
    const proc = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      {
        env: baseEnv({
          UPGRADE_MARKER: upgradeMarker,
          FAKE_MARKER: serverMarker,
          FAKE_ENV_OUT: envOut,
        }),
      },
    );
    try {
      await waitForHealth(port, 200);
      const call = JSON.parse(
        fs.readFileSync(upgradeMarker, 'utf8').trim().split('\n')[0],
      ) as { argv: string[]; dataDir: string; auto: string | null };
      expect(call.argv).toEqual(['--auto']);
      expect(call.dataDir).toBe(dataDir);
      expect(call.auto).toBeNull();
      expect(markerCount(serverMarker)).toBe(1);
      const serverEnv = JSON.parse(fs.readFileSync(envOut, 'utf8')) as {
        DCS_AUTO_UPGRADE: string | null;
      };
      expect(serverEnv.DCS_AUTO_UPGRADE).toBe('0');
    } finally {
      proc.child.kill('SIGTERM');
      await proc.wait();
      stopQuietly(proc.child);
    }
  });

  it('ошибка конвертера останавливает запуск и не поднимает сервер', async () => {
    const { appDir, launcher } = makeFakeApp();
    addUpgradeStub(appDir);
    const dataDir = tempDir('dcs upgrade fail-');
    const port = await freePort();
    const upgradeMarker = path.join(tempDir(), 'upgrade.log');
    const serverMarker = path.join(tempDir(), 'starts.log');
    const result = await startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      {
        env: baseEnv({
          UPGRADE_MARKER: upgradeMarker,
          UPGRADE_EXIT: '1',
          FAKE_MARKER: serverMarker,
        }),
      },
    ).wait(15_000);

    expect(result.status).toBe(1);
    expect(markerCount(upgradeMarker)).toBe(1);
    expect(markerCount(serverMarker)).toBe(0);
    expect(result.stderr).toContain('data-upgrade --auto завершился с кодом 1');
  });

  it('DCS_AUTO_UPGRADE=0 пропускает конвертер и запускает сервер', async () => {
    const { appDir, launcher } = makeFakeApp();
    addUpgradeStub(appDir);
    const dataDir = tempDir('dcs upgrade off-');
    const port = await freePort();
    const upgradeMarker = path.join(tempDir(), 'upgrade.log');
    const serverMarker = path.join(tempDir(), 'starts.log');
    const proc = startLauncher(
      launcher,
      ['--headless', '--data-dir', dataDir, '--port', String(port)],
      {
        env: baseEnv({
          DCS_AUTO_UPGRADE: '0',
          UPGRADE_MARKER: upgradeMarker,
          FAKE_MARKER: serverMarker,
        }),
      },
    );
    try {
      await waitForHealth(port, 200);
      expect(markerCount(upgradeMarker)).toBe(0);
      expect(markerCount(serverMarker)).toBe(1);
    } finally {
      proc.child.kill('SIGTERM');
      await proc.wait();
      stopQuietly(proc.child);
    }
  });
});
