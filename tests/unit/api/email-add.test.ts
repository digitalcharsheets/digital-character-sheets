import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { POST as addRoute } from '@/app/api/auth/email/add/route';
import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { getEmailIndexFile } from '@/lib/data-dir';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { sessionHeaders } from '@tests/support';
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { setupMailApiTest } from '@tests/support/mail-api';
import { writeMailConfig } from '@tests/support/mail-config';
import { queuedToken } from '@tests/support/mail-queue';

const mailApi = setupMailApiTest();

async function plainUser(username = 'plain-login') {
  const { uid } = await loginAs(username);
  return { uid, headers: await sessionHeaders(uid) };
}

describe('POST /api/auth/email/add', () => {
  it('без пароля не добавляет адрес', async () => {
    const user = await plainUser();
    const response = await addRoute(
      json({ email: 'new@example.com' }, user.headers),
    );
    expect(response.status).toBe(403);
    expect(
      (await getStoredUser(user.uid))?.pendingContactEmail,
    ).toBeUndefined();
  });

  it('добавляет адрес в pending и отправляет подтверждение без смены логина', async () => {
    const user = await plainUser();
    const response = await addRoute(
      json(
        { email: 'new@example.com', currentPassword: TEST_PASSWORD },
        user.headers,
      ),
    );
    expect(response.status).toBe(200);

    const after = await getStoredUser(user.uid);
    expect(after?.username).toBe('plain-login');
    expect(after?.contactEmail).toBeUndefined();
    expect(after?.pendingContactEmail).toBe('new@example.com');

    const token = queuedToken('verify');
    const confirm = await confirmRoute(json({ token }));
    expect(confirm.status).toBe(200);
    const verified = await getStoredUser(user.uid);
    expect(verified?.contactEmail).toBe('new@example.com');
    expect(verified?.contactEmailVerifiedAt).toBeTruthy();
    expect(verified?.contactEmailSource).toBe('manual-add');
    expect(verified?.username).toBe('plain-login');
  });

  it('не даёт занять подтверждённый адрес другого аккаунта', async () => {
    const owner = await plainUser('owner@example.com');
    const ownerUser = await getStoredUser(owner.uid);
    await writeStoredUser(owner.uid, {
      ...ownerUser!,
      contactEmail: 'taken@example.com',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
      contactEmailStatus: 'ok',
    });
    fs.mkdirSync(path.dirname(getEmailIndexFile()), { recursive: true });
    fs.writeFileSync(
      getEmailIndexFile(),
      JSON.stringify({
        version: 1,
        emails: { 'taken@example.com': owner.uid },
      }),
    );

    const user = await plainUser();
    const response = await addRoute(
      json(
        { email: 'taken@example.com', currentPassword: TEST_PASSWORD },
        user.headers,
      ),
    );
    expect(response.status).toBe(409);
    expect(
      (await getStoredUser(user.uid))?.pendingContactEmail,
    ).toBeUndefined();
  });

  it('не меняет уже существующий контакт', async () => {
    const { uid } = await loginAs('with@example.com');
    const user = await getStoredUser(uid);
    await writeStoredUser(uid, {
      ...user!,
      contactEmail: 'with@example.com',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
    });
    const response = await addRoute(
      json(
        { email: 'other@example.com', currentPassword: TEST_PASSWORD },
        await sessionHeaders(uid),
      ),
    );
    expect(response.status).toBe(409);
    expect((await response.json()).reason).toBe('email_exists');
  });

  it('при выключенной почте — 503', async () => {
    const user = await plainUser();
    writeMailConfig(mailApi.dataDir, false);
    const response = await addRoute(
      json(
        { email: 'new@example.com', currentPassword: TEST_PASSWORD },
        user.headers,
      ),
    );
    expect(response.status).toBe(503);
    expect((await response.json()).reason).toBe('mail_disabled');
  });

  it('валидирует адрес', async () => {
    const user = await plainUser();
    const response = await addRoute(
      json(
        { email: 'not-an-email', currentPassword: TEST_PASSWORD },
        user.headers,
      ),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).reason).toBe('invalid_email');
  });
});
