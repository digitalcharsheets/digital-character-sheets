import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getMailEventsFile,
  getMailFailedDir,
  getMailKeysDir,
  getMailOutboxDir,
  getMailPreviewDir,
  getMailSendingDir,
  getMailSentDir,
} from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import {
  claimNextMail,
  cleanupMailStorage,
  dropMail,
  enqueueMail,
  markFailed,
  markSent,
  recoverStaleSending,
  type EnqueueMailInput,
} from '@/lib/mail/outbox';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function input(overrides: Partial<EnqueueMailInput> = {}): EnqueueMailInput {
  return {
    uid: newUid(),
    to: 'hero@example.com',
    locale: 'ru',
    kind: 'verify',
    recipientKind: 'contact',
    tokenHash: 'a'.repeat(64),
    subject: 'Подтверждение адреса',
    text: 'Текст письма',
    html: '<p>Текст письма</p>',
    idempotencyKey: `verify:${crypto.randomUUID()}`,
    ...overrides,
  };
}

/*
  Очередь ставит `nextAttemptAt` из реальных часов, поэтому фиксированная дата
  в прошлом делала `claimNextMail` слепым: письмо ещё «не наступило». Время
  берём в момент вызова, а не на импорте: иначе письмо, поставленное позже,
  снова оказалось бы «в будущем».
*/
const clock = () => Date.now();

