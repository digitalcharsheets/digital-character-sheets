import { describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { PUT as profileRoute } from '@/app/api/auth/profile/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { getEmailIndexFile } from '@/lib/data-dir';
import { getStoredUser } from '@/lib/server-auth';

import { readJson, sessionHeaders } from '@tests/support';
import { TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { setupMailApiTest } from '@tests/support/mail-api';
import { writeMailConfig } from '@tests/support/mail-config';
import { queuedMailJobs, queuedToken } from '@tests/support/mail-queue';
import { createVerifiedMailUser } from '@tests/support/mail-users';

const mailApi = setupMailApiTest();

describe('смена email-логина', () => {
  it('без пароля/2FA не проходит', async () => {
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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

    const jobs = queuedMailJobs();
    expect(jobs.filter((job) => job.kind === 'verify')).toHaveLength(1);
    const security = jobs.find((job) => job.kind === 'security');
    expect(security).toMatchObject({
      event: 'email_changed',
      to: 'old@example.com',
    });
  });

  it('подтверждение переносит контакт, обновляет индекс и гасит сессии', async () => {
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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

    const token = queuedToken('verify');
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
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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
    expect(queuedMailJobs()).toHaveLength(0);
  });

  it('смена пароля присылает security-письмо на подтверждённый адрес', async () => {
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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
    const security = queuedMailJobs().find(
      (job) => job.event === 'password_changed',
    );
    expect(security).toMatchObject({
      kind: 'security',
      to: 'old@example.com',
    });
  });

  it('email → обычный логин сохраняет подтверждённый контакт', async () => {
    const { uid, user } = await createVerifiedMailUser('old@example.com');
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
    expect(queuedMailJobs().some((job) => job.event === 'login_changed')).toBe(
      true,
    );
  });
});
