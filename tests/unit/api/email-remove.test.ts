import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as removeRoute } from '@/app/api/auth/email/remove/route';
import { getEmailIndexFile, getMailOutboxDir } from '@/lib/data-dir';
import { enqueueMail } from '@/lib/mail/outbox';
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
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  restoreMailEnv,
  saveMailEnv,
  writeMailConfig,
  type SavedMailEnv,
} from '@tests/support/mail-config';

let dataDir: string;
let savedEnv: SavedMailEnv;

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

async function preparedUser() {
  const { uid } = await loginAs('hero@example.com');
  const user = await getStoredUser(uid);
  const now = new Date().toISOString();
  await writeStoredUser(uid, {
    ...user!,
    contactEmailVerifiedAt: now,
    contactEmailStatus: 'ok',
    pendingContactEmail: 'new@example.com',
    pendingContactEmailRequestedAt: now,
  });
  fs.mkdirSync(path.dirname(getEmailIndexFile()), { recursive: true });
  fs.writeFileSync(
    getEmailIndexFile(),
    JSON.stringify({
      version: 1,
      emails: { 'hero@example.com': uid },
    }),
  );
  await enqueueMail({
    uid,
    to: 'hero@example.com',
    locale: 'ru',
    kind: 'verify',
    recipientKind: 'contact',
    subject: 'queued',
    text: 'queued',
    html: '<p>queued</p>',
    idempotencyKey: `queued:${uid}`,
  });
  return { uid, user: user! };
}

describe('POST /api/auth/email/remove', () => {
  it('без сессии — 401', async () => {
    const res = await removeRoute(json({ currentPassword: TEST_PASSWORD }));
    expect(res.status).toBe(401);
  });

  it('неверный пароль — 403, данные на месте', async () => {
    const { uid } = await preparedUser();
    const res = await removeRoute(
      json({ currentPassword: 'wrong-password' }, await sessionHeaders(uid)),
    );
    expect(res.status).toBe(403);
    expect((await getStoredUser(uid))?.contactEmail).toBe('hero@example.com');
  });

  it('удаляет контакт, pending, индекс, очередь и уведомляет former', async () => {
    const { uid } = await preparedUser();
    const res = await removeRoute(
      json({ currentPassword: TEST_PASSWORD }, await sessionHeaders(uid)),
    );
    expect(res.status).toBe(200);

    const user = await getStoredUser(uid);
    expect(user?.contactEmail).toBeUndefined();
    expect(user?.contactEmailVerifiedAt).toBeUndefined();
    expect(user?.contactEmailStatus).toBeUndefined();
    expect(user?.pendingContactEmail).toBeUndefined();
    expect(readJson(getEmailIndexFile()).emails).toEqual({});

    const files = fs.readdirSync(getMailOutboxDir());
    expect(files).toHaveLength(1);
    const job = readJson<{ kind: string; event: string; to: string }>(
      path.join(getMailOutboxDir(), files[0]),
    );
    expect(job).toMatchObject({
      kind: 'security',
      event: 'email_removed',
      to: 'hero@example.com',
    });
  });

  it('работает при выключенной почте и не шлёт уведомление', async () => {
    const { uid } = await preparedUser();
    writeMailConfig(process.env.DCS_DATA_DIR ?? '', false);
    const res = await removeRoute(
      json({ currentPassword: TEST_PASSWORD }, await sessionHeaders(uid)),
    );
    expect(res.status).toBe(200);
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(0);
    expect(readJson(getEmailIndexFile()).emails).toEqual({});
  });
});