describe('mail outbox', () => {
  it('ставит письмо в очередь и не дублирует по idempotencyKey', async () => {
    const mail = input();
    const first = await enqueueMail(mail);
    expect(first.queued).toBe(true);
    const second = await enqueueMail(mail);
    expect(second).toEqual({ queued: false, reason: 'duplicate' });
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(1);
    expect(fs.readdirSync(getMailKeysDir())).toHaveLength(1);
  });

  it('claim переносит в sending, markSent хранит только метаданные', async () => {
    const mail = input();
    const queued = await enqueueMail(mail);
    if (!queued.queued) throw new Error('not queued');

    const job = await claimNextMail(clock());
    expect(job?.id).toBe(queued.id);
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(0);
    expect(fs.readdirSync(getMailSendingDir())).toHaveLength(1);

    await markSent(job!, 'fake:1', clock());
    expect(fs.readdirSync(getMailSendingDir())).toHaveLength(0);

    const month = new Date(clock()).toISOString().slice(0, 7);
    const sentFile = path.join(getMailSentDir(), month, `${queued.id}.json`);
    expect(fs.existsSync(sentFile)).toBe(true);
    const sent = readJson(sentFile);
    expect(sent).toMatchObject({
      id: queued.id,
      uid: mail.uid,
      kind: 'verify',
      status: 'sent',
      messageId: 'fake:1',
    });
    expect(sent).not.toHaveProperty('to');
    expect(sent).not.toHaveProperty('text');
    expect(sent).not.toHaveProperty('tokenHash');

    const events = fs
      .readFileSync(getMailEventsFile(), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(events.map((event) => event.status)).toEqual(['queued', 'sent']);
    expect(events[1]).not.toHaveProperty('to');
  });

  it('мягкая ошибка уходит в backoff, пятая — в failed', async () => {
    const mail = input();
    const queued = await enqueueMail(mail);
    if (!queued.queued) throw new Error('not queued');
    let now = clock();

    const job = await claimNextMail(now);
    const first = await markFailed(job!, new Error('450 try later'), {
      nowMs: now,
    });
    expect(first).toMatchObject({ retry: true, attempts: 1 });
    expect(Date.parse(first.nextAttemptAt!)).toBe(now + 60_000);

    expect(await claimNextMail(now + 30_000)).toBeNull();
    now = Date.parse(first.nextAttemptAt!);

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      const retried = await claimNextMail(now);
      expect(retried).not.toBeNull();
      const result = await markFailed(retried!, new Error('450 try later'), {
        nowMs: now,
      });
      if (attempt < 5) {
        expect(result.retry).toBe(true);
        now = Date.parse(result.nextAttemptAt!);
      } else {
        expect(result).toMatchObject({ retry: false, attempts: 5 });
      }
    }

    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(0);
    expect(fs.readdirSync(getMailFailedDir())).toHaveLength(1);
  });

  it('жёсткий bounce сразу попадает в failed', async () => {
    const queued = await enqueueMail(input());
    if (!queued.queued) throw new Error('not queued');
    const job = await claimNextMail(clock());
    const result = await markFailed(job!, new Error('550 no such user'), {
      hardBounce: true,
      nowMs: clock(),
    });
    expect(result).toMatchObject({ retry: false, attempts: 1 });

    const failed = readJson(path.join(getMailFailedDir(), `${queued.id}.json`));
    expect(failed).toMatchObject({ hardBounce: true, attempts: 1 });
  });

  it('dropMail снимает письмо без отправки', async () => {
    const queued = await enqueueMail(input());
    if (!queued.queued) throw new Error('not queued');
    const job = await claimNextMail(clock());
    await dropMail(job!, 'contact_email_changed', clock());

    expect(fs.readdirSync(getMailSendingDir())).toHaveLength(0);
    const failed = readJson(path.join(getMailFailedDir(), `${queued.id}.json`));
    expect(failed).toMatchObject({
      dropped: true,
      error: 'contact_email_changed',
    });
  });

  it('возвращает зависшие sending старше 15 минут', async () => {
    const queued = await enqueueMail(input());
    if (!queued.queued) throw new Error('not queued');
    await claimNextMail(clock());

    const sendingFile = path.join(getMailSendingDir(), `${queued.id}.json`);
    const old = new Date(clock() - 20 * 60 * 1000);
    fs.utimesSync(sendingFile, old, old);

    expect(await recoverStaleSending(clock())).toBe(1);
    expect(fs.readdirSync(getMailOutboxDir())).toHaveLength(1);
    expect(fs.readdirSync(getMailSendingDir())).toHaveLength(0);
  });

  it('cleanup соблюдает retention sent/failed/keys/preview и events', async () => {
    const now = clock();
    const old = new Date(now - 40 * 24 * 60 * 60 * 1000);

    const monthDir = path.join(getMailSentDir(), '2026-01');
    fs.mkdirSync(monthDir, { recursive: true });
    const sentOld = path.join(monthDir, `${crypto.randomUUID()}.json`);
    fs.writeFileSync(sentOld, '{}');
    fs.utimesSync(sentOld, old, old);

    fs.mkdirSync(getMailFailedDir(), { recursive: true });
    const failedOld = path.join(
      getMailFailedDir(),
      `${crypto.randomUUID()}.json`,
    );
    fs.writeFileSync(failedOld, '{}');
    fs.utimesSync(failedOld, old, old);

    fs.mkdirSync(getMailKeysDir(), { recursive: true });
    const keyOld = path.join(getMailKeysDir(), 'a'.repeat(64));
    fs.writeFileSync(keyOld, '{}');
    fs.utimesSync(keyOld, old, old);

    fs.mkdirSync(getMailPreviewDir(), { recursive: true });
    const previewOld = path.join(getMailPreviewDir(), 'old.eml');
    fs.writeFileSync(previewOld, 'raw');
    fs.utimesSync(previewOld, old, old);

    fs.mkdirSync(path.dirname(getMailEventsFile()), { recursive: true });
    fs.writeFileSync(
      getMailEventsFile(),
      `${JSON.stringify({ at: old.toISOString(), uid: newUid(), kind: 'verify', status: 'sent' })}\n` +
        `${JSON.stringify({ at: new Date(now).toISOString(), uid: newUid(), kind: 'verify', status: 'sent' })}\n`,
    );

    const result = await cleanupMailStorage(now);
    expect(result.removed).toBe(4);
    expect(result.events).toBe(1);
    expect(fs.existsSync(sentOld)).toBe(false);
    expect(fs.existsSync(failedOld)).toBe(false);
    expect(fs.existsSync(keyOld)).toBe(false);
    expect(fs.existsSync(previewOld)).toBe(false);
    expect(
      fs.readFileSync(getMailEventsFile(), 'utf8').trim().split('\n'),
    ).toHaveLength(1);
  });

  it('отклоняет невалидные входные данные', async () => {
    expect(await enqueueMail(input({ to: 'broken' }))).toEqual({
      queued: false,
      reason: 'invalid',
    });
    expect(await enqueueMail(input({ subject: 'a\nb' }))).toEqual({
      queued: false,
      reason: 'invalid',
    });
    expect(await enqueueMail(input({ uid: 'not-a-uid' }))).toEqual({
      queued: false,
      reason: 'invalid',
    });
    expect(await enqueueMail(input({ text: 'x'.repeat(200_001) }))).toEqual({
      queued: false,
      reason: 'invalid',
    });
  });
});
