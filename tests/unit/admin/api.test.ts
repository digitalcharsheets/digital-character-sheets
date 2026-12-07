/**
 * Админский API: страницы/фильтры/сортировки, создание, восстановление,
 * статусы листов и агрегаты обзора.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as adminStatsGet } from '@/app/api/admin/stats/route';
import { GET as adminCharsGet } from '@/app/api/admin/users/[uid]/characters/route';
import { POST as adminRestorePost } from '@/app/api/admin/users/[uid]/restore/route';
import {
  GET as adminUsersGet,
  POST as adminUsersPost,
} from '@/app/api/admin/users/route';
import { listGameModules } from '@/games/registry';
import { registerUser } from '@/lib/server-auth';
import {
  archiveCharacterFromServer,
  resetWriteSeqGuard,
  saveCharacterToServer,
  trashCharacterFromServer,
} from '@/lib/server-storage';

import {
  makeCharacter,
  removeDir,
  sessionHeaders,
  sudoHeaders,
  useTempDataDir,
} from '@tests/support';
import { seedAdmin, seedUser } from '@tests/support/admin-flows';
import { json, req } from '@tests/support/http';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

const userParams = (uid: string) => ({
  params: Promise.resolve({ uid }),
});

const PHRASE = 'amber cobalt lantern silver ember frost';

describe('GET /api/admin/users — фильтры и страницы', () => {
  it('фильтрует по роли/статусу и отдаёт total/page/pageSize', async () => {
    const admin = await seedAdmin();
    await seedUser('hero');
    const blocked = await seedUser('blocked-hero');
    const { updateUserByAdmin } = await import('@/lib/admin-users');
    expect(
      (await updateUserByAdmin(admin.uid, blocked.uid, { isBlocked: true }))
        .success,
    ).toBe(true);

    const headers = await sudoHeaders(admin.uid);
    const page = await adminUsersGet(
      req(
        'http://localhost/api/admin/users?page=1&pageSize=25&status=blocked&sort=user&order=asc',
        'GET',
        headers,
      ),
    );
    expect(page.status).toBe(200);
    const body = await page.json();
    expect(body.total).toBe(1);
    expect(body.page).toBe(1);
    expect(body.pageSize).toBe(25);
    expect(body.users).toHaveLength(1);
    expect(body.users[0].username).toBe('blocked-hero');
    expect(body.users[0].status).toBe('blocked');
    expect(body.stats.deletedUsers).toBe(0);
  });

  it('показывает удалённый аккаунт со статусом и сроком корзины', async () => {
    const admin = await seedAdmin();
    const user = await seedUser('deleted-hero');
    const { deleteUserByAdmin } = await import('@/lib/admin-users');
    expect((await deleteUserByAdmin(admin.uid, user.uid)).success).toBe(true);

    const headers = await sudoHeaders(admin.uid);
    const response = await adminUsersGet(
      req(
        'http://localhost/api/admin/users?page=1&pageSize=25&status=deleted',
        'GET',
        headers,
      ),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(1);
    expect(body.users[0]).toMatchObject({
      uid: user.uid,
      username: 'deleted-hero',
      status: 'deleted',
    });
    expect(body.users[0].deletedAt).toBeTruthy();
    expect(body.users[0].expiresAt).toBeTruthy();
    expect(body.stats.deletedUsers).toBe(1);
    expect(body.stats.totalUsers).toBe(1);
  });

  it('отдаёт вторую страницу и сохраняет total после сортировки', async () => {
    const admin = await seedAdmin();
    for (let index = 1; index <= 26; index += 1) {
      const created = await registerUser(
        `page-user-${String(index).padStart(2, '0')}`,
        'page-pass-1234',
        `Page User ${index}`,
        PHRASE,
      );
      expect(created.success).toBe(true);
    }

    const headers = await sudoHeaders(admin.uid);
    const second = await adminUsersGet(
      req(
        'http://localhost/api/admin/users?page=2&pageSize=25&sort=user&order=asc',
        'GET',
        headers,
      ),
    );
    const body = await second.json();
    // 27 профилей (admin + 26), на второй странице — 2.
    expect(body.total).toBe(27);
    expect(body.users).toHaveLength(2);
  });
});

describe('sudo на админских мутациях', () => {
  it('без окна — 403 sudo_required, чтение остаётся доступным', async () => {
    const admin = await seedAdmin();
    const plain = await sessionHeaders(admin.uid);

    const read = await adminUsersGet(
      req('http://localhost/api/admin/users?page=1&pageSize=25', 'GET', plain),
    );
    expect(read.status).toBe(200);

    const create = await adminUsersPost(
      json(
        {
          username: 'no-sudo',
          password: 'no-sudo-pass-1234',
          recoveryPhrase: PHRASE,
        },
        plain,
      ),
    );
    expect(create.status).toBe(403);
    expect((await create.json()).reason).toBe('sudo_required');
  });
});

describe('создание и восстановление через API', () => {
  it('создаёт пользователя, не требует открытой регистрации и уважает резерв', async () => {
    const admin = await seedAdmin();
    const headers = await sudoHeaders(admin.uid);

    const created = await adminUsersPost(
      json(
        {
          username: 'created-by-admin',
          password: 'created-pass-1234',
          displayName: 'Created By Admin',
          recoveryPhrase: PHRASE,
          role: 'tester',
        },
        headers,
      ),
    );
    expect(created.status).toBe(200);
    const body = await created.json();
    expect(body.user.role).toBe('tester');
    expect(body.user.mustChangePassword).toBe(true);

    const duplicate = await adminUsersPost(
      json(
        {
          username: 'created-by-admin',
          password: 'another-pass-1234',
          recoveryPhrase: PHRASE,
        },
        headers,
      ),
    );
    expect(duplicate.status).toBe(409);

    await import('@/lib/admin-users').then(({ deleteUserByAdmin }) =>
      deleteUserByAdmin(admin.uid, body.user.uid),
    );

    const reserved = await adminUsersPost(
      json(
        {
          username: 'created-by-admin',
          password: 'another-pass-1234',
          recoveryPhrase: PHRASE,
        },
        headers,
      ),
    );
    expect(reserved.status).toBe(409);

    const restored = await adminRestorePost(
      req('http://localhost/api/admin/users/x/restore', 'POST', headers),
      userParams(body.user.uid),
    );
    expect(restored.status).toBe(200);
    expect((await restored.json()).user.status).toBe('active');
  });
});

describe('листы и статистика', () => {
  it('помечает активные, архивные и удалённые листы', async () => {
    const admin = await seedAdmin();
    const user = await seedUser('sheets-hero');
    const headers = await sudoHeaders(admin.uid);
    const [firstModule, secondModule, thirdModule] = listGameModules();
    const activeId = `${firstModule.id}-active`;
    const archivedId = `${secondModule.id}-archived`;
    const trashedId = `${thirdModule.id}-trashed`;

    await saveCharacterToServer(
      user.uid,
      makeCharacter(firstModule.id, { userId: user.uid, id: activeId }),
    );
    await saveCharacterToServer(
      user.uid,
      makeCharacter(secondModule.id, { userId: user.uid, id: archivedId }),
    );
    await saveCharacterToServer(
      user.uid,
      makeCharacter(thirdModule.id, { userId: user.uid, id: trashedId }),
    );
    expect(await archiveCharacterFromServer(user.uid, archivedId)).toBeTruthy();
    expect(await trashCharacterFromServer(user.uid, trashedId)).toBeTruthy();

    const response = await adminCharsGet(
      req('http://localhost/api/admin/users/x/characters', 'GET', headers),
      userParams(user.uid),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    const byId = new Map(
      body.characters.map((item: { id: string; status: string }) => [
        item.id,
        item.status,
      ]),
    );
    expect(byId.get(activeId)).toBe('active');
    expect(byId.get(archivedId)).toBe('archived');
    expect(byId.get(trashedId)).toBe('trashed');
    const trashed = body.characters.find(
      (item: { id: string }) => item.id === trashedId,
    );
    expect(trashed.deletedAt).toBeTruthy();
    expect(trashed.expiresAt).toBeTruthy();
  });

  it('отдаёт агрегаты без uid/логинов и считает удалённых отдельно', async () => {
    const admin = await seedAdmin();
    const user = await seedUser('stats-hero');
    const [firstModule] = listGameModules();
    await saveCharacterToServer(
      user.uid,
      makeCharacter(firstModule.id, { userId: user.uid, id: 'stats-sheet' }),
    );

    const { deleteUserByAdmin } = await import('@/lib/admin-users');
    expect((await deleteUserByAdmin(admin.uid, user.uid)).success).toBe(true);

    const headers = await sudoHeaders(admin.uid);
    const response = await adminStatsGet(
      req('http://localhost/api/admin/stats', 'GET', headers),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.stats.deletedUsers).toBe(1);
    expect(body.stats.totalCharacters).toBe(0);
    expect(body.activity.sessionsActive).toBeGreaterThanOrEqual(0);
    expect(body.server.cpuCount).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain('"uid"');
    expect(JSON.stringify(body)).not.toContain('stats-hero');
  });
});
