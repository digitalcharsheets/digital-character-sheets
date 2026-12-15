import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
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
  ROOT,
  stopQuietly,
  tempDir,
  waitUntil,
} from '@tests/support/launcher';

/**
 * ─── LANDMARK: LAUNCHER MENU BACKUP AND RESTORE ────────────────────────────
 * Меню лаунчера без реального pty: preload выставляет `isTTY` и заглушку
 * `setRawMode`, ввод идёт через pipe. Проверяется сквозной сценарий
 * «Бэкап» → «Восстановить» → «Выход» с настоящими `ops/dcs-backup.mjs` и
 * tar: старый data-dir переносится в `.before-restore-*` и не удаляется,
 * восстановленный каталог содержит данные бэкапа, а не записи после него.
 * Браузер не открывается (`--no-open`); сервер фейковый.
 */

afterAll(cleanupLauncherTemps);

const tarProbe = spawnSync('tar', ['--version'], { encoding: 'utf8' });
const hasTar = !tarProbe.error && tarProbe.status === 0;
if (!hasTar) {
  console.warn(
    'launcher-menu.test.ts: tar недоступен — сценарий меню пропущен',
  );
}

const FAKE_TTY = `// TTY без pty: меню видит терминал, ввод приходит из pipe.
process.stdin.isTTY = true;
process.stdout.isTTY = true;
process.stderr.isTTY = true;
if (typeof process.stdin.setRawMode !== 'function') {
  process.stdin.setRawMode = () => {};
}
if (typeof process.stdout.columns !== 'number') process.stdout.columns = 100;
`;

interface MenuProc {
  child: ChildProcess;
  send(text: string): void;
  out(): string;
  err(): string;
  waitFor(marker: string, count?: number): Promise<void>;
  waitExit(timeoutMs?: number): Promise<{ status: number | null }>;
}

function startMenu(
  launcher: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): MenuProc {
  const preload = path.join(tempDir('dcs fake-tty-'), 'fake-tty.cjs');
  fs.writeFileSync(preload, FAKE_TTY);
  const child = spawn(
    process.execPath,
    ['--require', preload, launcher, ...args],
    {
      cwd: path.dirname(launcher),
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    },
  );
  let out = '';
  let err = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    out += chunk.toString('utf8');
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8');
  });
  const occurrences = (marker: string): number => out.split(marker).length - 1;
  return {
    child,
    send: (text) => {
      child.stdin?.write(text);
    },
    out: () => out,
    err: () => err,
    waitFor: async (marker, count = 1) => {
      await waitUntil(
        () => occurrences(marker) >= count,
        `menu output ${marker} (${count})`,
        20_000,
      );
    },
    waitExit: (timeoutMs = 20_000) =>
      new Promise((resolve, reject) => {
        if (child.exitCode !== null) {
          resolve({ status: child.exitCode });
          return;
        }
        const timer = setTimeout(() => {
          stopQuietly(child);
          reject(new Error(`timeout waiting menu exit; stderr=${err}`));
        }, timeoutMs);
        child.once('close', (code) => {
          clearTimeout(timer);
          resolve({ status: code });
        });
      }),
  };
}

function seedDataDir(dataDir: string): void {
  fs.mkdirSync(path.join(dataDir, 'users', 'u1'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'users', 'u1', 'user.json'),
    '{"uid":"u1"}\n',
  );
  fs.writeFileSync(path.join(dataDir, 'old-file.txt'), 'from-backup\n');
  fs.writeFileSync(path.join(dataDir, '.session-secret'), 'secret\n');
}

