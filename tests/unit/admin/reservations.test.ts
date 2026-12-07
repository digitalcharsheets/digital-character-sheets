/**
 * Резервы удалённых аккаунтов: логин и подтверждённый email нельзя занять,
 * пока каталог в корзине; restore возвращает аккаунт, cleanup освобождает.
 */

import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  findReservedEmail,
  findReservedLogin,
  rebuildAccountReservations,
} from '@/lib/account-reservations';
import {
  createUserByAdmin,
  deleteUserByAdmin,
  restoreUserByAdmin,
  updateUserByAdmin,
} from '@/lib/admin-users';
import { getAccountReservationsFile, getAccountTrashDir } from '@/lib/data-dir';
import { withDataLock } from '@/lib/data-lock';
import {
  claimEmailInIndex,
  readEmailIndexForUpdate,
  writeEmailIndex,
} from '@/lib/mail/email-index';
import {
  accountExists,
  authenticateUser,
  registerUser,
} from '@/lib/server-auth';
import { resetWriteSeqGuard } from '@/lib/server-storage';
import { cleanupExpiredTrash } from '@/lib/trash';
import { resolveLogin } from '@/lib/user-index';
import { readStoredUser, writeStoredUser } from '@/lib/user-schema';

import { removeDir, useTempDataDir } from '@tests/support';
import { seedAdmin, seedUser } from '@tests/support/admin-flows';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

const PHRASE = 'amber cobalt lantern silver ember frost';

async function verifyContactEmail(uid: string, email: string): Promise<void> {
  await withDataLock(async () => {
    const user = await readStoredUser(uid);
    expect(user).not.toBeNull();
    await writeStoredUser(uid, {
      ...user!,
      contactEmail: email,
      contactEmailVerifiedAt: new Date().toISOString(),
      contactEmailSource: 'manual-add',
    });
    const index = await readEmailIndexForUpdate();
    const claimed = claimEmailInIndex(index, email, uid);
    expect(claimed.ok).toBe(true);
    await writeEmailIndex(index);
  });
}

describe('резервы удалённого аккаунта', () => {
  it('не даёт занять логин до очистки корзины и освобождает после', async () => {
    const admin = await seedAdmin();
    const user = await seedUser('hero');

    const deleted = await deleteUserByAdmin(admin.uid, user.uid);
    expect(deleted.success).toBe(true);
    expect(await resolveLogin('hero')).toBeNull();
    expect(await findReservedLogin('hero')).not.toBeNull();
    expect(await accountExists('hero')).toBe(true);

    // Ни регистрация, ни «первый вход создаёт аккаунт» не должны обойти резерв.
    const registration = await registerUser(
      'hero',
      'new-pass-12345',
      'Hero',
      PHRASE,
    );
    expect(registration.success).toBe(false);
    expect(registration.reason).toBe('exists');

    const login = await authenticateUser('hero', user.password);
    expect(login.success).toBe(false);
    expect(login.reason).toBe('no_account');

    // Пересборка из корзины восстанавливает тот же резерв.
    fs.rmSync(getAccountReservationsFile(), { force: true });
    expect(await findReservedLogin('hero')).not.toBeNull();
    await rebuildAccountReservations();

    const restored = await restoreUserByAdmin(user.uid);
    expect(restored.success).toBe(true);
    expect(await findReservedLogin('hero')).toBeNull();
    expect(await resolveLogin('hero')).toBe(user.uid);

    const back = await authenticateUser('hero', user.password);
    expect(back.success).toBe(true);

    // Повторное удаление и просроченная очистка освобождают логин.
    expect((await deleteUserByAdmin(admin.uid, user.uid)).success).toBe(true);
    expect(await findReservedLogin('hero')).not.toBeNull();
    await cleanupExpiredTrash({
      force: true,
      now: Date.now() + 15 * 24 * 60 * 60 * 1000,
    });
    expect(await findReservedLogin('hero')).toBeNull();

    const afterCleanup = await registerUser(
      'hero',
      'fresh-pass-12345',
      'Hero',
      PHRASE,
    );
    expect(afterCleanup.success).toBe(true);
  });

  it('резервирует подтверждённый email и запрещает переименование в него', async () => {
    const admin = await seedAdmin();
    const victim = await seedUser('victim');
    const other = await seedUser('other');
    await verifyContactEmail(victim.uid, 'victim@example.com');

    expect((await deleteUserByAdmin(admin.uid, victim.uid)).success).toBe(true);
    expect(await findReservedEmail('victim@example.com')).not.toBeNull();

    const rename = await updateUserByAdmin(admin.uid, other.uid, {
      username: 'victim@example.com',
    });
    expect(rename.success).toBe(false);
    expect(rename.reason).toBe('email_unavailable');

    const restored = await restoreUserByAdmin(victim.uid);
    expect(restored.success).toBe(true);
    expect(await findReservedEmail('victim@example.com')).toBeNull();
  });

  it('создание через админку не обходит резерв и не требует открытой регистрации', async () => {
    const admin = await seedAdmin();
    const victim = await seedUser('victim');
    expect((await deleteUserByAdmin(admin.uid, victim.uid)).success).toBe(true);

    const blocked = await createUserByAdmin({
      username: 'victim',
      password: 'another-pass-1234',
      displayName: 'Another',
      recoveryPhrase: PHRASE,
      role: 'user',
    });
    expect(blocked.success).toBe(false);
    expect(blocked.reason).toBe('username_taken');

    const created = await createUserByAdmin({
      username: 'new-hero',
      password: 'another-pass-1234',
      displayName: 'New Hero',
      recoveryPhrase: PHRASE,
      role: 'tester',
      mustChangePassword: true,
    });
    expect(created.success).toBe(true);
    expect(created.user?.role).toBe('tester');
    expect(created.user?.status).toBe('active');
    expect(created.user?.mustChangePassword).toBe(true);
  });

  it('не восстанавливает истёкшую тень и не трогает чужие индексы', async () => {
    const admin = await seedAdmin();
    const user = await seedUser('expired');
    expect((await deleteUserByAdmin(admin.uid, user.uid)).success).toBe(true);

    const trashRoot = getAccountTrashDir();
    const entry = fs.readdirSync(trashRoot)[0];
    expect(entry).toBeTruthy();
    const metaPath = path.join(trashRoot, entry!, 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<
      string,
      unknown
    >;
    fs.writeFileSync(
      metaPath,
      JSON.stringify({
        ...meta,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    );

    const restored = await restoreUserByAdmin(user.uid);
    expect(restored.success).toBe(false);
    expect(restored.reason).toBe('trash_expired');
    expect(fs.existsSync(path.join(trashRoot, entry!))).toBe(true);
  });
});
