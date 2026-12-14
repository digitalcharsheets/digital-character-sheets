/**
 * Сохранение кредов и recovery-фраз: открытая фраза принимается и переводится
 * в хэш, сброс снимает временный пароль и второй фактор, стартовая миграция
 * фраз идемпотентна.
 */

import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  authenticateUser,
  hashLegacyRecoveryPhrases,
  resetCredentialsWithToken,
  setRecoveryPhrase,
  userExists,
  verifyRecovery,
} from '@/lib/identity';
import { newUid } from '@/lib/ids';
import { verifyPassword } from '@/lib/security/password';
import {
  isRecoveryPhraseHash,
  recoveryPhraseMatches,
} from '@/lib/security/phrase';
import { isScryptHash } from '@/lib/security/scrypt';
import { issueRecoveryToken } from '@/lib/security/tokens';
import { USER_SCHEMA_VERSION } from '@/lib/user-schema';

import { readJson, removeDir, userPaths, useTempDataDir } from '@tests/support';
import { sha256 } from '@tests/support/hash';
import {
  setupRecoveryAccount,
  storedRecoveryPhrase,
} from '@tests/support/recovery-helpers';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('сохранение recovery-фраз и сброс кредов', () => {
  const setupAccount = (
    username = 'recoverer',
    password = 'pass-one-1234',
    phrase = 'alpha beta gamma',
  ) => setupRecoveryAccount(dataDir, username, password, phrase);

  const storedPhrase = (uid: string) => storedRecoveryPhrase(dataDir, uid);

  it('verifyRecovery переводит открытую фразу в хэш', async () => {
    const uid = newUid();
    const paths = userPaths(dataDir, uid);
    fs.mkdirSync(paths.userDir, { recursive: true });
    fs.writeFileSync(
      paths.userFile,
      JSON.stringify({
        schemaVersion: USER_SCHEMA_VERSION,
        uid,
        username: 'legacy-phrase',
        displayName: 'Legacy',
        passwordHash: sha256('old'),
        role: 'user',
        isBlocked: false,
        emailOtpEnabled: false,
        recoveryPhrase: 'old amber cobalt',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      }),
    );

    expect(
      (await verifyRecovery('legacy-phrase', 'old amber cobalt')).success,
    ).toBe(true);
    const storedProfile = readJson(paths.userFile);
    const stored = storedProfile.recoveryPhrase;
    expect(isRecoveryPhraseHash(stored)).toBe(true);
    expect(stored).not.toContain('amber');
    expect(storedProfile.schemaVersion).toBe(USER_SCHEMA_VERSION);
    // Хэш сохранённой фразы по-прежнему принимает ту же фразу.
    expect(
      (await verifyRecovery('legacy-phrase', 'old amber cobalt')).success,
    ).toBe(true);
    expect((await verifyRecovery('legacy-phrase', 'amber')).success).toBe(
      false,
    );
  });

  it('сброс снимает mustChangePassword и оба способа второго фактора', async () => {
    const uid = newUid();
    const paths = userPaths(dataDir, uid);
    fs.mkdirSync(paths.userDir, { recursive: true });
    fs.writeFileSync(
      paths.userFile,
      JSON.stringify({
        schemaVersion: USER_SCHEMA_VERSION,
        uid,
        username: 'legacy-mail',
        displayName: 'Legacy',
        passwordHash: sha256('old'),
        role: 'user',
        isBlocked: false,
        emailOtpEnabled: true,
        emailOtpEnabledAt: '2025-01-01T00:00:00.000Z',
        totp: {
          secret: 'v1.fake.iv.tag',
          enabledAt: '2025-01-01T00:00:00.000Z',
        },
        totpBackupCodes: ['hash-1'],
        recoveryPhrase: 'amber cobalt',
        mustChangePassword: true,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      }),
    );

    // Фраза ещё открытым текстом: verify переводит её в хэш.
    expect((await verifyRecovery('legacy-mail', 'amber cobalt')).success).toBe(
      true,
    );
    const { token } = await issueRecoveryToken(uid);
    expect(
      (await resetCredentialsWithToken(token, 'fresh-pass-1234')).success,
    ).toBe(true);

    const stored = readJson(paths.userFile);
    expect(stored.mustChangePassword).toBeUndefined();
    expect(stored.emailOtpEnabled).toBe(false);
    expect(stored.emailOtpEnabledAt).toBeUndefined();
    expect(stored.totp).toBeUndefined();
    expect(stored.totpBackupCodes).toBeUndefined();
    expect(stored.username).toBe('legacy-mail');
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(isScryptHash(stored.passwordHash)).toBe(true);
    expect(verifyPassword(stored.passwordHash, 'fresh-pass-1234').valid).toBe(
      true,
    );
    expect(await userExists(uid)).toBe(true);
  });

  it('hashLegacyRecoveryPhrases переводит открытые фразы в хэши идемпотентно', async () => {
    const plainUid = await setupAccount('migrate-me', 'pass-one-1234');
    // Имитируем старые данные: записываем фразу открытым текстом.
    const paths = userPaths(dataDir, plainUid);
    const raw = readJson(paths.userFile);
    raw.recoveryPhrase = 'plain amber cobalt';
    fs.writeFileSync(paths.userFile, JSON.stringify(raw, null, 2));

    const hashedUid = await setupAccount(
      'already-hashed',
      'pass-one-1234',
      'kept phrase',
    );
    const hashedBefore = storedPhrase(hashedUid);

    const report = await hashLegacyRecoveryPhrases();
    expect(report.updated).toBeGreaterThanOrEqual(1);
    expect(isRecoveryPhraseHash(storedPhrase(plainUid))).toBe(true);
    expect(
      recoveryPhraseMatches(storedPhrase(plainUid), 'plain amber cobalt'),
    ).toBe(true);
    // Уже захешированная фраза не переписывается.
    expect(storedPhrase(hashedUid)).toBe(hashedBefore);

    expect((await hashLegacyRecoveryPhrases()).updated).toBe(0);
  });
});