describe('launcher: меню (бэкап и восстановление)', () => {
  it.skipIf(process.platform === 'win32' || !hasTar)(
    'бэкап → восстановление переносит старый data-dir и восстанавливает данные',
    async () => {
      const { appDir, launcher } = makeFakeApp('dcs menu app-');
      fs.mkdirSync(path.join(appDir, 'ops'));
      fs.copyFileSync(
        path.join(ROOT, 'scripts', 'dcs-backup.mjs'),
        path.join(appDir, 'ops', 'dcs-backup.mjs'),
      );
      // data-dir внутри отдельного корня: бэкапы (<data-dir>/../backups) и
      // .before-restore-* не попадают в общий os.tmpdir() и не смешиваются
      // с другими тестами/запусками.
      const root = tempDir('dcs menu root-');
      const dataDir = path.join(root, 'data');
      seedDataDir(dataDir);
      const port = await freePort();
      const proc = startMenu(
        launcher,
        ['--no-open', '--data-dir', dataDir, '--port', String(port)],
        baseEnv({ FAKE_PASSWORD }),
      );
      try {
        await proc.waitFor('Выбор (1–8):');
        expect(proc.out()).toContain('Digital Character Sheets запущен');
        expect(proc.out()).toContain(FAKE_PASSWORD);

        // 4) Бэкап: ops/dcs-backup.mjs создаёт tar.gz + sidecar в <data-dir>/../backups.
        proc.send('4\n');
        await proc.waitFor('Готово. Последний бэкап');
        await proc.waitFor('Выбор (1–8):', 2);
        const backupsDir = path.join(root, 'backups');
        const archives = fs
          .readdirSync(backupsDir)
          .filter((name) => /^dcs-backup-.*\.tar\.gz$/.test(name));
        expect(archives).toHaveLength(1);
        expect(
          fs.existsSync(path.join(backupsDir, `${archives[0]}.sha256`)),
        ).toBe(true);
        expect(proc.out()).toContain('backups');

        // Запись после бэкапа: в восстановленный каталог не попадёт, останется в старом.
        fs.writeFileSync(
          path.join(dataDir, 'after-backup.txt'),
          'after-backup\n',
        );

        // 5) Восстановить → номер 1 → подтверждение y.
        proc.send('5\n');
        await proc.waitFor('Номер бэкапа для восстановления');
        proc.send('1\n');
        await proc.waitFor('Восстановить? [y/N]');
        proc.send('y\n');
        await proc.waitFor('Готово: данные восстановлены');
        await proc.waitFor('Выбор (1–8):', 3);

        const before = fs
          .readdirSync(root)
          .filter((name) => name.startsWith('data.before-restore-'));
        expect(before).toHaveLength(1);
        const oldDir = path.join(root, before[0]);
        // Старый каталог сохранён целиком (не удалён).
        expect(fs.readFileSync(path.join(oldDir, 'old-file.txt'), 'utf8')).toBe(
          'from-backup\n',
        );
        expect(
          fs.readFileSync(path.join(oldDir, 'after-backup.txt'), 'utf8'),
        ).toBe('after-backup\n');
        expect(
          fs.existsSync(path.join(oldDir, 'users', 'u1', 'user.json')),
        ).toBe(true);
        expect(fs.existsSync(path.join(oldDir, '.session-secret'))).toBe(true);
        // Восстановлен снимок бэкапа: записи после бэкапа там нет.
        expect(
          fs.readFileSync(path.join(dataDir, 'old-file.txt'), 'utf8'),
        ).toBe('from-backup\n');
        expect(fs.existsSync(path.join(dataDir, 'after-backup.txt'))).toBe(
          false,
        );
        expect(
          fs.existsSync(path.join(dataDir, 'users', 'u1', 'user.json')),
        ).toBe(true);
        expect(fs.existsSync(path.join(dataDir, '.session-secret'))).toBe(true);
        // Восстановленный .instance.lock из «живого» бэкапа снят.
        expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
        expect(proc.out()).toContain('Старый каталог сохранён');
        expect(proc.out()).toContain('не удаляйте');

        // 8) Выход останавливает сервер и выходит 0.
        proc.send('8\n');
        const result = await proc.waitExit();
        expect(result.status).toBe(0);
        await waitUntil(async () => !(await portBusy(port)), 'port free');
        expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
      } finally {
        stopQuietly(proc.child);
      }
    },
  );
});
