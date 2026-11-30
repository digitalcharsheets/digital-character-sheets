import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as confirmRoute } from '@/app/api/auth/email/verify/confirm/route';
import { POST as requestRoute } from '@/app/api/auth/email/verify/request/route';
import { getEmailIndexFile, getMailOutboxDir } from '@/lib/data-dir';
import { issueEmailToken } from '@/lib/mail/tokens';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { getStoredUser } from '@/lib/server-auth';
import { resetWriteSeqGuard } from '@/lib/server-storage';
import { writeStoredUser } from '@/lib/user-schema';

import {
  readJson,
  removeDir,
  sessionHeaders,
  useTempDataDir,
} from '@tests/support';
import { loginAs } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  restoreMailEnv,
  saveMailEnv,
  writeMailConfig,
  type SavedMailEnv,
} from '@tests/support/mail-config';

let dataDir: string;
let savedEnv: SavedMailEnv;

function tokenFromQueue(): string {
  const files = fs.readdirSync(getMailOutboxDir());
  expect(files).toHaveLength(1);
  const job = readJson<{ text: string }>(
    path.join(getMailOutboxDir(), files[0]),
  );
  const match = /[#?&]token=([A-Za-z0-9_-]+)/.exec(job.text);
  expect(match).not.toBeNull();
  return match![1];
}

beforeEach(() => {
  dataDir = useTempDataDir();
  savedEnv = saveMailEnv();
  resetAuthRateLimits();
  resetWriteSeqGuard();
  writeMailConfig(dataDir, true);
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
  restoreMailEnv(savedEnv);
});

describe('POST /api/auth/email/verify/request', () => {
  it('без сессии — 401', async () => {
    const res = await requestRoute(json({}));
    expect(res.status).toBe(401);
  });

  it('при выключенной почте — 503 mail_disabled', async () => {
    const { uid } = await loginAs('hero@example.com');
    writeMailConfig(dataDir, false);
    const res = await requestRoute(json({}, await sessionHeaders(uid)));
    expect(res.status).toBe(503);
    expect((await res.json()).reason).toBe('mail_disabled');
  });

  it('без адреса — 400 no_email', async () => {
    const { uid } = await loginAs('plain-login');
    const res = await requestRoute(json({}, await sessionHeaders(uid)));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('no_email');
  });

  it('ставит письмо в очередь и ограничивает повтор', async () => {
    const { uid } = await loginAs('hero@example.com');
    const headers = await sessionHeaders(uid);

    const first = await requestRoute(json({}, headers));
    expect(first.status).toBe(200);
    const body = await first.json();
    expect(body.success).toBe(true);
    expect(typeof body.expiresAt).toBe('string');
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(1);

    const second = await requestRoute(json({}, headers));
    expect(second.status).toBe(429);
    expect(second.headers.get('Retry-After')).toBeTruthy();
  });

  it('регистрация с email-логином создаёт контакт без подтверждения', async () => {
    const { uid } = await loginAs('Hero@Example.com');
    const user = await getStoredUser(uid);
    expect(user?.username).toBe('hero@example.com');
    expect(user?.contactEmail).toBe('hero@example.com');
    expect(user?.contactEmailSource).toBe('login-registration');
    expect(user?.contactEmailVerifiedAt).toBeUndefined();
  });
});

describe('POST /api/auth/email/verify/confirm', () => {
  it('подтверждает адрес, обновляет индекс и гасит токен', async () => {
    const { uid } = await loginAs('hero@example.com');
    const headers = await sessionHeaders(uid);
    expect((await requestRoute(json({}, headers))).status).toBe(200);
    const token = tokenFromQueue();

    const res = await confirmRoute(json({ token }));
    expect(res.status).toBe(200);
    expect((await res.json()).contactEmail).toBe('hero@example.com');

    const user = await getStoredUser(uid);
    expect(user?.contactEmailVerifiedAt).toBeTruthy();
    expect(user?.contactEmailStatus).toBe('ok');
    expect(readJson(getEmailIndexFile()).emails['hero@example.com']).toBe(uid);

    const repeat = await confirmRoute(json({ token }));
    expect(repeat.status).toBe(400);
    expect((await repeat.json()).reason).toBe('invalid_token');
  });

  it('истёкший токен — 400 token_expired', async () => {
    const { uid } = await loginAs('hero@example.com');
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      ttlMs: -1000,
    });
    const res = await confirmRoute(json({ token }));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('token_expired');
  });

  it('адрес изменился после отправки — email_changed', async () => {
    const { uid } = await loginAs('hero@example.com');
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
    });
    const user = await getStoredUser(uid);
    await writeStoredUser(uid, {
      ...user!,
      contactEmail: 'new@example.com',
    });

    const res = await confirmRoute(json({ token }));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('email_changed');
  });

  it('занятый подтверждённый адрес — 409 email_unavailable', async () => {
    const first = await loginAs('hero@example.com');
    const firstUser = await getStoredUser(first.uid);
    const now = new Date().toISOString();
    await writeStoredUser(first.uid, {
      ...firstUser!,
      contactEmailVerifiedAt: now,
      contactEmailStatus: 'ok',
    });
    // Индекс строим вручную: подтверждение первого аккаунта прошло мимо API.
    const second = await loginAs('other-login');
    const secondUser = await getStoredUser(second.uid);
    await writeStoredUser(second.uid, {
      ...secondUser!,
      contactEmail: 'hero@example.com',
    });
    const { token } = await issueEmailToken({
      uid: second.uid,
      kind: 'verify',
      email: 'hero@example.com',
    });

    fs.mkdirSync(path.dirname(getEmailIndexFile()), { recursive: true });
    fs.writeFileSync(
      getEmailIndexFile(),
      JSON.stringify({
        version: 1,
        emails: { 'hero@example.com': first.uid },
      }),
    );

    const res = await confirmRoute(json({ token }));
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('email_unavailable');
  });

  it('невалидный токен — 400', async () => {
    const res = await confirmRoute(json({ token: 'nonsense' }));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_token');
  });

  it('без токена — 400', async () => {
    const res = await confirmRoute(json({}));
    expect(res.status).toBe(400);
  });

  it('не создаёт сессию', async () => {
    const { uid } = await loginAs('hero@example.com');
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
    });
    const res = await confirmRoute(json({ token }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
