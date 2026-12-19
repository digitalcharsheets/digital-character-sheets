import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  createUpgradeWorkspace,
  INVITE_KEY_BASE64,
  makeLegacyProfile8,
  makeSharesFile,
  readJsonFile,
  removeWorkspace,
  runUpgrade,
  runUpgradeJson,
  seedBaselineUser,
  snapshotTree,
  userPath,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * `--auto` — режим точек запуска: старые данные применяются с бэкапом,
 * актуальные остаются нетронутыми и дают короткий ответ, ошибки и живой
 * .instance.lock отменяют запись. DCS_AUTO_UPGRADE=0 отключает режим.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

function seedLegacy(): string {
  const uid = newUid();
  writeJsonFile(userPath(workspace.dataDir, uid), makeLegacyProfile8(uid));
  return uid;
}

describe('--auto: применение и актуальные данные', () => {
  it('старые данные преобразуются с бэкапом, exit 0, mode auto', () => {
    const uid = seedLegacy();
    const run = runUpgradeJson([
      '--auto',
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      INVITE_KEY_BASE64,
    ]);
    expect(run.status, run.stderr).toBe(0);
    expect(run.json.mode).toBe('auto');
    expect(run.json.auto).toBe(true);
    expect(run.json.counts.applied).toBe(1);
    expect(run.json.backup).toMatchObject({ entries: expect.any(Number) });
    expect(run.json.backup.path.startsWith(workspace.dataDir + path.sep)).toBe(
      false,
    );
    expect(
      readJsonFile<Record<string, unknown>>(userPath(workspace.dataDir, uid))
        .schemaVersion,
    ).toBe(9);
  });

  it('на baseline — exit 0, бэкапа нет, человекочитаемый ответ короткий', () => {
    seedBaselineUser(workspace, newUid());
    const json = runUpgradeJson(['--auto', '--data-dir', workspace.dataDir]);
    expect(json.status, json.stderr).toBe(0);
    expect(json.json.mode).toBe('auto');
    expect(json.json.changes).toEqual([]);
    expect(json.json.backup).toBeNull();

    const human = runUpgrade(['--auto', '--data-dir', workspace.dataDir]);
    expect(human.status).toBe(0);
    expect(human.stdout).toContain('уже на целевой версии; изменений нет');
    expect(human.stdout).not.toContain('DRY-RUN');
    expect(human.stdout).not.toContain('Без изменений');
  });

  it('нет каталога данных — exit 0 и пропуск, файлы не создаются', () => {
    const missing = path.join(workspace.root, 'not-yet');
    const run = runUpgrade(['--auto', '--data-dir', missing]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('ещё не создан');
    expect(fs.existsSync(missing)).toBe(false);
  });

  it('DCS_AUTO_UPGRADE=0 отключает режим и ничего не пишет', () => {
    seedLegacy();
    const before = snapshotTree(workspace.root);
    const run = runUpgrade(['--auto', '--data-dir', workspace.dataDir], {
      env: { DCS_AUTO_UPGRADE: '0' },
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('DCS_AUTO_UPGRADE=0');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.readdirSync(workspace.root)).toEqual(['data']);
  });
});

describe('--auto: отказ без записи', () => {
  it('ошибки в данных отменяют применение (exit 1), бэкапа нет', () => {
    seedLegacy();
    writeJsonFile(path.join(workspace.dataDir, 'shares.json'), {
      ...makeSharesFile(newUid()),
      version: 2,
    });
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(['--auto', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(1);
    expect(run.json.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'shares.json' }),
      ]),
    );
    expect(run.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('живой .instance.lock отменяет auto с изменениями, лок не меняется', () => {
    seedLegacy();
    fs.writeFileSync(
      path.join(workspace.dataDir, '.instance.lock'),
      JSON.stringify({ pid: process.pid }),
    );
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(['--auto', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('занят живым процессом');
    expect(snapshotTree(workspace.root)).toEqual(before);
  });
});

describe('--auto: каталог бэкапа из окружения', () => {
  it('DCS_BACKUP_DIR используется, если --backup-dir не передан', () => {
    seedLegacy();
    const backupDir = path.join(workspace.root, 'backups');
    const run = runUpgradeJson(['--auto', '--data-dir', workspace.dataDir], {
      env: { DCS_BACKUP_DIR: backupDir },
    });
    expect(run.status, run.stderr).toBe(0);
    expect(run.json.backup.path.startsWith(backupDir + path.sep)).toBe(true);
    expect(fs.statSync(backupDir).mode & 0o777).toBe(0o700);
  });
});

describe('--auto: аргументы', () => {
  it('сочетание с --apply/--dry-run — ошибка', () => {
    for (const mode of ['--apply', '--dry-run']) {
      const run = runUpgrade(['--auto', mode, '--data-dir', workspace.dataDir]);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('--auto нельзя сочетать');
    }
  });
});
