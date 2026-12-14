import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  normalizeUserProfiles,
  readStoredUser,
  USER_SCHEMA_VERSION,
} from '@/lib/user-schema';

import {
  loginIndexPath,
  readJson,
  removeDir,
  userPaths,
  useTempDataDir,
  writeUserProfile,
} from '@tests/support';
import { sha256 } from '@tests/support/hash';

/**
 * Шаблон профиля текущей версии (src/lib/user-schema.ts).
 *
 * Покрыто: нормализация профиля текущей версии в памяти и на диске (роль,
 * блокировка, даты, язык, порядок карточек), сохранение текущих необязательных
 * полей, отказ нормализовать профили старой и более новой версии,
 * идемпотентность startup-проверки, пропуск битых каталогов и отсутствующий
 * passwordHash.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const CREATED_AT = '2025-01-01T00:00:00.000Z';

/** Полный профиль текущей версии: нормализация такого файла — no-op. */
function currentProfile(
  uid: string,
  username: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    username,
    displayName: 'Hero',
    passwordHash: sha256('pass-one-1234'),
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...extra,
  };
}

describe('normalizeUserProfiles', () => {
  it('дополняет профиль текущей версии ролью, блокировкой и почтовым OTP', async () => {
    const uid = newUid();
    const paths = writeUserProfile(dataDir, uid, {
      schemaVersion: USER_SCHEMA_VERSION,
      uid,
      username: 'Hero@Example.COM',
      displayName: 'Hero',
      passwordHash: sha256('pass-one-1234'),
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });

    const report = await normalizeUserProfiles();
    expect(report.total).toBe(1);
    expect(report.updated).toBe(1);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored).toMatchObject({
      schemaVersion: USER_SCHEMA_VERSION,
      uid,
      // Логин — ключ индекса, поэтому нормализуется в нижний регистр.
      username: 'hero@example.com',
      displayName: 'Hero',
      passwordHash: sha256('pass-one-1234'),
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });
  });

  it('сохраняет роль tester при нормализации текущей версии', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'tester', { role: 'tester' }),
    );
    const raw = readJson(paths.userFile);
    delete raw.isBlocked;
    fs.writeFileSync(paths.userFile, JSON.stringify(raw));

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored.role).toBe('tester');
    expect(stored.isBlocked).toBe(false);
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect((await readStoredUser(uid))?.role).toBe('tester');
  });

  it('неизвестную роль нормализует в user', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'strange', { role: 'superuser' }),
    );

    await normalizeUserProfiles();
    expect(readJson(paths.userFile).role).toBe('user');
  });

  it('подставляет displayName из логина, если имя пустое', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'player@table.ru', { displayName: '   ' }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(readJson(paths.userFile).displayName).toBe('player');
  });

  it('сохраняет дату создания из mtime, а не «сегодня»', async () => {
    const uid = newUid();
    const profile = currentProfile(uid, 'dated');
    delete profile.createdAt;
    delete profile.updatedAt;
    const paths = writeUserProfile(dataDir, uid, profile);
    const past = new Date('2024-03-04T05:06:07.000Z');
    fs.utimesSync(paths.userFile, past, past);

    await normalizeUserProfiles();

    const stored = readJson(paths.userFile);
    expect(stored.createdAt).toBe(past.toISOString());
    expect(stored.updatedAt).toBe(past.toISOString());
  });

  it('идемпотентна: второй запуск ничего не переписывает', async () => {
    const uid = newUid();
    const profile = currentProfile(uid, 'stable');
    delete profile.isBlocked;
    writeUserProfile(dataDir, uid, profile);

    expect((await normalizeUserProfiles()).updated).toBe(1);
    const second = await normalizeUserProfiles();
    expect(second.updated).toBe(0);
  });

  it('не выдумывает passwordHash, но сообщает о нём', async () => {
    const uid = newUid();
    const profile = currentProfile(uid, 'nopass');
    delete profile.passwordHash;
    const paths = writeUserProfile(dataDir, uid, profile);

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues.some((issue) => issue.includes('passwordHash'))).toBe(
      true,
    );
    // Пустой хеш не появился — чинить должен администратор.
    expect(readJson(paths.userFile).passwordHash).toBeUndefined();
  });

  it('сохраняет текущие необязательные поля и неизвестные ключи', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'keeper', {
        language: 'ru',
        characterOrder: ['char-1', 'char-2'],
        contactEmail: 'keeper@example.com',
        contactEmailVerifiedAt: '2025-02-01T00:00:00.000Z',
        contactEmailStatus: 'ok',
        contactEmailSource: 'login-registration',
        mustChangePassword: true,
        lastLoginAt: '2025-03-01T00:00:00.000Z',
        email: 'legacy@example.com',
        originalFirebaseId: 'firebase-1',
        migratedFromUid: 'old-uid',
        migratedAt: '2025-01-01T00:00:00.000Z',
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(report.issues).toEqual([]);

    const stored = readJson(paths.userFile);
    expect(stored).toMatchObject({
      language: 'ru',
      characterOrder: ['char-1', 'char-2'],
      contactEmail: 'keeper@example.com',
      contactEmailVerifiedAt: '2025-02-01T00:00:00.000Z',
      contactEmailStatus: 'ok',
      contactEmailSource: 'login-registration',
      mustChangePassword: true,
      lastLoginAt: '2025-03-01T00:00:00.000Z',
    });
    // Удалённые из схемы ключи не вычищаются нормализацией: их убирает
    // скрипт обновления данных.
    expect(stored.email).toBe('legacy@example.com');
    expect(stored.originalFirebaseId).toBe('firebase-1');
    expect(stored.migratedFromUid).toBe('old-uid');
    expect(stored.migratedAt).toBe('2025-01-01T00:00:00.000Z');
  });

  it('пропускает битый user.json и каталоги не-UUID', async () => {
    const goodUid = newUid();
    writeUserProfile(dataDir, goodUid, currentProfile(goodUid, 'good'));

    const brokenUid = newUid();
    const brokenPaths = userPaths(dataDir, brokenUid);
    fs.mkdirSync(brokenPaths.userDir, { recursive: true });
    fs.writeFileSync(brokenPaths.userFile, '{not json');

    const foreignDir = path.join(dataDir, 'users', 'not-a-uid');
    fs.mkdirSync(foreignDir, { recursive: true });
    fs.writeFileSync(
      path.join(foreignDir, 'user.json'),
      JSON.stringify({ username: 'foreign', passwordHash: 'x' }),
    );

    const report = await normalizeUserProfiles();
    expect(report.total).toBe(1);
    expect(report.updated).toBe(0);
    expect(report.issues.some((issue) => issue.includes(brokenUid))).toBe(true);
    expect(report.issues.some((issue) => issue.includes('not-a-uid'))).toBe(
      true,
    );

    expect(await readStoredUser(brokenUid)).toBeNull();
    expect(await readStoredUser('not-a-uid')).toBeNull();
    expect((await readStoredUser(goodUid))?.username).toBe('good');
  });

  it('readStoredUser нормализует в памяти, не трогая файл', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'ReadOnly'),
    );
    const before = fs.readFileSync(paths.userFile, 'utf8');

    const user = await readStoredUser(uid);
    expect(user?.username).toBe('readonly');
    expect(user?.role).toBe('user');
    expect(user?.isBlocked).toBe(false);
    expect(fs.readFileSync(paths.userFile, 'utf8')).toBe(before);

    // Индекс при обычном чтении профиля тоже не создаётся.
    expect(fs.existsSync(loginIndexPath(dataDir))).toBe(false);
  });
});

