import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  cleanupLauncherTemps,
  expectOpsError,
  expectPreflightUntouched,
  makeOpsFixture,
  PRE_BACKUP_NAME,
} from '@tests/support/desktop-ops';

import { collectManifest, moveData } from '../../scripts/desktop-ops.mjs';

/**
 * ─── LANDMARK: DESKTOP OPS MOVE PREFLIGHT ──────────────────────────────────
 * Отказы preflight до остановки сервера и записи журнала: занятая цель,
 * недопустимый путь, нехватка места на общем/отдельном томе, сетевой или
 * съёмный том. Ни `stopServer`, ни `dcs-backup` при этом не вызываются,
 * `desktop.json` и данные не меняются. Отдельно — нехватка места, которая
 * обнаружилась уже после пре-бэкапа.
 */

afterAll(cleanupLauncherTemps);

describe('desktop-ops: moveData — preflight отказов', () => {
  it('занятая цель (data или backups) — target_not_empty, сервер не останавливается', async () => {
    for (const which of ['data', 'backups'] as const) {
      const f = makeOpsFixture({ label: `busy-${which}` });
      const busyDir = which === 'data' ? f.targetDataDir : f.targetBackupDir;
      fs.mkdirSync(busyDir, { recursive: true });
      fs.writeFileSync(path.join(busyDir, 'чужой.txt'), 'x');
      const error = await expectOpsError(() => moveData(f.options()));
      expect(error.code, which).toBe('target_not_empty');
      expectPreflightUntouched(f);
      expect(fs.existsSync(path.join(busyDir, 'чужой.txt'))).toBe(true);
      if (which === 'data') {
        expect(fs.existsSync(f.targetBackupDir)).toBe(false);
      }
    }
  });

  it('цель внутри источника/внутри app/системная — invalid_path до остановки и журнала', async () => {
    const cases: Array<
      [string, (f: ReturnType<typeof makeOpsFixture>) => string, RegExp]
    > = [
      [
        'внутри источника',
        (f) => path.join(f.dataDir, 'новая папка'),
        /совпадать|вложен/,
      ],
      ['внутри app', (f) => path.join(f.appDir, 'data'), /папки приложения/],
      ['корень', () => '/', /корнем/],
      ['системный', () => '/etc/dcs-data', /системным/],
    ];
    for (const [label, target, pattern] of cases) {
      const f = makeOpsFixture({ label: 'invalid' });
      const error = await expectOpsError(() =>
        moveData(f.options({ targetDataDir: target(f) })),
      );
      expect(error.code, label).toBe('invalid_path');
      expect(error.message, label).toMatch(pattern);
      expectPreflightUntouched(f);
    }
  });

  it('нехватка места на общем томе, отдельном томе бэкапов и через statfs — not_enough_space', async () => {
    const f = makeOpsFixture({ label: 'space' });
    const dataBytes = collectManifest(f.dataDir).totalBytes;
    const backupBytes = collectManifest(f.backupDir).totalBytes;
    const error = await expectOpsError(() =>
      moveData(f.options({ freeBytes: () => dataBytes + backupBytes - 1 })),
    );
    expect(error.code).toBe('not_enough_space');
    expect(error.message).toMatch(/нужно .* доступно/);
    expectPreflightUntouched(f);

    const separate = makeOpsFixture({ label: 'space-backup' });
    const separateBackups = path.join(separate.root, 'другой том', 'backups');
    const errorBackup = await expectOpsError(() =>
      moveData(
        separate.options({
          targetBackupDir: separateBackups,
          inspectTargetVolume: (target: string) => ({
            ok: true,
            kind: 'fixed',
            root: target.includes('другой том') ? 'E:\\' : 'D:\\',
          }),
          freeBytes: (target: string) =>
            target.includes('другой том') ? backupBytes - 1 : 100 * 1024 * 1024,
        }),
      ),
    );
    expect(errorBackup.code).toBe('not_enough_space');
    expect(errorBackup.message).toMatch(/бэкапов/);
    expectPreflightUntouched(separate);

    // Свободное место можно отдать через инжектируемый statfs (без freeBytes).
    const statfsFixture = makeOpsFixture({ label: 'space-statfs' });
    const errorStatfs = await expectOpsError(() =>
      moveData(
        statfsFixture.options({
          freeBytes: undefined,
          statfs: () => ({ bsize: 1, bavail: 1 }),
        }),
      ),
    );
    expect(errorStatfs.code).toBe('not_enough_space');
    expectPreflightUntouched(statfsFixture);
  });

  it('место закончилось после пре-бэкапа: not_enough_space, старый сервер возвращён, копия не начата', async () => {
    const f = makeOpsFixture({ label: 'space-after-backup' });
    let freeCalls = 0;
    const error = await expectOpsError(() =>
      moveData(
        f.options({
          freeBytes: () => {
            freeCalls += 1;
            // Preflight видит место, после пре-бэкапа — уже нет.
            return freeCalls === 1 ? 100 * 1024 * 1024 : 1;
          },
        }),
      ),
    );
    expect(error.code).toBe('not_enough_space');
    expect(freeCalls).toBe(2);
    expect(f.lifecycle).toEqual(['stop', 'start', 'health']);
    expect(f.spawnCalls).toHaveLength(1);
    // Старые данные и пре-бэкап на месте; новая цель не создавалась.
    expect(f.oldDataIntact()).toBe(true);
    expect(fs.existsSync(path.join(f.backupDir, PRE_BACKUP_NAME))).toBe(true);
    expect(fs.existsSync(f.targetDataDir)).toBe(false);
    expect(fs.existsSync(f.targetBackupDir)).toBe(false);
    expect(f.readSettings()).toEqual(f.oldSettings);
    expect(f.readJournal().phase).toBe('rolled_back');
  });

  it('сетевой/съёмный том цели — invalid_path; сервер не останавливается', async () => {
    for (const kind of ['network', 'removable'] as const) {
      const f = makeOpsFixture({ label: kind });
      const error = await expectOpsError(() =>
        moveData(
          f.options({
            inspectTargetVolume: () => ({
              ok: false,
              kind,
              message: `${kind}: перенос только на локальный фиксированный диск`,
            }),
          }),
        ),
      );
      expect(error.code).toBe('invalid_path');
      expect(error.message).toMatch(/фиксированный/);
      expectPreflightUntouched(f);
    }
  });
});
