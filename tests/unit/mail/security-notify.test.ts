import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getMailOutboxDir } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import { notifySecurityEvent } from '@/lib/mail/security-notify';
import type { StoredUser } from '@/lib/user-schema';

import { readJson, removeDir, useTempDataDir } from '@tests/support';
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
  writeMailConfig(dataDir, true);
});

afterEach(() => {
  removeDir(dataDir);
  restoreMailEnv(savedEnv);
});

function user(overrides: Partial<StoredUser> = {}): StoredUser {
  const uid = newUid();
  return {
    schemaVersion: 7,
    uid,
    username: 'hero',
    displayName: 'Hero',
    passwordHash: 'x',
    ...overrides,
  };
}

describe('notifySecurityEvent', () => {
  it('ставит письмо только на подтверждённый адрес', async () => {
    const target = user({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
    });
    expect(
      await notifySecurityEvent({
        uid: target.uid,
        user: target,
        event: 'password_changed',
        locale: 'ru',
      }),
    ).toBe(true);
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(1);
  });

  it('не отправляет на неподтверждённый или bounced адрес', async () => {
    const unverified = user({ contactEmail: 'hero@example.com' });
    expect(
      await notifySecurityEvent({
        uid: unverified.uid,
        user: unverified,
        event: 'password_changed',
        locale: 'ru',
      }),
    ).toBe(false);

    const bounced = user({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
      contactEmailStatus: 'bounced',
    });
    expect(
      await notifySecurityEvent({
        uid: bounced.uid,
        user: bounced,
        event: 'password_changed',
        locale: 'ru',
      }),
    ).toBe(false);
    expect(
      fs.existsSync(getMailOutboxDir())
        ? fs.readdirSync(getMailOutboxDir()).length
        : 0,
    ).toBe(0);
  });

  it('явный former-получатель обходит проверку текущего контакта', async () => {
    const target = user({ contactEmail: 'new@example.com' });
    const queued = await notifySecurityEvent({
      uid: target.uid,
      user: target,
      event: 'email_changed',
      locale: 'ru',
      to: 'old@example.com',
      recipientKind: 'former',
    });
    expect(queued).toBe(true);
    const files = fs.readdirSync(getMailOutboxDir());
    const job = readJson<{ to: string; recipientKind: string }>(
      path.join(getMailOutboxDir(), files[0]),
    );
    expect(job).toMatchObject({
      to: 'old@example.com',
      recipientKind: 'former',
    });
  });

  it('при выключенной почте писем нет', async () => {
    writeMailConfig(dataDir, false);
    const target = user({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: '2026-11-01T10:00:00.000Z',
    });
    expect(
      await notifySecurityEvent({
        uid: target.uid,
        user: target,
        event: 'login_changed',
        locale: 'ru',
      }),
    ).toBe(false);
    expect(
      fs.existsSync(getMailOutboxDir())
        ? fs.readdirSync(getMailOutboxDir()).length
        : 0,
    ).toBe(0);
  });
});
