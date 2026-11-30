import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';
import { getMailOutboxDir, getMailSendingDir } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { enqueueMail, type EnqueueMailInput } from '@/lib/mail/outbox';
import { processMailQueue } from '@/lib/mail/worker';
import { getStoredUser } from '@/lib/server-auth';
import { resetSiteSettingsCache } from '@/lib/site-settings';
import { writeStoredUser, type StoredUser } from '@/lib/user-schema';

import { removeDir, useTempDataDir } from '@tests/support';
import { createFakeMailTransport } from '@tests/support/mail';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const VERIFIED_AT = '2026-11-01T10:00:00.000Z';

function mailConfig() {
  return getMailRuntimeConfig({
    config: instanceConfigSchema.parse({
      instance: { publicUrl: 'https://dcs.example.org' },
      mail: {
        enabled: true,
        from: 'Digital Character Sheets <no-reply@example.org>',
        smtp: {
          host: 'mail.example.org',
          port: 587,
          user: 'dcs@example.org',
          password: 'test-password',
        },
      },
    }),
    env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
    log: false,
  });
}

async function createUser(
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const uid = newUid();
  await writeStoredUser(uid, {
    schemaVersion: 7,
    uid,
    username: 'hero',
    displayName: 'Hero',
    passwordHash: 'x',
    role: 'user',
    isBlocked: false,
    createdAt: VERIFIED_AT,
    updatedAt: VERIFIED_AT,
    ...overrides,
  } as StoredUser);
  return uid;
}

function jobInput(
  uid: string,
  overrides: Partial<EnqueueMailInput> = {},
): EnqueueMailInput {
  return {
    uid,
    to: 'hero@example.com',
    locale: 'ru',
    kind: 'verify',
    recipientKind: 'contact',
    subject: 'Письмо',
    text: 'Текст',
    html: '<p>Текст</p>',
    idempotencyKey: `mail:${newUid()}`,
    ...overrides,
  };
}

// Заведомо будущее время: файл может выполняться дольше секунды после
// импорта, и «сейчас + 1 с» оказалось бы в прошлом относительно enqueue.
const NOW = Date.now() + 60_000;

describe('mail worker', () => {
  it('отправляет verify на неподтверждённый contactEmail', async () => {
    const uid = await createUser({ contactEmail: 'hero@example.com' });
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(uid));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 1, failed: 0, skipped: 0 });
    expect(transport.sent[0].to).toBe('hero@example.com');
    expect(fsCount(getMailOutboxDir())).toBe(0);
    expect(fsCount(getMailSendingDir())).toBe(0);
  });

  it('не отправляет reset на неподтверждённый адрес', async () => {
    const uid = await createUser({ contactEmail: 'hero@example.com' });
    const transport = createFakeMailTransport();
    await enqueueMail(
      jobInput(uid, { kind: 'reset', idempotencyKey: `reset:${uid}` }),
    );

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, skipped: 1 });
    expect(transport.sent).toHaveLength(0);
  });

  it('выбрасывает письмо, если адрес контакта сменился', async () => {
    const uid = await createUser({ contactEmail: 'new@example.com' });
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(uid, { to: 'old@example.com' }));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('отправляет подтверждение на pendingContactEmail', async () => {
    const uid = await createUser({
      contactEmail: 'old@example.com',
      contactEmailVerifiedAt: VERIFIED_AT,
      pendingContactEmail: 'new@example.com',
      pendingContactEmailRequestedAt: VERIFIED_AT,
    });
    const transport = createFakeMailTransport();
    await enqueueMail(
      jobInput(uid, {
        to: 'new@example.com',
        recipientKind: 'pending',
      }),
    );

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result.sent).toBe(1);
    expect(transport.sent[0].to).toBe('new@example.com');
  });

  it('не отправляет на bounced-адрес', async () => {
    const uid = await createUser({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: VERIFIED_AT,
      contactEmailStatus: 'bounced',
    });
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(uid));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('блокировка не мешает уведомлению account_blocked, но мешает обычному', async () => {
    const uid = await createUser({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: VERIFIED_AT,
      isBlocked: true,
    });
    const transport = createFakeMailTransport();
    await enqueueMail(
      jobInput(uid, {
        kind: 'security',
        event: 'account_blocked',
        idempotencyKey: `blocked:${uid}`,
      }),
    );
    await enqueueMail(jobInput(uid, { idempotencyKey: `ordinary:${uid}` }));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
      max: 2,
    });

    expect(result).toMatchObject({ sent: 1, skipped: 1 });
    expect(transport.sent[0].subject).toBe('Письмо');
  });

  it('5xx помечает contactEmail как bounced и не повторяет', async () => {
    const uid = await createUser({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: VERIFIED_AT,
    });
    const transport = createFakeMailTransport();
    transport.nextError = Object.assign(new Error('550 no such user'), {
      responseCode: 550,
    });
    await enqueueMail(
      jobInput(uid, { kind: 'reset', idempotencyKey: `reset:${uid}` }),
    );

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, failed: 1 });
    expect((await getStoredUser(uid))?.contactEmailStatus).toBe('bounced');
    expect(fsCount(getMailOutboxDir())).toBe(0);
  });

  it('4xx оставляет письмо в очереди для повтора', async () => {
    const uid = await createUser({
      contactEmail: 'hero@example.com',
      contactEmailVerifiedAt: VERIFIED_AT,
    });
    const transport = createFakeMailTransport();
    transport.nextError = Object.assign(new Error('450 try later'), {
      responseCode: 450,
    });
    await enqueueMail(
      jobInput(uid, { kind: 'reset', idempotencyKey: `reset:${uid}` }),
    );

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, failed: 1 });
    expect(fsCount(getMailSendingDir())).toBe(0);
    const queued = fsCount(getMailOutboxDir());
    expect(queued).toBe(1);
    expect((await getStoredUser(uid))?.contactEmailStatus).toBeUndefined();
  });

  it('выбрасывает письмо с погашенным токеном', async () => {
    const uid = await createUser({ contactEmail: 'hero@example.com' });
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(uid, { tokenHash: 'b'.repeat(64) }));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, skipped: 1 });
  });

  it('пауза останавливает выдачу новых писем', async () => {
    const uid = await createUser({ contactEmail: 'hero@example.com' });
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(uid));

    const settingsFile = path.join(dataDir, 'site-settings.json');
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({
        registration: { open: true },
        access: { loginRestrictedToStaff: false, maintenance: false },
        mail: { paused: true },
      }),
    );
    resetSiteSettingsCache();

    const paused = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });
    expect(paused.processed).toBe(0);
    expect(transport.sent).toHaveLength(0);
    expect(fsCount(getMailOutboxDir())).toBe(1);

    fs.writeFileSync(
      settingsFile,
      JSON.stringify({
        registration: { open: true },
        access: { loginRestrictedToStaff: false, maintenance: false },
        mail: { paused: false },
      }),
    );
    resetSiteSettingsCache();
    const resumed = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });
    expect(resumed.sent).toBe(1);
  });

  it('выбрасывает письмо удалённого аккаунта', async () => {
    const transport = createFakeMailTransport();
    await enqueueMail(jobInput(newUid()));

    const result = await processMailQueue({
      config: mailConfig(),
      transport,
      nowMs: NOW,
    });

    expect(result).toMatchObject({ sent: 0, skipped: 1 });
  });
});

function fsCount(dir: string): number {
  try {
    return fs.readdirSync(dir).length;
  } catch {
    return 0;
  }
}
