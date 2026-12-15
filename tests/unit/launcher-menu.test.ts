import { spawnSync } from 'node:child_process';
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
  startLauncher,
  startMenuLauncher,
  stopQuietly,
  tempDir,
  waitForHealth,
  waitForOutput,
  waitUntil,
  type Launcher,
} from '@tests/support/launcher';

import * as launcherRaw from '../../scripts/launcher.mjs';

/**
 * ─── LANDMARK: LAUNCHER MENU BACKUP AND RESTORE ────────────────────────────
 * Меню лаунчера без реального pty: preload выставляет `isTTY` и заглушку
 * `setRawMode`, ввод идёт через pipe. Проверяется сквозной сценарий
 * «Бэкап» → «Восстановить» → «Выход» с настоящими `ops/dcs-backup.mjs` и
 * tar: старый data-dir переносится в `.before-restore-*` и не удаляется,
 * восстановленный каталог содержит данные бэкапа, а не записи после него.
 * Отдельно — напоминание о бэкапе: показ на N-м запуске, сброс счётчика
 * меню «Бэкап» и отсутствие напоминания на следующем N-м запуске.
 * Браузер не открывается (`--no-open`); сервер фейковый.
 */

const launcher = launcherRaw as unknown as Launcher;

afterAll(cleanupLauncherTemps);

