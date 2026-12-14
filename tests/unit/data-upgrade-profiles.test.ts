import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { normalizePhrase } from '@/lib/security/phrase-policy';
import { verifySecretHash } from '@/lib/security/scrypt';
import { normalizeStoredUser } from '@/lib/user-schema';

import {
  createUpgradeWorkspace,
  makeLegacyProfile8,
  makeScryptProfile8,
  PROFILE_EMAIL_USERNAME,
  PROFILE_PASSWORD,
  PROFILE_PLAINTEXT_PHRASE,
  readJsonFile,
  removeWorkspace,
  runUpgradeJson,
  snapshotTree,
  userPath,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';
import { sha256 } from '@tests/support/hash';

/**
 * Профиль 8 → 9: email → username только без логина, удаление legacy-полей
 * провенанса, sha256/scrypt не трогаются, plaintext recovery-фраза
 * захэшируется scrypt, результат проходит normalizeStoredUser без правок.
 */

let workspace: UpgradeWorkspace;

const UID = '3b4462d0-1111-4111-8111-111111111111';
const NOW_FALLBACK = '2026-12-14T00:00:00.000Z';

beforeEach(() => {
  workspace = createUpgradeWorkspace();
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

const userFile = (uid = UID) => userPath(workspace.dataDir, uid);
function apply(extra: string[] = []) {
  return runUpgradeJson(['--apply', '--data-dir', workspace.dataDir, ...extra]);
}

function dry(extra: string[] = []) {
  return runUpgradeJson([
    '--dry-run',
    '--data-dir',
    workspace.dataDir,
    ...extra,
  ]);
}

describe('профиль с email-логином, sha256 и plaintext recovery', () => {
  it('dry-run показывает план и ничего не пишет', () => {
    writeJsonFile(userFile(), makeLegacyProfile8(UID));
    const before = snapshotTree(workspace.root);
    const run = dry();
    expect(run.status).toBe(2);
    expect(run.json.changes).toHaveLength(1);
    const change = run.json.changes[0];
    expect(change).toMatchObject({
      kind: 'profile',
      fromVersion: 8,
      toVersion: 9,
      applied: false,
    });
    expect(change.details.removedFields).toEqual([
      'email',
      'originalFirebaseId',
      'migratedFromUid',
      'migratedFromAt',
      'migratedFromEmail',
    ]);
    expect(change.details).toMatchObject({
      emailToUsername: true,
      hashedRecoveryPhrase: true,
      backup: `users/${UID}/user.json.bak`,
    });
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('apply: 8→9, email→username, legacy удалены, sha256 и scrypt-формат сохранены', () => {
    const original = makeLegacyProfile8(UID, {
      contactEmail: 'hero-contact@example.com',
      contactEmailSource: 'login-registration',
      contactEmailVerifiedAt: '2026-01-03T00:00:00.000Z',
      language: 'ru',
      noteTabs: [{ id: 'tab-1', title: 'Заметки' }],
      customLegacyAudit: { kept: true },
    });
    writeJsonFile(userFile(), original);
    const passwordHashBefore = original.passwordHash as string;
    const recoveryBefore = original.recoveryPhrase as string;
    const updatedAtBefore = original.updatedAt as string;

    const run = apply();
    expect(run.status).toBe(0);
    expect(run.json.changes[0].details.removedFields).toContain('email');
    expect(run.json.changes[0].details.emailToUsername).toBe(true);
    expect(run.json.changes[0].details.hashedRecoveryPhrase).toBe(true);

    const stored = readJsonFile<Record<string, unknown>>(userFile());
    expect(stored.schemaVersion).toBe(9);
    expect(stored.uid).toBe(UID);
    expect(stored.username).toBe(PROFILE_EMAIL_USERNAME);
    expect(stored.email).toBeUndefined();
    expect(stored.originalFirebaseId).toBeUndefined();
    expect(stored.migratedFromUid).toBeUndefined();
    expect(stored.migratedFromAt).toBeUndefined();
    expect(stored.migratedFromEmail).toBeUndefined();

    // sha256-хэш пароля не перехэшируется и не меняется.
    expect(stored.passwordHash).toBe(passwordHashBefore);
    expect(stored.passwordHash).toBe(sha256(PROFILE_PASSWORD));

    // Plaintext-фраза захэширована тем же scrypt-форматом, что security/scrypt.
    const phraseHash = stored.recoveryPhrase as string;
    expect(phraseHash).toMatch(
      /^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/,
    );
    expect(phraseHash).not.toBe(recoveryBefore);
    expect(phraseHash).not.toContain(PROFILE_PLAINTEXT_PHRASE);
    expect(
      verifySecretHash(phraseHash, normalizePhrase(PROFILE_PLAINTEXT_PHRASE)),
    ).toBe(true);

    // Текущие/неизвестные поля сохранены, updatedAt обновлён.
    expect(stored.displayName).toBe('Legacy Hero');
    expect(stored.role).toBe('user');
    expect(stored.isBlocked).toBe(false);
    expect(stored.emailOtpEnabled).toBe(false);
    expect(stored.contactEmail).toBe('hero-contact@example.com');
    expect(stored.contactEmailSource).toBe('login-registration');
    expect(stored.language).toBe('ru');
    expect(stored.noteTabs).toEqual([{ id: 'tab-1', title: 'Заметки' }]);
    expect(stored.customLegacyAudit).toEqual({ kept: true });
    expect(Date.parse(stored.updatedAt as string)).toBeGreaterThan(
      Date.parse(updatedAtBefore),
    );

    // .bak — исходный v8 без изменений.
    const bak = readJsonFile<Record<string, unknown>>(`${userFile()}.bak`);
    expect(bak).toEqual(original);

    // Результат проходит текущий нормализатор без правок и без missing.
    const parsed = normalizeStoredUser(UID, stored, NOW_FALLBACK);
    expect(parsed.versionState).toBe('current');
    expect(parsed.changed).toBe(false);
    expect(parsed.missing).toEqual([]);
  });

  it('email не перетирает существующий username (и не становится контактом)', () => {
    writeJsonFile(
      userFile(),
      makeLegacyProfile8(UID, {
        username: '  Existing.Login ',
        email: 'other@example.com',
      }),
    );
    const run = apply();
    expect(run.status).toBe(0);
    const stored = readJsonFile<Record<string, unknown>>(userFile());
    expect(stored.username).toBe('existing.login');
    expect(stored.email).toBeUndefined();
    expect(stored.contactEmail).toBeUndefined();
    expect(normalizeStoredUser(UID, stored, NOW_FALLBACK).changed).toBe(false);
  });

  it('отсутствующие обязательные поля шаблона дозаполняются как в нормализаторе', () => {
    const legacy = makeLegacyProfile8(UID);
    delete legacy.emailOtpEnabled;
    delete legacy.displayName;
    delete legacy.role;
    delete legacy.isBlocked;
    delete legacy.createdAt;
    writeJsonFile(userFile(), legacy);
    const mtimeIso = new Date(
      Date.parse('2025-05-05T05:05:05.000Z'),
    ).toISOString();
    fs.utimesSync(userFile(), new Date(mtimeIso), new Date(mtimeIso));

    const run = apply();
    expect(run.status).toBe(0);
    const stored = readJsonFile<Record<string, unknown>>(userFile());
    expect(stored.displayName).toBe(PROFILE_EMAIL_USERNAME.split('@')[0]);
    expect(stored.role).toBe('user');
    expect(stored.isBlocked).toBe(false);
    expect(stored.emailOtpEnabled).toBe(false);
    expect(stored.createdAt).toBe(mtimeIso);
    const parsed = normalizeStoredUser(UID, stored, NOW_FALLBACK);
    expect(parsed.changed).toBe(false);
    expect(parsed.missing).toEqual([]);
  });
});

describe('scrypt-креды не трогаются', () => {
  it('scrypt-пароль и scrypt-фраза сохраняются, username нормализуется, email удаляется', () => {
    const original = makeScryptProfile8(UID, {
      email: 'old-login@example.com',
    });
    writeJsonFile(userFile(), original);
    const passwordBefore = original.passwordHash as string;
    const phraseBefore = original.recoveryPhrase as string;

    const run = apply();
    expect(run.status).toBe(0);
    expect(run.json.changes[0].details).toMatchObject({
      emailToUsername: false,
      hashedRecoveryPhrase: false,
      recoveryPreserved: true,
    });

    const stored = readJsonFile<Record<string, unknown>>(userFile());
    expect(stored.username).toBe('keeper@example.com');
    expect(stored.email).toBeUndefined();
    expect(stored.passwordHash).toBe(passwordBefore);
    expect(stored.recoveryPhrase).toBe(phraseBefore);
    expect(stored.role).toBe('admin');

    const parsed = normalizeStoredUser(UID, stored, NOW_FALLBACK);
    expect(parsed.changed).toBe(false);
    expect(parsed.missing).toEqual([]);
  });

  it('v9-профиль — no-op: даже с legacy-полями файл не переписывается и .bak не создаётся', () => {
    const baseline = {
      ...makeScryptProfile8(UID),
      schemaVersion: 9,
      email: 'unexpected@example.com',
      originalFirebaseId: 'unexpected',
    };
    writeJsonFile(userFile(), baseline);
    const before = snapshotTree(workspace.root);
    const run = dry();
    expect(run.status).toBe(0);
    expect(run.json.changes).toEqual([]);
    expect(run.json.counts.profiles).toMatchObject({
      scanned: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = apply();
    expect(applied.status).toBe(0);
    expect(applied.json.changes).toEqual([]);
    expect(snapshotTree(workspace.root)).toEqual(before);
  });
});

describe('ошибки версий и данных', () => {
  it('профиль ниже 8, новее 9 и без версии — ошибка/стоп без записи', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...makeLegacyProfile8(UID), schemaVersion: 7 }, 'ниже входной'],
      [
        { ...makeLegacyProfile8(UID), schemaVersion: 10 },
        'новее поддерживаемой',
      ],
      [
        { ...makeLegacyProfile8(UID), schemaVersion: 'eight' },
        'отсутствует или нечисловая',
      ],
    ];
    for (const [profile, expected] of cases) {
      removeWorkspace(workspace.root);
      workspace = createUpgradeWorkspace();
      writeJsonFile(userFile(), profile);
      const before = snapshotTree(workspace.root);

      const d = dry();
      expect(d.status).toBe(1);
      expect(d.json.errors[0].message).toContain(expected);
      expect(snapshotTree(workspace.root)).toEqual(before);

      const a = apply();
      expect(a.status).toBe(1);
      expect(a.json.counts.applied).toBe(0);
      expect(a.json.backup).toBeNull();
      expect(snapshotTree(workspace.root)).toEqual(before);
    }
  });

  it('профиль без логина (ни username, ни email) — ошибка без угадывания', () => {
    const profile = makeLegacyProfile8(UID);
    delete profile.email;
    writeJsonFile(userFile(), profile);
    const before = snapshotTree(workspace.root);
    const run = dry();
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('нет логина');
    expect(snapshotTree(workspace.root)).toEqual(before);
  });

  it('битый user.json — ошибка, файл не трогается', () => {
    fs.mkdirSync(path.dirname(userFile()), { recursive: true });
    fs.writeFileSync(userFile(), '{broken');
    const run = dry();
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('валидным JSON');
    expect(fs.readFileSync(userFile(), 'utf8')).toBe('{broken');
  });
});
