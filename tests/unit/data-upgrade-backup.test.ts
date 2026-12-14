import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  createUpgradeWorkspace,
  INVITE_KEY_BASE64,
  makeLegacyProfile8,
  makeLegacySheet,
  plainSystem,
  readJsonFile,
  removeWorkspace,
  runUpgradeJson,
  snapshotTree,
  userPath,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Бэкап и запись: полный tar вне data-dir (hidden, 600/700, проверка
 * целостности), сбой бэкапа останавливает apply, сбой записи/маркера
 * истории — exit 1 без тихой потери, права файлов сохраняются.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

function seedProfileOnly(uid = newUid()): string {
  writeJsonFile(userPath(workspace.dataDir, uid), makeLegacyProfile8(uid));
  return uid;
}

const applyArgs = (extra: string[] = []) => [
  '--apply',
  '--data-dir',
  workspace.dataDir,
  ...extra,
];

const tarList = (archive: string): string[] => {
  const result = spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' });
  expect(result.status).toBe(0);
  return result.stdout.split('\n').filter(Boolean);
};

describe('полный tar-бэкап перед apply', () => {
  it('лежит вне data-dir, mode 600, включает hidden-файлы и проверяется tar -tzf', () => {
    const uid = seedProfileOnly();
    writeJsonFile(path.join(workspace.dataDir, '.state', 'rate-limit.json'), {
      version: 1,
    });

    const run = runUpgradeJson(applyArgs(['--invite-key', INVITE_KEY_BASE64]));
    expect(run.status).toBe(0);
    const archive = run.json.backup.path as string;
    expect(path.isAbsolute(archive)).toBe(true);
    expect(archive.startsWith(workspace.dataDir + path.sep)).toBe(false);
    expect(path.dirname(archive)).toBe(workspace.root);
    expect(fs.statSync(archive).mode & 0o777).toBe(0o600);
    expect(fs.statSync(archive).size).toBe(run.json.backup.bytes);
    expect(run.json.backup.entries).toBeGreaterThan(0);

    const entries = tarList(archive);
    expect(entries).toContain('./users/' + uid + '/user.json');
    expect(entries).toContain('./.state/rate-limit.json');
    expect(entries).toContain('./');
  });

  it('включает секреты data-dir, но не печатает их содержимое и не меняет их', () => {
    seedProfileOnly();
    const secretFile = path.join(workspace.dataDir, '.session-secret');
    fs.writeFileSync(secretFile, `${'secret-value-do-not-print'.repeat(2)}\n`, {
      mode: 0o600,
    });
    const before = snapshotTree(workspace.dataDir);
    const run = runUpgradeJson(applyArgs());
    expect(run.status).toBe(0);

    const entries = tarList(run.json.backup.path);
    expect(entries).toContain('./.session-secret');
    expect(run.stdout + run.stderr).not.toContain('secret-value-do-not-print');

    const after = snapshotTree(workspace.dataDir);
    const secretBefore = before.find(
      (entry) => entry.path === '.session-secret',
    );
    const secretAfter = after.find((entry) => entry.path === '.session-secret');
    expect(secretAfter).toEqual(secretBefore);
  });

  it('--backup-dir создаёт каталог 700 и кладёт архив 600 внутрь', () => {
    seedProfileOnly();
    const backupDir = path.join(workspace.root, 'backups');
    const run = runUpgradeJson(applyArgs(['--backup-dir', backupDir]));
    expect(run.status).toBe(0);
    expect(path.dirname(run.json.backup.path)).toBe(backupDir);
    expect(fs.statSync(backupDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(run.json.backup.path).mode & 0o777).toBe(0o600);
    expect(run.json.backup.dirMode).toBe('0700');
    expect(fs.existsSync(run.json.backup.path)).toBe(true);
  });

  it('сбой бэкапа (--backup-dir — файл) останавливает apply: exit 1, данных не трогает', () => {
    seedProfileOnly();
    const notDir = path.join(workspace.root, 'not-a-dir');
    fs.writeFileSync(notDir, 'x');
    const beforeData = snapshotTree(workspace.dataDir);
    const beforeRoot = fs.readdirSync(workspace.root).sort();

    const run = runUpgradeJson(applyArgs(['--backup-dir', notDir]));
    expect(run.status).toBe(1);
    expect(run.json.ok).toBe(false);
    expect(run.json.backup).toBeNull();
    expect(run.json.errors).toHaveLength(1);
    expect(run.json.errors[0].message).toContain('бэкап');
    expect(run.json.counts.applied).toBe(0);
    expect(snapshotTree(workspace.dataDir)).toEqual(beforeData);
    expect(fs.readdirSync(workspace.root).sort()).toEqual(beforeRoot);
  });

  it('каталог бэкапа внутри data-dir запрещён: exit 1 без записи и без создания каталога', () => {
    seedProfileOnly();
    const inside = path.join(workspace.dataDir, 'backups');
    const beforeData = snapshotTree(workspace.dataDir);

    const run = runUpgradeJson(applyArgs(['--backup-dir', inside]));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('внутри data-dir');
    expect(snapshotTree(workspace.dataDir)).toEqual(beforeData);
    expect(fs.existsSync(inside)).toBe(false);
  });
});

describe('сбой записи и атомарность', () => {
  it('.bak-каталог на месте файла: apply — exit 1, файл не изменён, temp убран', () => {
    const uid = seedProfileOnly();
    const bakDir = `${userPath(workspace.dataDir, uid)}.bak`;
    fs.mkdirSync(bakDir);
    const before = fs.readFileSync(userPath(workspace.dataDir, uid), 'utf8');

    const run = runUpgradeJson(applyArgs());
    expect(run.status).toBe(1);
    expect(run.json.ok).toBe(false);
    expect(run.json.errors[0].path).toBe(`users/${uid}/user.json`);
    expect(run.json.errors[0].message).toContain('записать');
    expect(run.json.counts.applied).toBe(0);
    expect(run.json.changes[0]).toMatchObject({
      applied: false,
      status: 'failed',
    });
    expect(run.json.backup.path).toBeTruthy();
    expect(fs.readFileSync(userPath(workspace.dataDir, uid), 'utf8')).toBe(
      before,
    );
    expect(fs.existsSync(bakDir)).toBe(true);

    const leftovers = snapshotTree(workspace.dataDir)
      .filter((entry) => entry.type === 'file')
      .filter((entry) => entry.path.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });

  it('сбой записи на втором файле останавливает остальные и отражает статусы', () => {
    const firstUid = 'aaaaaaaa-1111-4111-8111-111111111111';
    const secondUid = 'bbbbbbbb-2222-4222-8222-222222222222';
    const thirdUid = 'cccccccc-3333-4333-8333-333333333333';
    seedProfileOnly(firstUid);
    seedProfileOnly(secondUid);
    seedProfileOnly(thirdUid);
    fs.mkdirSync(`${userPath(workspace.dataDir, secondUid)}.bak`);

    const run = runUpgradeJson(applyArgs());
    expect(run.status).toBe(1);
    const changes = run.json.changes as Array<Record<string, unknown>>;
    expect(changes.map((change) => change.status)).toEqual([
      'applied',
      'failed',
      'pending',
    ]);
    expect(run.json.counts.applied).toBe(1);
    expect(
      readJsonFile<Record<string, unknown>>(
        userPath(workspace.dataDir, firstUid),
      ).schemaVersion,
    ).toBe(9);
    expect(
      readJsonFile<Record<string, unknown>>(
        userPath(workspace.dataDir, secondUid),
      ).schemaVersion,
    ).toBe(8);
    expect(
      readJsonFile<Record<string, unknown>>(
        userPath(workspace.dataDir, thirdUid),
      ).schemaVersion,
    ).toBe(8);
  });

  it('сбой маркера history: лист уже записан, exit 1, ошибка указывает history', () => {
    const uid = seedProfileOnly();
    const sheetId = 'char-1';
    const root = path.join(workspace.dataDir, 'users', uid);
    const system = plainSystem();
    writeJsonFile(
      path.join(root, 'characters', `${sheetId}.json`),
      makeLegacySheet(system, { id: sheetId }),
    );
    // Заглушка-каталог на месте файла истории: запись листа пройдёт, маркер — нет.
    fs.mkdirSync(path.join(root, 'history', `${sheetId}.jsonl`), {
      recursive: true,
    });

    const run = runUpgradeJson(applyArgs());
    expect(run.status).toBe(1);
    expect(run.json.errors).toHaveLength(1);
    expect(run.json.errors[0].path).toContain('history');
    expect(run.json.errors[0].message).toContain('маркер');
    const sheet = readJsonFile<Record<string, unknown>>(
      path.join(root, 'characters', `${sheetId}.json`),
    );
    expect(sheet.schemaVersion).toBe(system.targetVersion);
    // Маркер сорвался — до профиля очередь не дошла (порядок обхода: characters → user.json).
    expect(
      readJsonFile<Record<string, unknown>>(path.join(root, 'user.json'))
        .schemaVersion,
    ).toBe(8);
    const changes = run.json.changes as Array<Record<string, unknown>>;
    expect(changes[0]).toMatchObject({ kind: 'character', applied: true });
    expect(changes[0].details).toMatchObject({ historyMarker: 'failed' });
    expect(changes[1]).toMatchObject({ kind: 'profile', status: 'pending' });
  });

  it('режим файла (600) сохраняется при атомарной записи', () => {
    const uid = '3b4462d0-1111-4111-8111-111111111111';
    const file = userPath(workspace.dataDir, uid);
    writeJsonFile(file, makeLegacyProfile8(uid));
    fs.chmodSync(file, 0o600);

    const run = runUpgradeJson(applyArgs());
    expect(run.status).toBe(0);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.statSync(`${file}.bak`).mode & 0o777).toBe(0o600);

    const leftovers = snapshotTree(workspace.dataDir)
      .filter((entry) => entry.type === 'file')
      .filter((entry) => entry.path.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });
});
