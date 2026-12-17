import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  createUpgradeWorkspace,
  INVITE_KEY_BASE64,
  makeLegacyProfile8,
  makePartyV1,
  partyPath,
  readJsonFile,
  removeWorkspace,
  runUpgrade,
  runUpgradeJson,
  seedUpgradeFixture,
  SESSION_SECRET,
  snapshotTree,
  userPath,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Защита data-dir и ключ invite/display: живой `.instance.lock` блокирует
 * apply и предупреждает в dry-run; мёртвый/битый лок не блокирует и не
 * удаляется; без ключа неклассифицируемые invite/display — ошибка; ключ
 * берётся из --invite-key / DCS_INVITE_KEY / DCS_SESSION_SECRET /
 * `.session-secret` (read-only).
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

const lockFile = () => path.join(workspace.dataDir, '.instance.lock');
const writeLock = (content: string): void => {
  fs.mkdirSync(workspace.dataDir, { recursive: true });
  fs.writeFileSync(lockFile(), content);
};
const dataArgs = (mode: '--apply' | '--dry-run') => [
  ...(mode === '--apply' ? ['--apply'] : ['--dry-run']),
  '--data-dir',
  workspace.dataDir,
  '--invite-key',
  INVITE_KEY_BASE64,
];

describe('.instance.lock', () => {
  it('живой лок: apply отказывает (exit 1), лок и данные не изменяются', () => {
    seedUpgradeFixture(workspace);
    writeLock(
      JSON.stringify({
        pid: process.pid,
        startedAt: '2026-01-01T00:00:00.000Z',
      }),
    );
    const before = snapshotTree(workspace.root);

    const run = runUpgrade(dataArgs('--apply'));
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('занят живым процессом');
    expect(run.stderr).toContain(String(process.pid));
    expect(run.stdout).toBe('');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.readFileSync(lockFile(), 'utf8')).toContain(String(process.pid));
    expect(fs.readdirSync(workspace.root)).toEqual(['data']);
  });

  it('живой лок: dry-run предупреждает и продолжает (exit 2), ничего не пишет', () => {
    seedUpgradeFixture(workspace);
    writeLock(JSON.stringify({ pid: process.pid }));
    const before = snapshotTree(workspace.root);

    const run = runUpgradeJson(dataArgs('--dry-run'));
    expect(run.status).toBe(2);
    expect(run.json.ok).toBe(true);
    expect(run.json.lock).toMatchObject({ state: 'live', pid: process.pid });
    expect(run.json.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: '.instance.lock' }),
      ]),
    );
    expect(run.json.changes.length).toBeGreaterThan(0);
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('живой лок на baseline: dry-run exit 0 с предупреждением', () => {
    const uid = newUid();
    writeJsonFile(userPath(workspace.dataDir, uid), {
      schemaVersion: 9,
      uid,
      username: 'hero',
      displayName: 'Hero',
      passwordHash: 'hash',
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    writeLock(JSON.stringify({ pid: process.pid }));
    const run = runUpgradeJson(['--dry-run', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(0);
    expect(run.json.lock.state).toBe('live');
    expect(run.json.warnings.length).toBeGreaterThan(0);
  });

  it('мёртвый лок не блокирует apply и остаётся на месте (чужой лок не удаляем)', () => {
    seedUpgradeFixture(workspace);
    const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
    const deadPid = dead.pid;
    writeLock(
      JSON.stringify({ pid: deadPid, startedAt: '2026-01-01T00:00:00.000Z' }),
    );

    const run = runUpgradeJson(dataArgs('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.lock).toMatchObject({ state: 'dead', pid: deadPid });
    expect(run.json.counts.changes).toBe(8);
    expect(fs.readFileSync(lockFile(), 'utf8')).toContain(String(deadPid));
  });

  it('битый/нечитаемый лок не блокирует и не удаляется', () => {
    seedUpgradeFixture(workspace);
    writeLock('{not json');
    const run = runUpgradeJson(dataArgs('--apply'));
    expect(run.status).toBe(0);
    expect(run.json.lock.state).toBe('broken');
    expect(fs.readFileSync(lockFile(), 'utf8')).toBe('{not json');

    writeLock('{}');
    const second = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir]);
    expect(second.status).toBe(0);
    expect(second.json.lock.state).toBe('broken');
    expect(fs.readFileSync(lockFile(), 'utf8')).toBe('{}');
  });
});

describe('ключ invite/display', () => {
  it('без ключа и без .session-secret: dry-run — ошибка классификации, exit 1', () => {
    seedUpgradeFixture(workspace, { sessionSecret: null });
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(['--dry-run', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(1);
    expect(run.json.ok).toBe(false);
    expect(run.json.inviteKey.source).toBe('none');
    const messages = (run.json.errors as Array<{ message: string }>)
      .map((error) => error.message)
      .join('\n');
    expect(messages).toContain('--invite-key');
    expect(messages).toContain('invite/display');
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('без ключа apply отказывает: exit 1, бэкапа и записи нет', () => {
    seedUpgradeFixture(workspace, { sessionSecret: null });
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(1);
    expect(run.json.backup).toBeNull();
    expect(run.json.counts.applied).toBe(0);
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.readdirSync(workspace.root)).toEqual(['data']);
  });

  it('--apply без ключа, но без invite/display в столах — разрешён', () => {
    const gmUid = newUid();
    writeJsonFile(
      userPath(workspace.dataDir, gmUid),
      makeLegacyProfile8(gmUid),
    );
    writeJsonFile(
      partyPath(workspace.dataDir, 'p_0000000001'),
      makePartyV1({
        ownerUid: gmUid,
        invite: 'none',
        display: 'none',
        init: false,
      }),
    );
    const run = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('none');
    expect(run.json.errors).toEqual([]);
    expect(run.json.counts.parties.changed).toBe(1);
  });

  it('DCS_INVITE_KEY из env: производные записи сохраняются', () => {
    const fixture = seedUpgradeFixture(workspace);
    const run = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir], {
      env: { DCS_INVITE_KEY: INVITE_KEY_BASE64 },
    });
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('env');
    const party = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.invite.hash).toBeTruthy();
    expect(party.display.hash).toBeTruthy();
  });

  it('--invite-key важнее env и сохраняет производные при неверном env-ключе', () => {
    const fixture = seedUpgradeFixture(workspace);
    const wrongEnv = Buffer.alloc(32, 9).toString('base64');
    const run = runUpgradeJson(
      [
        '--apply',
        '--data-dir',
        workspace.dataDir,
        '--invite-key',
        INVITE_KEY_BASE64,
      ],
      { env: { DCS_INVITE_KEY: wrongEnv } },
    );
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('cli');
    const party = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.invite).not.toBeNull();
    expect(party.display).toBeTruthy();
  });

  it('неверный ключ (не base64 32 байта) — exit 1 в обоих режимах, без печати значения', () => {
    seedUpgradeFixture(workspace);
    for (const [args, env] of [
      [
        [
          '--dry-run',
          '--data-dir',
          workspace.dataDir,
          '--invite-key',
          'not-base64!',
        ],
        {},
      ],
      [
        ['--apply', '--data-dir', workspace.dataDir],
        { DCS_INVITE_KEY: 'c2hvcnQ=' },
      ],
    ] as Array<[string[], Record<string, string>]>) {
      const before = snapshotTree(workspace.root);
      const run = runUpgrade(args, { env });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('base64');
      expect(run.stderr + run.stdout).not.toContain('not-base64!');
      expect(run.stderr + run.stdout).not.toContain('c2hvcnQ=');
      expect(snapshotTree(workspace.root)).toEqual(before);
    }
  });

  it('fallback на .session-secret: читается только для re-деривации и не меняется', () => {
    const fixture = seedUpgradeFixture(workspace, {
      sessionSecret: SESSION_SECRET,
    });
    const secretFile = path.join(workspace.dataDir, '.session-secret');
    fs.chmodSync(secretFile, 0o600);
    const secretBefore = fs.readFileSync(secretFile, 'utf8');

    const run = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir]);
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('session-secret-file');
    expect(fs.readFileSync(secretFile, 'utf8')).toBe(secretBefore);
    expect(fs.statSync(secretFile).mode & 0o777).toBe(0o600);

    const party = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.v).toBe(4);
    expect(party.invite.hash).toBeTruthy();
    expect(party.display.hash).toBeTruthy();
    expect(party.initiative).toBeUndefined();
  });

  it('неверный, но валидный ключ: производные записи не совпадают и очищаются с предупреждением', () => {
    const fixture = seedUpgradeFixture(workspace);
    const wrongKey = Buffer.alloc(32, 9).toString('base64');
    const run = runUpgradeJson([
      '--apply',
      '--data-dir',
      workspace.dataDir,
      '--invite-key',
      wrongKey,
    ]);
    expect(run.status).toBe(0);
    expect(run.json.counts).toMatchObject({
      invitesCleared: 1,
      displaysCleared: 1,
      invitesKept: 0,
      displaysKept: 0,
    });
    expect(run.json.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: `parties/${fixture.partyId}/party.json`,
          message: expect.stringContaining('ключ не подтверждён'),
        }),
      ]),
    );
    const party = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.v).toBe(4);
    expect(party.invite).toBeNull();
    expect(party.display).toBeUndefined();
  });

  it('fallback на DCS_SESSION_SECRET из env (без файла)', () => {
    const fixture = seedUpgradeFixture(workspace, {
      sessionSecret: SESSION_SECRET,
    });
    fs.rmSync(path.join(workspace.dataDir, '.session-secret'));
    const run = runUpgradeJson(['--apply', '--data-dir', workspace.dataDir], {
      env: { DCS_SESSION_SECRET: SESSION_SECRET },
    });
    expect(run.status).toBe(0);
    expect(run.json.inviteKey.source).toBe('env-session-secret');
    const party = readJsonFile<Record<string, any>>(
      partyPath(workspace.dataDir, fixture.partyId),
    );
    expect(party.invite).not.toBeNull();
    expect(party.display).toBeTruthy();
  });
});
