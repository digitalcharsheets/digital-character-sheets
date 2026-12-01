import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizeUserProfiles, USER_SCHEMA_VERSION } from '@/lib/user-schema';

import {
  readJson,
  removeDir,
  useTempDataDir,
  writeUserProfile,
} from '@tests/support';
import { sha256 } from '@tests/support/hash';

/**
 * Миграция v6 → v7: email-логин копируется в contactEmail, подтверждение не
 * выдумывается, legacy `email` контактом не становится, удалённый адрес не
 * возвращается при следующем чтении.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('почтовый контакт (v7)', () => {
  function v6Profile(uid: string, username: string) {
    return {
      schemaVersion: 6,
      uid,
      username,
      displayName: 'Mail Hero',
      passwordHash: sha256('pass-one-1234'),
      role: 'user',
      isBlocked: false,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    };
  }

  it('копирует email-логин в contactEmail без подтверждения', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v6Profile(uid, 'Hero@Example.com'),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(stored.username).toBe('hero@example.com');
    expect(stored.contactEmail).toBe('hero@example.com');
    expect(stored.contactEmailSource).toBe('login-migration');
    expect(stored).not.toHaveProperty('contactEmailVerifiedAt');
  });

  it('не даёт контакта обычному логину', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      v6Profile(uid, 'ordinary-hero'),
    );

    await normalizeUserProfiles();
    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(stored).not.toHaveProperty('contactEmail');
  });

  it('не доверяет legacy email как контакту', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      schemaVersion: 1,
      email: 'old@example.com',
      passwordHash: sha256('pass-one-1234'),
    });

    await normalizeUserProfiles();
    const stored = readJson(paths.userFile);
    expect(stored.username).toBe('old@example.com');
    expect(stored).not.toHaveProperty('contactEmail');
  });

  it('идемпотентна: второй запуск не переписывает профиль', async () => {
    const uid = newUid();
    writeUserProfile(dataDir, uid, v6Profile(uid, 'hero@example.com'));

    expect((await normalizeUserProfiles()).updated).toBe(1);
    expect((await normalizeUserProfiles()).updated).toBe(0);
  });

  it('нормализует существующий contactEmail и сохраняет подтверждение', async () => {
    const uid = newUid();
    const verifiedAt = '2026-11-01T10:00:00.000Z';
    const paths = writeUserProfile(dataDir, uid, {
      ...v6Profile(uid, 'ordinary-hero'),
      schemaVersion: 7,
      contactEmail: '  Hero@Example.COM ',
      contactEmailVerifiedAt: verifiedAt,
      contactEmailSource: 'login-registration',
      contactEmailStatus: 'ok',
    });

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored.contactEmail).toBe('hero@example.com');
    expect(stored.contactEmailVerifiedAt).toBe(verifiedAt);
    expect(stored.contactEmailSource).toBe('login-registration');
    expect(stored.contactEmailStatus).toBe('ok');
  });

  it('не возвращает удалённый контакт из email-логина на v7', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      ...v6Profile(uid, 'hero@example.com'),
      schemaVersion: 7,
    });

    // Профиль уже прошёл миграцию контакта: файл обновляется только до
    // текущей версии схемы, а адрес из логина заново не подставляется.
    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    const stored = readJson(paths.userFile);
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(stored).not.toHaveProperty('contactEmail');
  });

  it('снимает невалидный contactEmail вместе с зависимыми полями', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      ...v6Profile(uid, 'ordinary-hero'),
      schemaVersion: 7,
      contactEmail: 'not-an-email',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
      contactEmailSource: 'login-registration',
      contactEmailStatus: 'ok',
    });

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored).not.toHaveProperty('contactEmail');
    expect(stored).not.toHaveProperty('contactEmailVerifiedAt');
    expect(stored).not.toHaveProperty('contactEmailSource');
    expect(stored).not.toHaveProperty('contactEmailStatus');
  });

  it('нормализует pendingContactEmail и снимает битую дату', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      ...v6Profile(uid, 'ordinary-hero'),
      schemaVersion: 7,
      pendingContactEmail: ' New@Example.COM ',
      pendingContactEmailRequestedAt: 'not-a-date',
    });

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);

    const stored = readJson(paths.userFile);
    expect(stored.pendingContactEmail).toBe('new@example.com');
    expect(stored).not.toHaveProperty('pendingContactEmailRequestedAt');
  });

  it('не трогает почтовые поля более новой схемы', async () => {
    const uid = newUid();
    const futureVersion = USER_SCHEMA_VERSION + 1;
    const paths = writeUserProfile(dataDir, uid, {
      ...v6Profile(uid, 'hero@example.com'),
      schemaVersion: futureVersion,
      contactEmail: 'kept-by-newer-instance',
    });

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(readJson(paths.userFile).contactEmail).toBe(
      'kept-by-newer-instance',
    );
    expect(readJson(paths.userFile).schemaVersion).toBe(futureVersion);
  });
});