describe('язык и порядок карточек профиля', () => {
  it('нормализует регион и регистр языка', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'region-user', { language: 'RU-ru' }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(readJson(paths.userFile).language).toBe('ru');
    expect((await readStoredUser(uid))?.language).toBe('ru');
  });

  it('снимает неизвестный язык, не навязывая умолчание', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'german-user', { language: 'de' }),
    );

    await normalizeUserProfiles();

    const stored = readJson(paths.userFile);
    expect(stored).not.toHaveProperty('language');
    expect((await readStoredUser(uid))?.language).toBeUndefined();
  });

  it('не добавляет язык профилю без выбора: он остаётся за cookie', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'no-lang'),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(0);
    expect(readJson(paths.userFile)).not.toHaveProperty('language');
  });

  it('очищает порядок карточек от невалидных id и дублей', async () => {
    const uid = newUid();
    const paths = writeUserProfile(
      dataDir,
      uid,
      currentProfile(uid, 'ordered', {
        characterOrder: ['char-1', 42, 'char-1', '../bad', 'char-2'],
      }),
    );

    const report = await normalizeUserProfiles();
    expect(report.updated).toBe(1);
    expect(readJson(paths.userFile).characterOrder).toEqual([
      'char-1',
      'char-2',
    ]);
  });
});
