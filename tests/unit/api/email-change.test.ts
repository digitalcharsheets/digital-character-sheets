import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { PUT as profileRoute } from '@/app/api/auth/profile/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { getEmailIndexFile, getMailOutboxDir } from '@/lib/data-dir';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { readJson, sessionHeaders } from '@tests/support';
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { setupMailApiTest } from '@tests/support/mail-api';
import { writeMailConfig } from '@tests/support/mail-config';

const mailApi = setupMailApiTest();

async function verifiedUser(username = 'old@example.com') {
  const { uid } = await loginAs(username);
  const user = await getStoredUser(uid);
  const now = new Date().toISOString();
  await writeStoredUser(uid, {
    ...user!,
    contactEmail: username,
    contactEmailVerifiedAt: now,
    contactEmailStatus: 'ok',
    contactEmailSource: 'login-registration',
  });
  fs.mkdirSync(path.dirname(getEmailIndexFile()), { recursive: true });
  fs.writeFileSync(
    getEmailIndexFile(),
    JSON.stringify({ version: 1, emails: { [username]: uid } }),
  );
  return { uid, user: user! };
}

function queuedJobs(): Array<Record<string, unknown>> {
  const dir = getMailOutboxDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((name) => readJson<Record<string, unknown>>(path.join(dir, name)));
}

function verifyToken(): string {
  const job = queuedJobs().find((item) => item.kind === 'verify');
  expect(job).toBeTruthy();
  const match = /#token=([A-Za-z0-9_-]+)/.exec(String(job!.text));
  expect(match).not.toBeNull();
  return match![1];
}

describe('смена email-логина', () => {
  it('без пароля/2FA не проходит', async () => {
    const { uid, user } = await verifiedUser();
    const res = await profileRoute(
      json(
        { newUsername: 'new@example.com', newDisplayName: user.displayName },
        await sessionHeaders(uid),
      ),
    );
    expect(res.status).toBe(403);
    expect((await getStoredUser(uid))?.username).toBe('old@example.com');
  });

  it('с паролем: новый адрес в pending, старый получает уведомление', async () => {
    const { uid, user } = await verifiedUser();
    const res = await profileRoute(
      json(
        {
          newUsername: 'new@example.com',
          newDisplayName: user.displayName,
          currentPassword: TEST_PASSWORD,
        },
        await sessionHeaders(uid),
      ),
    );
    expect(res.status).toBe(200);

    const updated = await getStoredUser(uid);
    expect(updated?.username).toBe('new@example.com');
    expect(updated?.contactEmail).toBe('old@example.com');
    expect(updated?.pendingContactEmail).toBe('new@example.com');

    const jobs = queuedJobs();
    expect(jobs.filter((job) => job.kind === 'verify')).toHaveLength(1);
    const security = jobs.find((job) => job.kind === 'security');
    expect(security).toMatchObject({
      event: 'email_changed',
      to: 'old@example.com',
    });
  });

  it('подтверждение переносит контакт, обновляет индекс и гасит сессии', async () => {
    const { uid, user } = await verifiedUser();
    const headers = await sessionHeaders(uid);
    expect(
      (
        await profileRoute(
          json(
            {
              newUsername: 'new@example.com',
              newDisplayName: user.displayName,
              currentPassword: TEST_PASSWORD,
            },
            headers,
          ),
        )
      ).status,
    ).toBe(200);

    const token = verifyToken();
    const confirm = await confirmRoute(json({ token }));
    expect(confirm.status).toBe(200);

    const updated = await getStoredUser(uid);
    expect(updated?.contactEmail).toBe('new@example.com');
    expect(updated?.contactEmailVerifiedAt).toBeTruthy();
    expect(updated?.pendingContactEmail).toBeUndefined();
    expect(readJson(getEmailIndexFile()).emails).toEqual({
      'new@example.com': uid,
    });

    // Подтверждение смены адреса отзывает остальные сессии.
    const session = await sessionRoute(
      new Request('http://localhost/api/auth/session', {
        headers,
      }),
    );
    expect(session.status).toBe(401);
  });

  it('при выключенной почте адрес копируется без pending и писем', async () => {
    const { uid, user } = await verifiedUser('old@example.com');
    writeMailConfig(mailApi.dataDir, false);
    const res = await profileRoute(
      json(
        {
          newUsername: 'new@example.com',
          newDisplayName: user.displayName,
          currentPassword: TEST_PASSWORD,
        },
        await sessionHeaders(uid),
      ),
    );
    expect(res.status).toBe(200);

    const updated = await getStoredUser(uid);
    expect(updated?.contactEmail).toBe('new@example.com');
    expect(updated?.contactEmailVerifiedAt).toBeUndefined();
    expect(updated?.pendingContactEmail).toBeUndefined();
    expect(queuedJobs()).toHaveLength(0);
  });

  it('смена пароля присылает security-письмо на подтверждённый адрес', async () => {
    const { uid, user } = await verifiedUser();
    const res = await profileRoute(
      json(
        {
          newUsername: user.username,
          newDisplayName: user.displayName,
          newPassword: 'new-password-123',
          currentPassword: TEST_PASSWORD,
        },
        await sessionHeaders(uid),
      ),
    );
    expect(res.status).toBe(200);
    const security = queuedJobs().find(
      (job) => job.event === 'password_changed',
    );
    expect(security).toMatchObject({
      kind: 'security',
      to: 'old@example.com',
    });
  });

  it('email → обычный логин сохраняет подтверждённый контакт', async () => {
    const { uid, user } = await verifiedUser();
    const res = await profileRoute(
      json(
        {
          newUsername: 'plain',
          newDisplayName: user.displayName,
          currentPassword: TEST_PASSWORD,
        },
        await sessionHeaders(uid),
      ),
    );
    expect(res.status).toBe(200);
    const updated = await getStoredUser(uid);
    expect(updated?.username).toBe('plain');
    expect(updated?.contactEmail).toBe('old@example.com');
    expect(updated?.contactEmailVerifiedAt).toBeTruthy();
    expect(queuedJobs().some((job) => job.event === 'login_changed')).toBe(
      true,
    );
  });
});
