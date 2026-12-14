import fs from 'node:fs';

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
 * Почтовый контакт профиля: текущие поля нормализуются, а копирование
 * email-логина в contactEmail больше не выполняется — профили старой версии
 * остаются как есть и ждут скрипта обновления.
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
  username: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    username,
    displayName: 'Mail Hero',
    passwordHash: sha256('pass-one-1234'),
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...extra,
  };
}

describe('почтовый контакт профиля', () => {
  it.each([6, 7])(
    'не копирует email-логин в contactEmail у профиля версии %i',
    async (version) => {
      const uid = newUid();
      const raw = profile(uid, 'Hero@Example.com');
      delete raw.emailOtpEnabled;
      const paths = writeUserProfile(dataDir, uid, {
        ...raw,
        schemaVersion: version,
      });
      const before = fs.readFileSync(paths.userFile, 'utf8');

      const report = await normalizeUserProfiles();
      expect(report.updated).toBe(0);
      expect(
        report.issues.some((issue) => issue.includes(`версии ${version}`)),
      ).toBe(true);
      expect(fs.readFileSync(paths.userFile, 'utf8')).toBe(before);

      const stored = readJson(paths.userFile);
      expect(stored.schemaVersion).toBe(version);
      expect(stored.username).toBe('Hero@Example.com');
      expect(stored).not.toHaveProperty('contactEmail');
      expect(stored).not.toHaveProperty('contactEmailSource');
    },
  );

  it('не создаёт контакт ни из email-логина, ни из legacy-поля email', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'hero@example.com', { email: 'old@example.com' }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored).not.toHaveProperty('contactEmail');
    expect(stored).not.toHaveProperty('contactEmailSource');
    // Неизвестный legacy-ключ сохраняется до очистки скриптом обновления.
    expect(stored.email).toBe('old@example.com');

    const user = await readStoredUser(uid);
    expect(user && 'contactEmail' in user).toBe(false);
  });

  it('не возвращает удалённый контакт из email-логина', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'hero@example.com'),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(readJson(paths.userFile)).not.toHaveProperty('contactEmail');
  });

  it('нормализует существующий contactEmail и сохраняет подтверждение', async () => {
    const uid = newUid();
    const verifiedAt = '2026-11-01T10:00:00.000Z';
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'ordinary-hero', {
        contactEmail: '  Hero@Example.COM ',
        contactEmailVerifiedAt: verifiedAt,
        contactEmailSource: 'login-registration',
        contactEmailStatus: 'ok',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored.contactEmail).toBe('hero@example.com');
    expect(stored.contactEmailVerifiedAt).toBe(verifiedAt);
    expect(stored.contactEmailSource).toBe('login-registration');
    expect(stored.contactEmailStatus).toBe('ok');
  });

  it('принимает contactEmailSource login-migration из данных', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'migrated-hero', {
        contactEmail: 'migrated@example.com',
        contactEmailSource: 'login-migration',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues).toEqual([]);
    expect(readJson(paths.userFile).contactEmailSource).toBe('login-migration');
  });

  it('снимает невалидный contactEmail вместе с зависимыми полями', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'ordinary-hero', {
        contactEmail: 'not-an-email',
        contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
        contactEmailSource: 'login-registration',
        contactEmailStatus: 'ok',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored).not.toHaveProperty('contactEmail');
    expect(stored).not.toHaveProperty('contactEmailVerifiedAt');
    expect(stored).not.toHaveProperty('contactEmailSource');
    expect(stored).not.toHaveProperty('contactEmailStatus');
  });

  it('снимает недопустимые source, status и дату, не трогая контакт', () => {
    const parsed = normalizeStoredUser(
      newUid(),
      profile(newUid(), 'ordinary-hero', {
        contactEmail: 'hero@example.com',
        contactEmailSource: 'unknown-source',
        contactEmailStatus: 'delayed',
        contactEmailVerifiedAt: 'not-a-date',
      }),
      CREATED_AT,
    );

    expect(parsed.user.contactEmail).toBe('hero@example.com');
    expect(parsed.user).not.toHaveProperty('contactEmailSource');
    expect(parsed.user).not.toHaveProperty('contactEmailStatus');
    expect(parsed.user).not.toHaveProperty('contactEmailVerifiedAt');
  });

  it('нормализует pendingContactEmail и снимает битую дату', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'ordinary-hero', {
        pendingContactEmail: ' New@Example.COM ',
        pendingContactEmailRequestedAt: 'not-a-date',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored.pendingContactEmail).toBe('new@example.com');
    expect(stored).not.toHaveProperty('pendingContactEmailRequestedAt');
  });

  it('идемпотентна: второй запуск не переписывает профиль', async () => {
    const uid = newUid();
    writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'hero@example.com', {
        contactEmail: ' New@Example.COM ',
      }),
    );

    expect((await normalizeUserProfiles()).updated).toBe(1);
    expect((await normalizeUserProfiles()).updated).toBe(0);
  });

  it('не трогает почтовые поля более новой схемы', async () => {
    const uid = newUid();
    const futureVersion = USER_SCHEMA_VERSION + 1;
    const paths = writeUserProfile(
      dataDir,
      uid,
      profile(uid, 'hero@example.com', {
        schemaVersion: futureVersion,
        contactEmail: 'kept-by-newer-instance',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues.some((issue) => issue.includes('новее'))).toBe(true);
    expect(readJson(paths.userFile).contactEmail).toBe(
      'kept-by-newer-instance',
    );
    expect(readJson(paths.userFile).schemaVersion).toBe(futureVersion);
  });
});