const tarProbe = spawnSync('tar', ['--version'], { encoding: 'utf8' });
const hasTar = !tarProbe.error && tarProbe.status === 0;
if (!hasTar) {
  console.warn(
    'launcher-menu.test.ts: tar недоступен — сценарий меню пропущен',
  );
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

function copyBackupScript(appDir: string): void {
  fs.mkdirSync(path.join(appDir, 'ops'));
  fs.copyFileSync(
    path.join(ROOT, 'scripts', 'dcs-backup.mjs'),
    path.join(appDir, 'ops', 'dcs-backup.mjs'),
  );
}

function readState(dataDir: string): {
  port: number;
  version: string;
  updatedAt: string;
  backup: {
    launches: number;
    lastReminderAt?: string;
    lastBackupAt?: string;
  };
} {
  return JSON.parse(
    fs.readFileSync(path.join(dataDir, 'launcher.json'), 'utf8'),
  );
}

describe('launcher: меню (бэкап и восстановление)', () => {
  it.skipIf(process.platform === 'win32' || !hasTar)(
    'бэкап → восстановление переносит старый data-dir и восстанавливает данные',
    async () => {
      const { appDir, launcher: launcherPath } = makeFakeApp('dcs menu app-');
      copyBackupScript(appDir);
      // data-dir внутри отдельного корня: бэкапы (<data-dir>/../backups) и
      // .before-restore-* не попадают в общий os.tmpdir() и не смешиваются
      // с другими тестами/запусками.
      const root = tempDir('dcs menu root-');
      const dataDir = path.join(root, 'data');
      seedDataDir(dataDir);
      const port = await freePort();
      const proc = startMenuLauncher(
        launcherPath,
        ['--no-open', '--data-dir', dataDir, '--port', String(port)],
        { env: baseEnv({ FAKE_PASSWORD }) },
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
        // Успешный бэкап фиксирует lastBackupAt и сбрасывает счётчик запусков.
        const afterBackup = readState(dataDir);
        expect(afterBackup.port).toBe(port);
        expect(afterBackup.backup.launches).toBe(0);
        expect(afterBackup.backup.lastBackupAt).toMatch(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        );
        expect(afterBackup.backup.lastReminderAt).toBeUndefined();
        expect(JSON.stringify(afterBackup)).not.toContain(FAKE_PASSWORD);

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
        // «Восстановить» тоже обновляет lastBackupAt поверх восстановленного
        // launcher.json и сбрасывает счётчик/напоминание.
        const afterRestore = readState(dataDir);
        expect(afterRestore.port).toBe(port);
        expect(afterRestore.backup.launches).toBe(0);
        expect(afterRestore.backup.lastBackupAt).toMatch(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        );
        expect(afterRestore.backup.lastReminderAt).toBeUndefined();
        expect(JSON.stringify(afterRestore)).not.toContain(FAKE_PASSWORD);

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

  it.skipIf(process.platform === 'win32' || !hasTar)(
    'напоминание: показ на N-м запуске, сброс меню «Бэкап», тишина на следующем N-м',
    async () => {
      const EVERY = launcher.BACKUP_REMINDER_EVERY;
      const { appDir, launcher: launcherPath } = makeFakeApp('dcs remind app-');
      copyBackupScript(appDir);
      const root = tempDir('dcs remind root-');
      const dataDir = path.join(root, 'data');
      seedDataDir(dataDir);
      const port = await freePort();
      // 9 успешных запусков «до»: следующий, N-й, обязан напомнить о бэкапе.
      fs.writeFileSync(
        path.join(dataDir, 'launcher.json'),
        `${JSON.stringify(
          {
            port,
            version: '9.9.9',
            updatedAt: new Date().toISOString(),
            backup: { launches: EVERY - 1 },
          },
          null,
          2,
        )}\n`,
      );

      const proc = startMenuLauncher(
        launcherPath,
        ['--no-open', '--data-dir', dataDir, '--port', String(port)],
        { env: baseEnv({ FAKE_PASSWORD }) },
      );
      let backupAt: string | undefined;
      try {
        await proc.waitFor('Выбор (1–8):');
        expect(proc.out()).toContain('Digital Character Sheets запущен');
        expect(proc.out()).toContain('пора сделать бэкап');
        const atReminder = readState(dataDir);
        expect(atReminder.backup.launches).toBe(EVERY);
        expect(atReminder.backup.lastReminderAt).toMatch(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        );
        expect(atReminder.backup.lastBackupAt).toBeUndefined();

        // 4) Бэкап: счётчик и reminder сброшены, lastBackupAt — свежий.
        proc.send('4\n');
        await proc.waitFor('Готово. Последний бэкап');
        await proc.waitFor('Выбор (1–8):', 2);
        const afterBackup = readState(dataDir);
        expect(afterBackup.backup.launches).toBe(0);
        expect(afterBackup.backup.lastReminderAt).toBeUndefined();
        expect(afterBackup.backup.lastBackupAt).toBeTruthy();
        backupAt = afterBackup.backup.lastBackupAt;

        proc.send('8\n');
        const exited = await proc.waitExit();
        expect(exited.status).toBe(0);
        await waitUntil(async () => !(await portBusy(port)), 'port free');
      } finally {
        stopQuietly(proc.child);
      }

      // Десять новых успешных запусков после бэкапа: на N-м напоминания нет,
      // потому что lastBackupAt свежий (меню «Бэкап» его только что обновило).
      let lastStdout = '';
      for (let index = 1; index <= EVERY; index += 1) {
        const run = startLauncher(
          launcherPath,
          ['--headless', '--data-dir', dataDir, '--port', String(port)],
          { env: baseEnv({ FAKE_PASSWORD }) },
        );
        try {
          await waitForHealth(port, 200);
          await waitForOutput(run, 'Сервер работает в foreground');
          await waitUntil(
            () => readState(dataDir).backup.launches === index,
            `launches ${index}`,
          );
          lastStdout = run.stdout();
          expect(lastStdout, `launch ${index}`).not.toContain(
            'пора сделать бэкап',
          );
        } finally {
          run.child.kill('SIGTERM');
          await run.wait();
          stopQuietly(run.child);
        }
        await waitUntil(async () => !(await portBusy(port)), 'port free');
      }
      const afterRuns = readState(dataDir);
      expect(afterRuns.backup.launches).toBe(EVERY);
      expect(afterRuns.backup.lastReminderAt).toBeUndefined();
      expect(afterRuns.backup.lastBackupAt).toBe(backupAt);
      expect(lastStdout).toContain('Digital Character Sheets запущен');
    },
  );
});
