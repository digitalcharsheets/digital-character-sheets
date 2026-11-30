import { describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/recover/email/confirm/route';
import { POST as requestRoute } from '@/app/api/auth/recover/email/request/route';
import { POST as loginRoute } from '@/app/api/auth/route';
import { GET as sessionRoute } from '@/app/api/auth/session/route';
import { issueEmailToken } from '@/lib/mail/tokens';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

import { sessionHeaders } from '@tests/support';
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import { setupMailApiTest } from '@tests/support/mail-api';
import { writeMailConfig } from '@tests/support/mail-config';
import { queuedMailJobs, queuedToken } from '@tests/support/mail-queue';
import { createVerifiedMailUser } from '@tests/support/mail-users';

const mailApi = setupMailApiTest();

function request(identifier: string) {
  return requestRoute(
    json({ identifier }, { 'content-type': 'application/json' }),
  );
}

describe('POST /api/auth/recover/email/request', () => {
  it('при выключенной почте — 503', async () => {
    writeMailConfig(mailApi.dataDir, false);
    const res = await request('hero@example.com');
    expect(res.status).toBe(503);
    expect((await res.json()).reason).toBe('mail_disabled');
  });

  it('несуществующий аккаунт и невалидный identifier отвечают нейтрально', async () => {
    const missing = await request('nobody@example.com');
    expect(missing.status).toBe(200);
    expect((await missing.json()).success).toBe(true);
    expect(queuedMailJobs().filter((job) => job.kind === 'reset')).toHaveLength(
      0,
    );

    const invalid = await request('  ');
    expect(invalid.status).toBe(400);
  });

  it('неподтверждённый адрес письма не получает', async () => {
    const { uid } = await loginAs('hero@example.com');
    await request('hero@example.com');
    expect(queuedMailJobs().filter((job) => job.kind === 'reset')).toHaveLength(
      0,
    );
    expect(await getStoredUser(uid)).toBeTruthy();
  });

  it('подтверждённый адрес получает reset-письмо по логину и по email', async () => {
    await createVerifiedMailUser('hero@example.com', { totp: true });
    expect((await request('hero@example.com')).status).toBe(200);
    expect(queuedMailJobs().filter((job) => job.kind === 'reset')).toHaveLength(
      1,
    );

    const byEmail = await request('hero@example.com');
    expect(byEmail.status).toBe(200);
    expect(queuedMailJobs().filter((job) => job.kind === 'reset')).toHaveLength(
      2,
    );
  });

  it('блокировка скрывает отправку, ответ тот же', async () => {
    const { uid, user } = await createVerifiedMailUser('hero@example.com', {
      totp: true,
    });
    await writeStoredUser(uid, {
      ...user,
      isBlocked: true,
      blockedAt: new Date().toISOString(),
    });
    const res = await request('hero@example.com');
    expect(res.status).toBe(200);
    expect(queuedMailJobs().filter((job) => job.kind === 'reset')).toHaveLength(
      0,
    );
  });
});

describe('POST /api/auth/recover/email/confirm', () => {
  it('меняет пароль, снимает TOTP, гасит сессии и не создаёт новую', async () => {
    const { uid } = await createVerifiedMailUser('hero@example.com', {
      totp: true,
    });
    expect((await request('hero@example.com')).status).toBe(200);
    const token = queuedToken('reset');
    const headers = await sessionHeaders(uid);

    const res = await confirmRoute(
      json({ token, newPassword: 'new-password-123' }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();

    const updated = await getStoredUser(uid);
    expect(updated?.totp).toBeUndefined();
    expect(updated?.totpBackupCodes).toBeUndefined();
    expect(updated?.contactEmail).toBe('hero@example.com');

    // Старая сессия погашена.
    const session = await sessionRoute(
      new Request('http://localhost/api/auth/session', { headers }),
    );
    expect(session.status).toBe(401);

    // Новый пароль работает, старый — нет.
    const oldLogin = await loginRoute(
      json({ username: 'hero@example.com', password: TEST_PASSWORD }),
    );
    expect(oldLogin.status).toBe(401);
    const newLogin = await loginRoute(
      json({ username: 'hero@example.com', password: 'new-password-123' }),
    );
    expect(newLogin.status).toBe(200);
  });

  it('токен одноразовый и истекает', async () => {
    const { uid } = await createVerifiedMailUser('hero@example.com', {
      totp: true,
    });
    const { token } = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
      ttlMs: -1000,
    });
    const expired = await confirmRoute(
      json({ token, newPassword: 'new-password-123' }),
    );
    expect(expired.status).toBe(400);
    expect((await expired.json()).reason).toBe('invalid_token');

    const valid = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
    });
    expect(
      (
        await confirmRoute(
          json({ token: valid.token, newPassword: 'new-password-123' }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await confirmRoute(
          json({ token: valid.token, newPassword: 'new-password-123' }),
        )
      ).status,
    ).toBe(400);
  });

  it('невалидный пароль — 400, токен не расходуется', async () => {
    const { uid } = await createVerifiedMailUser('hero@example.com', {
      totp: true,
    });
    const { token } = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
    });
    const res = await confirmRoute(json({ token, newPassword: 'short' }));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_input');
    expect(
      (await confirmRoute(json({ token, newPassword: 'new-password-123' })))
        .status,
    ).toBe(200);
  });

  it('при выключенной почте — 503', async () => {
    const { uid } = await createVerifiedMailUser('hero@example.com', {
      totp: true,
    });
    const { token } = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
    });
    writeMailConfig(mailApi.dataDir, false);
    const res = await confirmRoute(
      json({ token, newPassword: 'new-password-123' }),
    );
    expect(res.status).toBe(503);
    expect((await res.json()).reason).toBe('mail_disabled');
  });
});
