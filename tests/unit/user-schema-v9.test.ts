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
 * Текущая версия схемы профиля: второй фактор по почте — обычные поля с
 * дефолтами, а профиль v8 не дотягивается до текущей версии и не получает
 * выключенный флаг.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const CREATED_AT = '2025-01-01T00:00:00.000Z';

function profile(
  uid: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    username: 'hero@example.com',
    displayName: 'Mail Hero',
    passwordHash: sha256('pass-one-1234'),
    role: 'user',
    isBlocked: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...extra,
  };
}

describe('второй фактор по почте', () => {
  it('текущая версия схемы равна 9', () => {
    expect(USER_SCHEMA_VERSION).toBe(9);
  });

  it('выключает email-OTP у профиля текущей версии без флага', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, profile(uid));

    const report = await normalizeUserProfiles();
    expect(report.total).toBe(1);
    expect(report.updated).toBe(1);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(stored.emailOtpEnabled).toBe(false);
    expect(stored.emailOtpEnabledAt).toBeUndefined();
  });

  it('сохраняет включённый email-OTP и дату включения', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, {
        contactEmail: 'hero@example.com',
        contactEmailVerifiedAt: '2025-02-01T00:00:00.000Z',
        contactEmailStatus: 'ok',
        emailOtpEnabled: true,
        emailOtpEnabledAt: '2025-03-01T10:00:00.000Z',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    const stored = readJson(paths.userFile);
    expect(stored.emailOtpEnabled).toBe(true);
    expect(stored.emailOtpEnabledAt).toBe('2025-03-01T10:00:00.000Z');
  });

  it('снимает дату, если флаг выключен или не булев', () => {
    const disabled = normalizeStoredUser(
      newUid(),
      profile(newUid(), {
        emailOtpEnabled: false,
        emailOtpEnabledAt: '2025-03-01T10:00:00.000Z',
      }),
      CREATED_AT,
    );
    expect(disabled.user.emailOtpEnabled).toBe(false);
    expect(disabled.user.emailOtpEnabledAt).toBeUndefined();

    const broken = normalizeStoredUser(
      newUid(),
      profile(newUid(), { emailOtpEnabled: 'yes' }),
      CREATED_AT,
    );
    expect(broken.user.emailOtpEnabled).toBe(false);

    const noDate = normalizeStoredUser(
      newUid(),
      profile(newUid(), {
        emailOtpEnabled: true,
        emailOtpEnabledAt: 'not-a-date',
      }),
      CREATED_AT,
    );
    // Флаг не снимаем: второй фактор не должен выключаться из-за порчи даты.
    expect(noDate.user.emailOtpEnabled).toBe(true);
    expect(noDate.user.emailOtpEnabledAt).toBeUndefined();
  });

  it('не мигрирует профиль v8 с email-логином', async () => {
    const uid = newUid();
    const raw = profile(uid);
    delete raw.emailOtpEnabled;
    const paths = writeUserProfile(dataDir, uid, { ...raw, schemaVersion: 8 });
    const before = readJson(paths.userFile);

    const report = await normalizeUserProfiles();
    expect(report.total).toBe(1);
    expect(report.updated).toBe(0);
    expect(report.issues.some((issue) => issue.includes('версии 8'))).toBe(
      true,
    );

    const stored = readJson(paths.userFile);
    expect(stored).toEqual(before);
    expect(stored.schemaVersion).toBe(8);
    expect(stored).not.toHaveProperty('emailOtpEnabled');
    expect(stored).not.toHaveProperty('contactEmail');
  });

  it('профиль из будущего не трогает', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, { schemaVersion: USER_SCHEMA_VERSION + 1 }),
    );

    const user = await readStoredUser(uid);
    expect(user?.schemaVersion).toBe(USER_SCHEMA_VERSION + 1);
    expect(user && 'emailOtpEnabled' in user).toBe(false);
    expect(readJson(paths.userFile).schemaVersion).toBe(
      USER_SCHEMA_VERSION + 1,
    );
  });
});
