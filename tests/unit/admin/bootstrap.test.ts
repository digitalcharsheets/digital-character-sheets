/**
 * ensureServiceAdmin: генерация служебного админа, файл 0600, занятый
 * логин, идемпотентность старта и список персонажей пользователя для админа.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as adminCharactersGet } from '@/app/api/admin/users/[uid]/characters/route';
import { ensureServiceAdmin, INITIAL_ADMIN_FILE } from '@/lib/admin-bootstrap';
import { resetWriteSeqGuard, saveCharacterToServer } from '@/lib/characters';
import { authenticateUser } from '@/lib/identity';
import { runStartupMaintenance } from '@/lib/startup';
import { resolveLogin } from '@/lib/user-index';
import { readStoredUser, USER_SCHEMA_VERSION } from '@/lib/user-schema';

import {
  captureStartupOutput,
  makeCharacter,
  readJson,
  removeDir,
  sessionHeaders,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { get, params, seedAdmin, seedUser } from '@tests/support/admin-flows';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  removeDir(dataDir);
  resetWriteSeqGuard();
});

describe('ensureServiceAdmin', () => {
  it('создаёт админа с паролем, ролью admin и файлом учётных данных', async () => {
    const result = await ensureServiceAdmin();

    expect(result.created).toBe(true);
    expect(result.username).toBe('admin');
    expect(result.password).toBeTruthy();
    expect(result.password!.length).toBeGreaterThanOrEqual(12);

    const uid = await resolveLogin('admin');
    expect(uid).toBeTruthy();
    const stored = (await readStoredUser(uid!))!;
    expect(stored.role).toBe('admin');
    expect(stored.isBlocked).toBe(false);
    expect(stored.mustChangePassword).toBe(true);
    expect((await authenticateUser('admin', result.password!)).success).toBe(
      true,
    );

    const file = path.join(dataDir, INITIAL_ADMIN_FILE);
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const content = fs.readFileSync(file, 'utf8');
    expect(content).toContain('Login:       admin');
    expect(content).toContain(`Password:    ${result.password}`);
    expect(content).toContain('/admin');
  });

  it('повторный запуск не создаёт второго админа и не меняет пароль', async () => {
    const first = await ensureServiceAdmin();
    const second = await ensureServiceAdmin();

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);

    const admins: string[] = [];
    for (const uid of fs.readdirSync(path.join(dataDir, 'users'))) {
      if ((await readStoredUser(uid))?.role === 'admin') admins.push(uid);
    }
    expect(admins).toHaveLength(1);
    expect((await authenticateUser('admin', first.password!)).success).toBe(
      true,
    );
  });

  it('не занимает чужой логин `admin`, а берёт admin-2', async () => {
    const user = await seedUser('admin', 'user-pass-1234');

    const result = await ensureServiceAdmin();
    expect(result.created).toBe(true);
    expect(result.username).toBe('admin-2');

    // Старый аккаунт не тронут: по-прежнему обычный пользователь.
    expect((await readStoredUser(user.uid))?.role).toBe('user');
    expect((await authenticateUser('admin', 'user-pass-1234')).success).toBe(
      true,
    );
    expect((await authenticateUser('admin-2', result.password!)).success).toBe(
      true,
    );
  });

  it('не трогает установку, где уже есть активный админ', async () => {
    const existing = await seedAdmin('boss', 'boss-pass-1234');
    const result = await ensureServiceAdmin();

    expect(result.created).toBe(false);
    expect(fs.readdirSync(path.join(dataDir, 'users'))).toHaveLength(1);
    expect((await readStoredUser(existing.uid))?.username).toBe('boss');
  });

  it('создаёт нового админа, если единственный заблокирован', async () => {
    const existing = await seedAdmin('blocked-admin', 'blocked-pass-1');
    const paths = userPaths(dataDir, existing.uid);
    const stored = readJson(paths.userFile);
    stored.isBlocked = true;
    stored.blockedAt = new Date().toISOString();
    fs.writeFileSync(paths.userFile, JSON.stringify(stored));

    const result = await ensureServiceAdmin();
    expect(result.created).toBe(true);
    expect(result.username).toBe('admin');
    expect((await readStoredUser(existing.uid))?.isBlocked).toBe(true);
  });

  it('повторный bootstrap перезаписывает .initial-admin.txt новым паролем без .bak', async () => {
    const first = await ensureServiceAdmin();
    expect(first.created).toBe(true);
    const file = path.join(dataDir, INITIAL_ADMIN_FILE);
    const firstContent = fs.readFileSync(file, 'utf8');
    expect(firstContent).toContain(`Password:    ${first.password}`);

    // Блокируем единственного админа: следующий bootstrap создаёт нового
    // (`admin` занят, поэтому `admin-2`) и обязан заменить файл учётных данных.
    const firstUid = await resolveLogin(first.username!);
    const paths = userPaths(dataDir, firstUid!);
    const stored = readJson(paths.userFile);
    stored.isBlocked = true;
    stored.blockedAt = new Date().toISOString();
    fs.writeFileSync(paths.userFile, JSON.stringify(stored));

    const second = await ensureServiceAdmin();
    expect(second.created).toBe(true);
    expect(second.username).toBe('admin-2');
    expect(second.password).not.toBe(first.password);

    const content = fs.readFileSync(file, 'utf8');
    expect(content).toContain('Login:       admin-2');
    expect(content).toContain(`Password:    ${second.password}`);
    expect(content).not.toContain(first.password!);
    // overwrite: true — temp+fsync+rename, mode 0600, старый пароль не в .bak.
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    expect(
      fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
  });

  it('runStartupMaintenance дополняет профиль текущей версии и создаёт админа', async () => {
    const user = await seedUser('old-user', 'user-pass-1234');
    const paths = userPaths(dataDir, user.uid);
    const profile = readJson(paths.userFile);
    profile.schemaVersion = USER_SCHEMA_VERSION;
    delete profile.role;
    delete profile.isBlocked;
    fs.writeFileSync(paths.userFile, JSON.stringify(profile));

    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });
    expect(report.profiles).toMatchObject({ total: 1, updated: 1 });
    expect(report.admin?.created).toBe(true);
    expect(readJson(paths.userFile)).toMatchObject({
      schemaVersion: USER_SCHEMA_VERSION,
      role: 'user',
      isBlocked: false,
    });
    expect(output.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          severity: 'info',
          event: 'startup.profiles.checked',
          total: 1,
          updated: 1,
        }),
        expect.objectContaining({
          severity: 'info',
          event: 'startup.admin.created',
          username: report.admin!.username,
        }),
      ]),
    );
    expect(output.human).toContain('Создан служебный администратор');
  });
});

describe('ensureServiceAdmin: тихий вывод кредов (DCS_QUIET_ADMIN_CREDS)', () => {
  it('DCS_QUIET_ADMIN_CREDS=1: пароль не печатается, если .initial-admin.txt записан', async () => {
    vi.stubEnv('DCS_QUIET_ADMIN_CREDS', '1');
    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });

    expect(report.admin?.created).toBe(true);
    const password = report.admin!.password!;
    const file = path.join(dataDir, INITIAL_ADMIN_FILE);
    expect(report.admin?.credentialsFile).toBe(file);
    expect(fs.readFileSync(file, 'utf8')).toContain(password);

    // Баннер подавлен; JSON-событие сообщает путь к файлу и не содержит пароль.
    expect(output.human).toBe('');
    expect(output.events).toContainEqual(
      expect.objectContaining({
        severity: 'info',
        event: 'startup.admin.created',
        username: report.admin!.username,
        credentialsFile: file,
      }),
    );
    expect(JSON.stringify(output.events)).not.toContain(password);
  });

  it('DCS_QUIET_ADMIN_CREDS=true распознаётся как quiet', async () => {
    vi.stubEnv('DCS_QUIET_ADMIN_CREDS', 'true');
    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });

    expect(report.admin?.created).toBe(true);
    expect(report.admin?.credentialsFile).toBe(
      path.join(dataDir, INITIAL_ADMIN_FILE),
    );
    expect(output.human).toBe('');
  });

  it('файл не записан — пароль печатается баннером, несмотря на quiet', async () => {
    vi.stubEnv('DCS_QUIET_ADMIN_CREDS', '1');
    // Каталог на месте файла: rename временного файла поверх каталога падает.
    fs.mkdirSync(path.join(dataDir, INITIAL_ADMIN_FILE));
    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });

    expect(report.admin?.created).toBe(true);
    expect(report.admin?.credentialsFile).toBeUndefined();
    const password = report.admin!.password!;
    expect(output.human).toContain('Создан служебный администратор');
    expect(output.human).toContain('Пароль:');
    expect(output.human).toContain(password);
    // Пароль остаётся только в человекочитаемом баннере, не в JSON.
    expect(JSON.stringify(output.events)).not.toContain(password);
    expect(output.events).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        event: 'admin.bootstrap.credentials_file.failed',
      }),
    );
    expect(output.events).toContainEqual(
      expect.objectContaining({
        severity: 'info',
        event: 'startup.admin.created',
        username: report.admin!.username,
      }),
    );
  });

  it('без quiet-режима (DCS_QUIET_ADMIN_CREDS=0) баннер пароля печатается как раньше', async () => {
    vi.stubEnv('DCS_QUIET_ADMIN_CREDS', '0');
    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });

    expect(report.admin?.created).toBe(true);
    const password = report.admin!.password!;
    expect(output.human).toContain('Создан служебный администратор');
    expect(output.human).toContain('Пароль:');
    expect(output.human).toContain(password);
    expect(output.events).toContainEqual(
      expect.objectContaining({
        severity: 'info',
        event: 'startup.admin.created',
        username: report.admin!.username,
        credentialsFile: report.admin!.credentialsFile,
      }),
    );
    expect(JSON.stringify(output.events)).not.toContain(password);
  });
});

describe('GET /api/admin/users/[uid]/characters', () => {
  it('отдаёт сводку листов D&D и Dark Heresy, 404 на неизвестный uid', async () => {
    const admin = await seedAdmin();
    const user = await seedUser();
    await saveCharacterToServer(
      user.uid,
      makeCharacter('dnd5e', {
        userId: user.uid,
        id: 'dnd-1',
        name: 'Ragnar Testborn',
        level: 3,
        experiencePoints: 900,
      }),
    );
    await saveCharacterToServer(
      user.uid,
      makeCharacter('dh1', { userId: user.uid, id: 'dh-1' }),
    );

    const res = await adminCharactersGet(
      get(
        `http://localhost/api/admin/users/${user.uid}/characters`,
        await sessionHeaders(admin.uid),
      ),
      params(user.uid),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.characters).toHaveLength(2);

    const dnd = body.characters.find(
      (character: { id: string }) => character.id === 'dnd-1',
    );
    // Ядро отдаёт только общие поля и сырой лист: подпись строки собирает
    // плагин слотом `CardSummary`, поэтому `level`/`rank` здесь нет.
    expect(dnd.systemId).toBe('dnd5e');
    expect(dnd.sheet).toMatchObject({ level: 3, name: 'Ragnar Testborn' });
    expect(dnd).not.toHaveProperty('level');
    expect(dnd).not.toHaveProperty('rank');
    expect(dnd).not.toHaveProperty('characterClass');
    expect(typeof dnd.updatedAt).toBe('string');

    const dh = body.characters.find(
      (character: { id: string }) => character.id === 'dh-1',
    );
    expect(dh.systemId).toBe('dh1');
    // Ранг есть в листе, но ядро о нём не знает.
    expect(dh.sheet).toHaveProperty('rank');
    expect(dh).not.toHaveProperty('rank');

    const missing = await adminCharactersGet(
      get(
        'http://localhost/api/admin/users/00000000-0000-4000-8000-000000000004/characters',
        await sessionHeaders(admin.uid),
      ),
      params('00000000-0000-4000-8000-000000000004'),
    );
    expect(missing.status).toBe(404);
  });

  it('403 обычному пользователю', async () => {
    const user = await seedUser();
    const res = await adminCharactersGet(
      get(
        `http://localhost/api/admin/users/${user.uid}/characters`,
        await sessionHeaders(user.uid),
      ),
      params(user.uid),
    );
    expect(res.status).toBe(403);
  });
});
