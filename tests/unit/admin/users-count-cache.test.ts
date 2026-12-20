/**
 * /api/admin/users без N+1: счётчики листов кэшируются по каталогу на короткий
 * TTL. Первый GET на 200 пользователях читает каталоги один раз, повторный —
 * не делает ни одного `readdir` по `characters/`; правка листа и
 * delete/restore аккаунта инвалидируют запись, а TTL возвращает чтение.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as adminUsersGet } from '@/app/api/admin/users/route';
import { listGameModules } from '@/games/registry';
import { deleteUserByAdmin, restoreUserByAdmin } from '@/lib/admin';
import { resetWriteSeqGuard, saveCharacterToServer } from '@/lib/characters';
import { newUid } from '@/lib/ids';
import { getCharactersDir } from '@/lib/storage';

import {
  makeCharacter,
  removeDir,
  sudoHeaders,
  useTempDataDir,
} from '@tests/support';
import { get, seedAdmin } from '@tests/support/admin-flows';
import { createUserFolder } from '@tests/support/server-storage';

const USER_COUNT = 200;

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  removeDir(dataDir);
  resetWriteSeqGuard();
});

function request(url: string, headers: Record<string, string>) {
  return get(`http://localhost${url}`, headers);
}

/** `readdir` по каталогам листов (`.../characters`), а не по `users/`/корзине. */
function characterDirReads(spy: {
  mock: { calls: ReadonlyArray<readonly unknown[]> };
}): number {
  return spy.mock.calls.filter(([dir]) =>
    String(dir).endsWith(`${path.sep}characters`),
  ).length;
}

async function seedManyUsers(
  count: number,
  sheetsPerUser: number,
): Promise<{ uid: string; username: string }[]> {
  const users: { uid: string; username: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const uid = newUid();
    const username = `cache-user-${String(index).padStart(3, '0')}`;
    await createUserFolder(uid, username, `Cache User ${index}`);
    const charsDir = getCharactersDir(uid);
    await fs.mkdir(charsDir, { recursive: true });
    for (let sheet = 0; sheet < sheetsPerUser; sheet += 1) {
      await fs.writeFile(
        path.join(charsDir, `sheet-${sheet}.json`),
        '{}',
        'utf8',
      );
    }
    // `.meta.json` не считается листом.
    await fs.writeFile(path.join(charsDir, 'sheet-0.meta.json'), '{}', 'utf8');
    users.push({ uid, username });
  }
  return users;
}

describe('GET /api/admin/users: кэш счётчиков листов', () => {
  it('200 пользователей: первый GET считает каталоги один раз, повторный — из кэша', async () => {
    const admin = await seedAdmin();
    const headers = await sudoHeaders(admin.uid);
    const users = await seedManyUsers(USER_COUNT, 2);
    const totalSheets = USER_COUNT * 2;

    const readdirSpy = vi.spyOn(fs, 'readdir');
    const first = await adminUsersGet(
      request(
        '/api/admin/users?page=1&pageSize=100&sort=user&order=asc',
        headers,
      ),
    );
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.total).toBe(USER_COUNT + 1);
    expect(firstBody.stats.totalCharacters).toBe(totalSheets);
    // admin + 200 пользователей: по одному readdir на каталог листов.
    expect(characterDirReads(readdirSpy)).toBe(USER_COUNT + 1);

    readdirSpy.mockClear();
    const second = await adminUsersGet(
      request(
        '/api/admin/users?page=1&pageSize=100&sort=user&order=asc',
        headers,
      ),
    );
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.stats.totalCharacters).toBe(totalSheets);
    // Повторный GET не читает каталоги листов: N+1 нет.
    expect(characterDirReads(readdirSpy)).toBe(0);
    // Список и фильтры при этом по-прежнему читают users/ и корзину.
    expect(readdirSpy).toHaveBeenCalled();

    // Поиск одного пользователя отдаёт его счётчик из кэша.
    const one = await adminUsersGet(
      request(`/api/admin/users?q=${users[0].username}`, headers),
    );
    expect(one.status).toBe(200);
    const oneBody = await one.json();
    expect(oneBody.users).toHaveLength(1);
    expect(oneBody.users[0]).toMatchObject({
      uid: users[0].uid,
      characterCount: 2,
    });
  });

  it('создание листа инвалидирует счётчик; TTL возвращает чтение каталога', async () => {
    const admin = await seedAdmin();
    const headers = await sudoHeaders(admin.uid);
    const [user] = await seedManyUsers(1, 2);

    const first = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    expect((await first.json()).users[0].characterCount).toBe(2);

    // Новая запись через API листов сбрасывает кэш каталога.
    await saveCharacterToServer(
      user.uid,
      makeCharacter(listGameModules()[0].id, {
        id: 'new-sheet',
        userId: user.uid,
      }),
    );
    const readdirSpy = vi.spyOn(fs, 'readdir');
    const afterCreate = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    expect((await afterCreate.json()).users[0].characterCount).toBe(3);
    expect(characterDirReads(readdirSpy)).toBe(1);

    // В пределах TTL повтор не читает каталог.
    readdirSpy.mockClear();
    const cached = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    expect((await cached.json()).users[0].characterCount).toBe(3);
    expect(characterDirReads(readdirSpy)).toBe(0);

    // Через 30 секунд кэш протухает и счётчик читается заново.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 31_000);
    readdirSpy.mockClear();
    const expired = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    expect((await expired.json()).users[0].characterCount).toBe(3);
    // Счётчики считаются для всех профилей (admin + пользователь), а не
    // только для результата поиска: оба каталога протухли.
    expect(characterDirReads(readdirSpy)).toBe(2);
  });

  it('delete/restore аккаунта: счётчик удалённого и восстановленного верен', async () => {
    const admin = await seedAdmin();
    const headers = await sudoHeaders(admin.uid);
    const [user] = await seedManyUsers(1, 2);

    // Прогреваем кэш активного каталога.
    const before = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    expect((await before.json()).users[0].characterCount).toBe(2);

    expect((await deleteUserByAdmin(admin.uid, user.uid)).success).toBe(true);
    const deleted = await adminUsersGet(
      request('/api/admin/users?status=deleted', headers),
    );
    const deletedBody = await deleted.json();
    expect(deletedBody.users).toHaveLength(1);
    expect(deletedBody.users[0]).toMatchObject({
      uid: user.uid,
      status: 'deleted',
      characterCount: 2,
    });

    expect((await restoreUserByAdmin(user.uid)).success).toBe(true);
    const restored = await adminUsersGet(
      request(`/api/admin/users?q=${user.username}`, headers),
    );
    const restoredBody = await restored.json();
    expect(restoredBody.users).toHaveLength(1);
    expect(restoredBody.users[0]).toMatchObject({
      uid: user.uid,
      status: 'active',
      characterCount: 2,
    });
  });
});
