import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  normalizeStoredUser,
  normalizeUserProfiles,
  readStoredUser,
  USER_SCHEMA_VERSION,
} from '@/lib/user-schema';

import {
  readJson,
  removeDir,
  useTempDataDir,
  writeUserProfile,
} from '@tests/support';
import { sha256 } from '@tests/support/hash';

/**
 * Миграция v7 → v8: второй фактор по почте появляется выключенным, а адрес,
 * удалённый пользователем в v7, не возвращается из логина.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function v7Profile(uid: string, username: string, extra = {}) {
  return {
    schemaVersion: 7,
    uid,
    username,
    displayName: 'Mail Hero',
    passwordHash: sha256('pass-one-1234'),
    role: 'user',
    isBlocked: false,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...extra,
  };
}

describe('второй фактор по почте (v8)', () => {
  it('новая версия схемы равна 8', () => {
    expect(USER_SCHEMA_VERSION).toBe(8);
  });

  it('переводит v7 в v8 и выключает email-OTP', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v7Profile(uid, 'hero@example.com', {
        contactEmail: 'hero@example.com',
        contactEmailVerifiedAt: '2025-02-01T00:00:00.000Z',
        contactEmailStatus: 'ok',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(8);
    expect(stored.emailOtpEnabled).toBe(false);
    expect(stored.emailOtpEnabledAt).toBeUndefined();
  });

  it('не возвращает адрес, удалённый в v7', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v7Profile(uid, 'gone@example.com'),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(8);
    expect(stored.contactEmail).toBeUndefined();
  });

  it('сохраняет включённый email-OTP и дату включения', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v7Profile(uid, 'hero@example.com', {
        schemaVersion: 8,
        contactEmail: 'hero@example.com',
        contactEmailVerifiedAt: '2025-02-01T00:00:00.000Z',
        contactEmailStatus: 'ok',
        emailOtpEnabled: true,
        emailOtpEnabledAt: '2025-03-01T10:00:00.000Z',
      }),
    );

    await normalizeUserProfiles();
    const stored = readJson(paths.userFile);
    expect(stored.emailOtpEnabled).toBe(true);
    expect(stored.emailOtpEnabledAt).toBe('2025-03-01T10:00:00.000Z');
  });

  it('снимает дату, если флаг выключен или не булев', async () => {
    const disabled = normalizeStoredUser(
      newUid(),
      {
        ...v7Profile(newUid(), 'hero@example.com'),
        schemaVersion: 8,
        emailOtpEnabled: false,
        emailOtpEnabledAt: '2025-03-01T10:00:00.000Z',
      },
      '2025-01-01T00:00:00.000Z',
    );
    expect(disabled.user.emailOtpEnabled).toBe(false);
    expect(disabled.user.emailOtpEnabledAt).toBeUndefined();

    const broken = normalizeStoredUser(
      newUid(),
      {
        ...v7Profile(newUid(), 'hero@example.com'),
        schemaVersion: 8,
        emailOtpEnabled: 'yes',
      },
      '2025-01-01T00:00:00.000Z',
    );
    expect(broken.user.emailOtpEnabled).toBe(false);

    const noDate = normalizeStoredUser(
      newUid(),
      {
        ...v7Profile(newUid(), 'hero@example.com'),
        schemaVersion: 8,
        emailOtpEnabled: true,
        emailOtpEnabledAt: 'not-a-date',
      },
      '2025-01-01T00:00:00.000Z',
    );
    // Флаг не снимаем: второй фактор не должен выключаться из-за порчи даты.
    expect(noDate.user.emailOtpEnabled).toBe(true);
    expect(noDate.user.emailOtpEnabledAt).toBeUndefined();
  });

  it('профиль из будущего не трогает', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v7Profile(uid, 'hero@example.com', { schemaVersion: 9 }),
    );

    const user = await readStoredUser(uid);
    expect(user?.schemaVersion).toBe(9);
    expect(user && 'emailOtpEnabled' in user).toBe(false);
    expect(readJson(paths.userFile).schemaVersion).toBe(9);
  });
});
