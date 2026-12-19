import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createUpgradeWorkspace,
  INVITE_KEY_BASE64,
  partyPath,
  PROFILE_EMAIL,
  PROFILE_EMAIL_USERNAME,
  PROFILE_PASSWORD,
  PROFILE_PLAINTEXT_PHRASE,
  readJsonFile,
  removeWorkspace,
  runUpgrade,
  runUpgradeJson,
  scenePath,
  seedUpgradeFixture,
  SESSION_SECRET,
  snapshotTree,
  userPath,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';
import { sha256 } from '@tests/support/hash';

/**
 * CLI-контракт `data:upgrade`: dry-run по умолчанию и его код 2, apply с
 * бэкапом и `.bak`, коды 0/1, отчёт, идемпотентность, выбор data-dir.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

function seed(inviteKey = INVITE_KEY_BASE64) {
  writeJsonFile(
    userPath(workspace.dataDir, '3b4462d0-1111-4111-8111-111111111111'),
    {
      schemaVersion: 8,
      uid: '3b4462d0-1111-4111-8111-111111111111',
      email: PROFILE_EMAIL,
      displayName: 'Legacy Hero',
      passwordHash: sha256(PROFILE_PASSWORD),
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      recoveryPhrase: PROFILE_PLAINTEXT_PHRASE,
      originalFirebaseId: 'legacy-firebase-doc',
    },
  );
  return inviteKey;
}

describe('CLI: справка и аргументы', () => {
  it('--help печатает флаги и выходит с кодом 0, ничего не трогая', () => {
    const run = runUpgrade(['--help']);
    expect(run.status).toBe(0);
    for (const flag of [
      '--dry-run',
      '--apply',
      '--auto',
      '--data-dir',
      '--invite-key',
      '--backup-dir',
      '--json',
      '--help',
    ]) {
      expect(run.stdout).toContain(flag);
    }
    // Справка называет целевую версию сцен — v11 (v1–v10 → 11).
    expect(run.stdout).toContain('сцены v11');
    expect(run.stderr).toBe('');
  });

  it('неизвестный флаг и конфликт --apply/--dry-run — exit 1', () => {
    const unknown = runUpgrade(['--nope']);
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('Неизвестный аргумент');

    const both = runUpgrade([
      '--apply',
      '--dry-run',
      '--data-dir',
      workspace.dataDir,
    ]);
    expect(both.status).toBe(1);
    expect(both.stderr).toContain('взаимоисключающие');

    const missing = runUpgrade(['--data-dir']);
    expect(missing.status).toBe(1);
  });

  it('нет каталога данных — exit 1; пустой data-dir — no-op exit 0', () => {
    const missing = runUpgrade([
      '--data-dir',
      path.join(workspace.root, 'nope'),
    ]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('нет каталога данных');

    fs.mkdirSync(workspace.dataDir, { recursive: true });
    const empty = runUpgradeJson(['--data-dir', workspace.dataDir]);
    expect(empty.status).toBe(0);
    expect(empty.json.changes).toEqual([]);
    expect(empty.json.counts.errors).toBe(0);
  });
});

describe('dry-run по умолчанию', () => {
  it('находит изменения (exit 2), ничего не пишет и не делает бэкап', () => {
    seed();
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson([
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      INVITE_KEY_BASE64,
    ]);
    expect(run.status).toBe(2);
    expect(run.json.mode).toBe('dry-run');
    expect(run.json.ok).toBe(true);
    expect(run.json.changes).toHaveLength(1);
    expect(run.json.changes[0]).toMatchObject({
      kind: 'profile',
      path: 'users/3b4462d0-1111-4111-8111-111111111111/user.json',
      fromVersion: 8,
      toVersion: 9,
      applied: false,
    });
    expect(run.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.readdirSync(workspace.root)).toEqual(['data']);
  });

  it('явный --dry-run не пишет; человекочитаемый отчёт содержит план и предупреждение', () => {
    seed();
    const before = snapshotTree(workspace.root);
    const run = runUpgrade(['--dry-run', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(2);
    expect(run.stdout).toContain('DRY-RUN');
    expect(run.stdout).toContain('user.json');
    expect(run.stdout).toContain('8 → 9');
    expect(run.stdout).toContain('email → username');
    expect(run.stdout).toContain('recovery-фраза → scrypt');
    expect(run.stdout).toContain('преобразования:');
    expect(run.stdout).toContain('invite очищено 0');
    expect(run.stdout).toContain('--apply');
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('на baseline (целевые версии) — exit 0, изменений нет', () => {
    writeJsonFile(
      userPath(workspace.dataDir, '3b4462d0-1111-4111-8111-111111111111'),
      {
        schemaVersion: 9,
        uid: '3b4462d0-1111-4111-8111-111111111111',
        username: PROFILE_EMAIL_USERNAME,
        displayName: 'Hero',
        passwordHash: sha256(PROFILE_PASSWORD),
        role: 'user',
        isBlocked: false,
        emailOtpEnabled: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    );
    const run = runUpgradeJson(['--data-dir', workspace.dataDir]);
    expect(run.status).toBe(0);
    expect(run.json.changes).toEqual([]);
    expect(run.json.counts.profiles).toMatchObject({
      scanned: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(run.json.backup).toBeNull();
  });
});

describe('apply и отчёт', () => {
  it('пишет только изменённое, делает полный бэкап и .bak', () => {
    writeJsonFile(
      userPath(workspace.dataDir, '3b4462d0-1111-4111-8111-111111111111'),
      {
        schemaVersion: 8,
        uid: '3b4462d0-1111-4111-8111-111111111111',
        email: PROFILE_EMAIL,
        displayName: 'Legacy Hero',
        passwordHash: sha256(PROFILE_PASSWORD),
        role: 'user',
        isBlocked: false,
        emailOtpEnabled: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        recoveryPhrase: PROFILE_PLAINTEXT_PHRASE,
      },
    );
    const run = runUpgradeJson([
      '--apply',
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      INVITE_KEY_BASE64,
    ]);
    expect(run.status).toBe(0);
    expect(run.json.ok).toBe(true);
    expect(run.json.mode).toBe('apply');
    expect(run.json.backup).toMatchObject({ entries: expect.any(Number) });
    expect(run.json.backup.path.startsWith(workspace.root)).toBe(true);
    expect(run.json.backup.path.startsWith(workspace.dataDir + path.sep)).toBe(
      false,
    );
    expect(fs.statSync(run.json.backup.path).mode & 0o777).toBe(0o600);
    expect(run.json.counts).toMatchObject({
      changes: 1,
      applied: 1,
      bakFiles: 1,
      errors: 0,
      legacyFieldsRemoved: 1,
    });

    const uid = '3b4462d0-1111-4111-8111-111111111111';
    const user = readJsonFile<Record<string, unknown>>(
      userPath(workspace.dataDir, uid),
    );
    expect(user.schemaVersion).toBe(9);
    expect(user.username).toBe(PROFILE_EMAIL_USERNAME);
    expect(user.email).toBeUndefined();
    expect(user.recoveryPhrase).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(user.passwordHash).toBe(sha256(PROFILE_PASSWORD));

    const bak = readJsonFile<Record<string, unknown>>(
      userPath(workspace.dataDir, uid) + '.bak',
    );
    expect(bak.schemaVersion).toBe(8);
    expect(bak.email).toBe(PROFILE_EMAIL);
    expect(bak.recoveryPhrase).toBe(PROFILE_PLAINTEXT_PHRASE);

    // Ничего не напечатано из содержимого/секретов.
    const text = run.stdout + run.stderr;
    for (const secret of [
      PROFILE_EMAIL,
      PROFILE_PASSWORD,
      PROFILE_PLAINTEXT_PHRASE,
      sha256(PROFILE_PASSWORD),
      SESSION_SECRET,
      INVITE_KEY_BASE64,
      'legacy-firebase-doc',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('повторный запуск идемпотентен: dry-run и apply — 0 изменений, новых файлов нет', () => {
    const fixture = seedUpgradeFixture(workspace);
    const args = [
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      INVITE_KEY_BASE64,
    ];
    const first = runUpgradeJson(['--apply', ...args]);
    expect(first.status).toBe(0);
    expect(first.json.counts.changes).toBe(8);
    expect(first.json.counts.historyMarkers).toBe(4);
    expect(first.json.counts.bakFiles).toBe(8);
    expect(first.json.counts).toMatchObject({
      legacyFieldsRemoved: 40,
      rankChoicesTransferred: 2,
      invitesKept: 1,
      displaysKept: 1,
      invitesCleared: 0,
      displaysCleared: 0,
      chaptersCreated: 1,
      scenesMigrated: 1,
    });

    const afterApply = snapshotTree(workspace.dataDir);
    const backupsAfterApply = fs
      .readdirSync(workspace.root)
      .filter((name) => name.includes('upgrade-backup'));

    const dry = runUpgradeJson(args);
    expect(dry.status).toBe(0);
    expect(dry.json.changes).toEqual([]);
    expect(dry.json.counts.profiles.changed).toBe(0);
    expect(dry.json.counts.characters.changed).toBe(0);
    expect(dry.json.counts.scenes.changed).toBe(0);
    expect(dry.json.counts.parties.changed).toBe(0);
    expect(snapshotTree(workspace.dataDir)).toEqual(afterApply);

    const second = runUpgradeJson(['--apply', ...args]);
    expect(second.status).toBe(0);
    expect(second.json.changes).toEqual([]);
    expect(second.json.backup).toBeNull();
    expect(snapshotTree(workspace.dataDir)).toEqual(afterApply);
    expect(
      fs
        .readdirSync(workspace.root)
        .filter((name) => name.includes('upgrade-backup')),
    ).toEqual(backupsAfterApply);

    // Лист получил маркер migration и rev+1; шаблон результата валиден.
    const history = fs.readFileSync(
      path.join(
        workspace.dataDir,
        'users',
        fixture.uidScrypt,
        'history',
        `${fixture.rankSheetId}.jsonl`,
      ),
      'utf8',
    );
    const lines = history
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      v: 1,
      source: 'migration',
      changes: [],
      summary: { changed: 0, added: 0, removed: 0, bulk: 0 },
    });
  });

  it('parties/shares/docs обходятся в сквозной фикстуре: отчёт по типам', () => {
    const fixture = seedUpgradeFixture(workspace);
    const run = runUpgradeJson([
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      INVITE_KEY_BASE64,
    ]);
    expect(run.status).toBe(2);
    expect(run.json.counts).toMatchObject({
      profiles: { scanned: 2, changed: 2, unchanged: 0 },
      characters: { scanned: 4, changed: 4, unchanged: 0 },
      scenes: { scanned: 1, changed: 1, unchanged: 0 },
      parties: { scanned: 1, changed: 1, unchanged: 0 },
      docs: { checked: 3, unchanged: 3 },
      invites: { checked: 1, unchanged: 1 },
      shares: { checked: 1, unchanged: 1 },
    });
    const party = readJsonFile<Record<string, unknown>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.v).toBe(1);
    const scene = readJsonFile<Record<string, unknown>>(
      scenePath(workspace.dataDir, fixture.partyId, fixture.sceneV1Id),
    );
    expect(scene.v).toBe(1);
  });
});

describe('data-dir: --data-dir, DCS_DATA_DIR, cwd/data', () => {
  it('DCS_DATA_DIR используется, если --data-dir не передан', () => {
    seed();
    const run = runUpgradeJson([], {
      env: { DCS_DATA_DIR: workspace.dataDir },
    });
    expect(run.status).toBe(2);
    expect(run.json.dataDir).toBe(workspace.dataDir);
  });

  it('--data-dir важнее DCS_DATA_DIR', () => {
    seed();
    const other = path.join(workspace.root, 'empty');
    fs.mkdirSync(other, { recursive: true });
    const run = runUpgradeJson(['--data-dir', workspace.dataDir], {
      env: { DCS_DATA_DIR: other },
    });
    expect(run.status).toBe(2);
    expect(run.json.dataDir).toBe(workspace.dataDir);
  });

  it('по умолчанию берётся <cwd>/data', () => {
    seed();
    const run = runUpgradeJson([], { cwd: workspace.root });
    expect(run.status).toBe(2);
    expect(run.json.dataDir).toBe(workspace.dataDir);
  });

  it('--data-dir=DIR (равно) поддерживается', () => {
    seed();
    const run = runUpgradeJson([`--data-dir=${workspace.dataDir}`]);
    expect(run.status).toBe(2);
  });
});
