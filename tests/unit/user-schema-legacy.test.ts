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
 * Профили не текущей версии: старая версия не нормализуется и не
 * переписывается, новая — не трогается; legacy-поле email не становится
 * логином, а неизвестные ключи остаются до очистки скриптом обновления.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const CREATED_AT = '2025-01-01T00:00:00.000Z';

describe('версии и legacy-поля профиля', () => {
  it('не считает legacy-поле email логином и не выдумывает username', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      schemaVersion: USER_SCHEMA_VERSION,
      uid,
      displayName: 'Old',
      email: 'Old@Example.com',
      originalFirebaseId: 'firebase-uid',
      passwordHash: sha256('pass-one-1234'),
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });

    const report = await normalizeUserProfiles();
    expect(report.total).toBe(1);
    // Логин придумать не из чего, поэтому файл не переписывается, а legacy-
    // ключи остаются до очистки скриптом обновления.
    expect(report.updated).toBe(0);
    const stored = readJson(paths.userFile);
    expect(stored.username).toBeUndefined();
    expect(stored.email).toBe('Old@Example.com');
    expect(stored.originalFirebaseId).toBe('firebase-uid');

    const user = await readStoredUser(uid);
    expect(user?.username).toBeUndefined();
    expect(user && 'contactEmail' in user).toBe(false);
  });

  it.each([1, 2, 3, 6, 7, 8])(
    'не нормализует и не переписывает профиль версии %i',
    async (version) => {
      const uid = newUid();
      const raw: Record<string, unknown> = {
        schemaVersion: version,
        uid,
        displayName: 'Old',
        passwordHash: sha256('pass-one-1234'),
        role: 'tester',
        isBlocked: false,
        email: 'old@example.com',
        originalFirebaseId: 'firebase-uid',
        language: 'RU-ru',
      };
      if (version >= 3) raw.username = 'Old@Example.com';
      const paths = writeUserProfile(dataDir, uid, raw);
      const before = fs.readFileSync(paths.userFile, 'utf8');

      const report = await normalizeUserProfiles();
      expect(report.total).toBe(1);
      expect(report.updated).toBe(0);
      expect(
        report.issues.some(
          (issue) =>
            issue.includes(`версии ${version}`) &&
            issue.includes('не поддерживается'),
        ),
      ).toBe(true);
      expect(fs.readFileSync(paths.userFile, 'utf8')).toBe(before);

      const user = await readStoredUser(uid);
      expect(user?.schemaVersion).toBe(version);
      expect(user?.username).toBe(version >= 3 ? 'Old@Example.com' : undefined);
      // Ни контакт из логина, ни дефолты текущих полей не появились.
      expect(user && 'contactEmail' in user).toBe(false);
      expect(user && 'emailOtpEnabled' in user).toBe(false);
      expect(user?.language).toBe('RU-ru');
    },
  );

  it('не трогает профиль более новой версии и сообщает о нём', async () => {
    const uid = newUid();
    const futureVersion = USER_SCHEMA_VERSION + 1;
    const paths = writeUserProfile(dataDir, uid, {
      schemaVersion: futureVersion,
      uid,
      username: 'future',
      displayName: 'Future',
      passwordHash: sha256('pass-one-1234'),
      role: 'user',
      isBlocked: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
    const before = fs.readFileSync(paths.userFile, 'utf8');

    // Более свежий инстанс мог дописать поля: нормализовать и понижать
    // версию нельзя.
    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues.some((issue) => issue.includes('новее'))).toBe(true);
    expect(fs.readFileSync(paths.userFile, 'utf8')).toBe(before);

    const user = await readStoredUser(uid);
    expect(user?.schemaVersion).toBe(futureVersion);
    expect(user && 'emailOtpEnabled' in user).toBe(false);
  });

  it('normalizeStoredUser возвращает профиль старой версии без изменений', () => {
    const uid = newUid();
    const raw = {
      schemaVersion: 8,
      uid,
      username: 'Hero@Example.com',
      email: 'hero@example.com',
      passwordHash: sha256('pass-one-1234'),
    };
    const before = JSON.stringify(raw);

    const parsed = normalizeStoredUser(uid, raw, CREATED_AT);
    expect(parsed.versionState).toBe('older');
    expect(parsed.changed).toBe(false);
    expect(parsed.missing).toEqual([]);
    expect(JSON.stringify(parsed.user)).toBe(before);
    expect(parsed.user.username).toBe('Hero@Example.com');
    expect(parsed.user).not.toHaveProperty('role');
    expect(parsed.user).not.toHaveProperty('contactEmail');
  });
});
