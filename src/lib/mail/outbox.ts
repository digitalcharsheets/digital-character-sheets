import crypto from 'node:crypto';
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  getMailEventsFile,
  getMailFailedDir,
  getMailKeysDir,
  getMailOutboxDir,
  getMailPreviewDir,
  getMailSendingDir,
  getMailSentDir,
  getMailStateFile,
} from '../data-dir';
import { writeJsonAtomic } from '../fs-atomic';
import { isUid } from '../ids';
import { normalizeEmail } from './address';

/**
 * ─── LANDMARK: MAIL OUTBOX ──────────────────────────────────────────────────
 * Файловая очередь at-least-once. Постановка — атомарная запись
 * `mail/outbox/<id>.json`; worker забирает письмо `rename`-ом в
 * `mail/sending/`, поэтому два тика не отправят одно и то же.
 *
 * Гарантии:
 *   • идемпотентность постановки — `mail/keys/<sha256(kind:uid:event)>`;
 *   • успех — только метаданные в `mail/sent/YYYY-MM/`, тело и адрес удаляются;
 *   • ошибка — backoff 1 мин / 5 мин / 30 мин / 2 ч / 6 ч, после пяти попыток
 *     `mail/failed` (TTL 7 дней);
 *   • зависшие `sending` старше 15 минут возвращаются в очередь;
 *   • очередь ограничена 5000 файлов: verify/reset/security проходят всегда,
 *     service — нет;
 *   • `events.jsonl` хранит uid, kind, status — без адреса и тела.
 */

export type MailKind =
  | 'verify'
  | 'reset'
  | 'security'
  | 'service'
  | 'test'
  /** Код второй ступени входа: письмо на каждый запрос, до 10 минут жизни. */
  | 'email_otp';
export type MailRecipientKind = 'contact' | 'pending' | 'former';

export interface MailJob {
  version: 1;
  id: string;
  uid: string;
  to: string;
  locale: 'ru' | 'en';
  kind: MailKind;
  /** Конкретное security-событие (password_changed, ...), если есть. */
  event?: string;
  recipientKind: MailRecipientKind;
  /** Для verify/reset: SHA-256 токена, чтобы не отправлять погашенный. */
  tokenHash?: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  nextAttemptAt: string;
  campaignId?: string;
}

export type EnqueueMailInput = Omit<
  MailJob,
  'version' | 'id' | 'createdAt' | 'attempts' | 'nextAttemptAt'
>;

export type EnqueueMailResult =
  | { queued: true; id: string }
  | { queued: false; reason: 'duplicate' | 'queue_full' | 'invalid' };

export const MAIL_QUEUE_LIMIT = 5000;
export const MAIL_MAX_ATTEMPTS = 5;
export const MAIL_SENDING_STALE_MS = 15 * 60 * 1000;
export const MAIL_BACKOFF_MS = [
  60 * 1000,
  5 * 60 * 1000,
  30 * 60 * 1000,
  2 * 60 * 60 * 1000,
  6 * 60 * 60 * 1000,
] as const;

const URGENT_KINDS: ReadonlySet<MailKind> = new Set([
  'verify',
  'reset',
  'security',
  // Без этого письма вход не завершить, поэтому переполнение очереди его не
  // отбрасывает: иначе пользователь с одним email-OTP остался бы без входа.
  'email_otp',
]);

const MAIL_KINDS: ReadonlySet<MailKind> = new Set([
  'verify',
  'reset',
  'security',
  'service',
  'test',
  'email_otp',
]);

const RECIPIENT_KINDS: ReadonlySet<MailRecipientKind> = new Set([
  'contact',
  'pending',
  'former',
]);

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isMailJob(value: unknown): value is MailJob {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const job = value as Record<string, unknown>;
  return (
    job.version === 1 &&
    typeof job.id === 'string' &&
    ID_RE.test(job.id) &&
    typeof job.uid === 'string' &&
    isUid(job.uid) &&
    typeof job.to === 'string' &&
    typeof job.locale === 'string' &&
    typeof job.kind === 'string' &&
    MAIL_KINDS.has(job.kind as MailKind) &&
    typeof job.recipientKind === 'string' &&
    RECIPIENT_KINDS.has(job.recipientKind as MailRecipientKind) &&
    typeof job.subject === 'string' &&
    typeof job.html === 'string' &&
    typeof job.text === 'string' &&
    typeof job.idempotencyKey === 'string' &&
    typeof job.createdAt === 'string' &&
    typeof job.attempts === 'number' &&
    typeof job.nextAttemptAt === 'string'
  );
}

async function readJobFile(file: string): Promise<MailJob | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
    return isMailJob(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Перенос файла с запасным путём для ФС без rename между каталогами (EXDEV на
 * overlay/9p): копия + удаление. Claim остаётся однопроцессным, поэтому этого
 * достаточно; в production data-dir обычно ext4.
 */
async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    await fs.copyFile(from, to);
    await fs.unlink(from);
  }
}

async function listJobFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir);
    return entries
      .filter((name) => name.endsWith('.json'))
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

async function countFiles(dir: string): Promise<number> {
  try {
    return (await fs.readdir(dir)).length;
  } catch {
    return 0;
  }
}

/** Добавить строку аудита; адрес и тело сюда не попадают. */
async function appendEvent(entry: {
  uid: string;
  kind: MailKind;
  event?: string;
  status: 'queued' | 'sent' | 'retry' | 'failed' | 'skipped';
  attempts?: number;
  at?: string;
}): Promise<void> {
  const line = JSON.stringify({
    at: entry.at ?? new Date().toISOString(),
    uid: entry.uid,
    kind: entry.kind,
    ...(entry.event ? { event: entry.event } : {}),
    status: entry.status,
    ...(entry.attempts !== undefined ? { attempts: entry.attempts } : {}),
  });
  const file = getMailEventsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${line}\n`, 'utf8');
}

export interface MailState {
  version: 1;
  lastTick: string | null;
  counters: { sent: number; failed: number };
  lastError: string | null;
}

function emptyState(): MailState {
  return {
    version: 1,
    lastTick: null,
    counters: { sent: 0, failed: 0 },
    lastError: null,
  };
}

export async function readMailState(): Promise<MailState> {
  try {
    const parsed = JSON.parse(
      await fs.readFile(getMailStateFile(), 'utf8'),
    ) as Partial<MailState>;
    return {
      version: 1,
      lastTick: typeof parsed.lastTick === 'string' ? parsed.lastTick : null,
      counters: {
        sent: Math.max(0, Number(parsed.counters?.sent) || 0),
        failed: Math.max(0, Number(parsed.counters?.failed) || 0),
      },
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return emptyState();
  }
}

async function writeMailState(state: MailState): Promise<void> {
  const file = getMailStateFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, state);
}

async function bumpState(
  patch: Partial<MailState['counters']> & { lastError?: string | null },
): Promise<void> {
  const state = await readMailState();
  await writeMailState({
    ...state,
    lastTick: new Date().toISOString(),
    counters: {
      sent: state.counters.sent + (patch.sent ?? 0),
      failed: state.counters.failed + (patch.failed ?? 0),
    },
    ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
  });
}

/**
 * Поставить письмо в очередь. Повтор с тем же `idempotencyKey` не создаёт
 * дубль; переполнение очереди не блокирует verify/reset/security.
 */
export async function enqueueMail(
  input: EnqueueMailInput,
): Promise<EnqueueMailResult> {
  if (!isUid(input.uid)) return { queued: false, reason: 'invalid' };
  const to = normalizeEmail(input.to);
  if (!to) return { queued: false, reason: 'invalid' };
  if (!MAIL_KINDS.has(input.kind)) return { queued: false, reason: 'invalid' };
  if (!RECIPIENT_KINDS.has(input.recipientKind)) {
    return { queued: false, reason: 'invalid' };
  }
  if (input.locale !== 'ru' && input.locale !== 'en') {
    return { queued: false, reason: 'invalid' };
  }
  if (!input.idempotencyKey || /[\r\n]/.test(input.idempotencyKey)) {
    return { queued: false, reason: 'invalid' };
  }
  if (
    !input.subject ||
    /[\r\n]/.test(input.subject) ||
    input.subject.length > 200
  ) {
    return { queued: false, reason: 'invalid' };
  }
  if (input.text.length > 200_000 || input.html.length > 200_000) {
    return { queued: false, reason: 'invalid' };
  }

  const keyHash = crypto
    .createHash('sha256')
    .update(input.idempotencyKey, 'utf8')
    .digest('hex');
  const keyFile = path.join(getMailKeysDir(), keyHash);
  try {
    await fs.stat(keyFile);
    return { queued: false, reason: 'duplicate' };
  } catch {
    // ключа нет — продолжаем
  }

  if ((await countFiles(getMailOutboxDir())) >= MAIL_QUEUE_LIMIT) {
    if (!URGENT_KINDS.has(input.kind)) {
      return { queued: false, reason: 'queue_full' };
    }
  }

  const nowMs = Date.now();
  const job: MailJob = {
    ...input,
    version: 1,
    id: crypto.randomUUID(),
    to,
    createdAt: new Date(nowMs).toISOString(),
    attempts: 0,
    nextAttemptAt: new Date(nowMs).toISOString(),
  };

  const outbox = getMailOutboxDir();
  await fs.mkdir(outbox, { recursive: true });
  await writeJsonAtomic(path.join(outbox, `${job.id}.json`), job);

  await fs.mkdir(getMailKeysDir(), { recursive: true });
  await writeJsonAtomic(keyFile, { createdAt: job.createdAt });

  await appendEvent({ uid: job.uid, kind: job.kind, status: 'queued' });
  return { queued: true, id: job.id };
}

/** Вернуть в очередь письма, зависшие в `sending` дольше 15 минут. */
export async function recoverStaleSending(nowMs = Date.now()): Promise<number> {
  const sending = getMailSendingDir();
  let files: string[];
  try {
    files = await fs.readdir(sending);
  } catch {
    return 0;
  }

  let recovered = 0;
  for (const name of files) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(sending, name);
    try {
      const stat = await fs.stat(file);
      if (nowMs - stat.mtimeMs < MAIL_SENDING_STALE_MS) continue;
      const job = await readJobFile(file);
      if (!job) {
        await fs.unlink(file);
        continue;
      }
      await fs.mkdir(getMailOutboxDir(), { recursive: true });
      await moveFile(file, path.join(getMailOutboxDir(), name));
      recovered += 1;
    } catch {
      // Файл исчез или переименование проиграло гонку — не критично.
    }
  }
  return recovered;
}

/**
 * Взять следующее готовое письмо: rename в `sending` — атомарный claim.
 * `null` — очередь пуста или всё ждёт backoff.
 */
export async function claimNextMail(
  nowMs = Date.now(),
): Promise<MailJob | null> {
  const outbox = getMailOutboxDir();
  const files = await listJobFiles(outbox);
  const ready: MailJob[] = [];
  for (const file of files) {
    const job = await readJobFile(file);
    if (!job) continue;
    if (Date.parse(job.nextAttemptAt) > nowMs) continue;
    ready.push(job);
  }
  ready.sort((a, b) => {
    const byNext = Date.parse(a.nextAttemptAt) - Date.parse(b.nextAttemptAt);
    return byNext !== 0
      ? byNext
      : Date.parse(a.createdAt) - Date.parse(b.createdAt);
  });

  for (const job of ready) {
    const from = path.join(outbox, `${job.id}.json`);
    const to = path.join(getMailSendingDir(), `${job.id}.json`);
    try {
      await fs.mkdir(getMailSendingDir(), { recursive: true });
      await moveFile(from, to);
      return job;
    } catch {
      // Кто-то забрал это письмо раньше — пробуем следующее.
    }
  }
  return null;
}

/** Успех: только метаданные, без адреса, тела и токена. */
export async function markSent(
  job: MailJob,
  messageId: string,
  nowMs = Date.now(),
): Promise<void> {
  const sentAt = new Date(nowMs).toISOString();
  const month = sentAt.slice(0, 7);
  const dir = path.join(getMailSentDir(), month);
  await fs.mkdir(dir, { recursive: true });
  await writeJsonAtomic(path.join(dir, `${job.id}.json`), {
    version: 1,
    id: job.id,
    uid: job.uid,
    kind: job.kind,
    ...(job.event ? { event: job.event } : {}),
    recipientKind: job.recipientKind,
    status: 'sent',
    attempts: job.attempts + 1,
    messageId,
    sentAt,
  });
  await fs.unlink(path.join(getMailSendingDir(), `${job.id}.json`));
  await appendEvent({
    uid: job.uid,
    kind: job.kind,
    event: job.event,
    status: 'sent',
    attempts: job.attempts + 1,
    at: sentAt,
  });
  await bumpState({ sent: 1 });
}

export type FailMailResult = {
  retry: boolean;
  attempts: number;
  nextAttemptAt?: string;
};

/**
 * Ошибка отправки. Жёсткий bounce (5xx на RCPT) — сразу `failed`;
 * остальное повторяется по backoff, после пяти попыток — `failed`.
 */
export async function markFailed(
  job: MailJob,
  error: unknown,
  options: { hardBounce?: boolean; nowMs?: number } = {},
): Promise<FailMailResult> {
  const nowMs = options.nowMs ?? Date.now();
  const attempts = job.attempts + 1;
  const message = error instanceof Error ? error.message : String(error);
  const sendingFile = path.join(getMailSendingDir(), `${job.id}.json`);

  if (options.hardBounce || attempts >= MAIL_MAX_ATTEMPTS) {
    const failedDir = getMailFailedDir();
    await fs.mkdir(failedDir, { recursive: true });
    await writeJsonAtomic(path.join(failedDir, `${job.id}.json`), {
      ...job,
      attempts,
      failedAt: new Date(nowMs).toISOString(),
      error: message.slice(0, 500),
      hardBounce: !!options.hardBounce,
    });
    await fs.unlink(sendingFile);
    await appendEvent({
      uid: job.uid,
      kind: job.kind,
      event: job.event,
      status: 'failed',
      attempts,
    });
    await bumpState({ failed: 1, lastError: message.slice(0, 200) });
    return { retry: false, attempts };
  }

  const backoff =
    MAIL_BACKOFF_MS[Math.min(attempts - 1, MAIL_BACKOFF_MS.length - 1)];
  const nextAttemptAt = new Date(nowMs + backoff).toISOString();
  const retried: MailJob = { ...job, attempts, nextAttemptAt };
  const outbox = getMailOutboxDir();
  await fs.mkdir(outbox, { recursive: true });
  await writeJsonAtomic(path.join(outbox, `${job.id}.json`), retried);
  await fs.unlink(sendingFile);
  await appendEvent({
    uid: job.uid,
    kind: job.kind,
    event: job.event,
    status: 'retry',
    attempts,
  });
  await bumpState({ lastError: message.slice(0, 200) });
  return { retry: true, attempts, nextAttemptAt };
}

/** Убрать из очереди все письма пользователя (удаление почты/аккаунта). */
export async function removeQueuedMailForUser(uid: string): Promise<number> {
  let removed = 0;
  for (const dir of [getMailOutboxDir(), getMailSendingDir()]) {
    for (const file of await listJobFiles(dir)) {
      const job = await readJobFile(file);
      if (!job || job.uid !== uid) continue;
      try {
        await fs.unlink(file);
        removed += 1;
      } catch {
        // файл уже забрали/удалили
      }
    }
  }
  return removed;
}

/** Снять письмо без отправки (получатель больше не подходит). */
export async function dropMail(
  job: MailJob,
  reason: string,
  nowMs = Date.now(),
): Promise<void> {
  const failedDir = getMailFailedDir();
  await fs.mkdir(failedDir, { recursive: true });
  await writeJsonAtomic(path.join(failedDir, `${job.id}.json`), {
    ...job,
    attempts: job.attempts,
    failedAt: new Date(nowMs).toISOString(),
    error: reason.slice(0, 500),
    dropped: true,
  });
  await fs.unlink(path.join(getMailSendingDir(), `${job.id}.json`));
  await appendEvent({
    uid: job.uid,
    kind: job.kind,
    event: job.event,
    status: 'skipped',
  });
}

export interface MailQueueCounts {
  outbox: number;
  sending: number;
  failed: number;
  sent: number;
}

/** Счётчики очереди и отправленных для админки. */
export async function countMailQueue(): Promise<MailQueueCounts> {
  let sent = 0;
  try {
    const months = await fs.readdir(getMailSentDir(), { withFileTypes: true });
    for (const month of months) {
      if (month.isDirectory()) {
        sent += await countFiles(path.join(getMailSentDir(), month.name));
      }
    }
  } catch {
    sent = 0;
  }
  return {
    outbox: await countFiles(getMailOutboxDir()),
    sending: await countFiles(getMailSendingDir()),
    failed: await countFiles(getMailFailedDir()),
    sent,
  };
}

/** Удалить неотправленные письма (outbox + отправляемые). */
export async function clearMailQueue(): Promise<number> {
  let removed = 0;
  for (const dir of [getMailOutboxDir(), getMailSendingDir()]) {
    for (const file of await listJobFiles(dir)) {
      try {
        await fs.unlink(file);
        removed += 1;
      } catch {
        // уже удалён
      }
    }
  }
  return removed;
}

/** Удалить письма, которые не удалось отправить. */
export async function clearFailedMail(): Promise<number> {
  let removed = 0;
  for (const file of await listJobFiles(getMailFailedDir())) {
    try {
      await fs.unlink(file);
      removed += 1;
    } catch {
      // уже удалён
    }
  }
  return removed;
}

/** Сбросить счётчики и последнюю ошибку, не трогая sent/failed. */
export async function resetMailState(): Promise<void> {
  await writeMailState(emptyState());
}

/**
 * Сбросить статистику: удалить метаданные `sent/` (историю отправок) и
 * счётчики/lastError. Это то, что видит админ как «Отправлено».
 */
export async function resetMailStatistics(): Promise<number> {
  const removed = await removeFilesRecursive(getMailSentDir());
  await resetMailState();
  return removed;
}

async function removeFilesRecursive(dir: string): Promise<number> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed += await removeFilesRecursive(full);
      await fs.rmdir(full).catch(() => undefined);
    } else {
      await fs.unlink(full).catch(() => undefined);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Retention: `sent` 30 дней, `failed` 7, `keys` 30, `preview` 1,
 * `events` 30. Возвращает число удалённых файлов.
 */
export async function cleanupMailStorage(
  nowMs = Date.now(),
): Promise<{ removed: number; events: number }> {
  const DAY = 24 * 60 * 60 * 1000;
  let removed = 0;

  const removeOlderThan = async (dir: string, ageMs: number) => {
    let files: string[] = [];
    try {
      files = await fs
        .readdir(dir, { withFileTypes: true })
        .then((entries) =>
          entries
            .filter((entry) => entry.isFile())
            .map((entry) => path.join(dir, entry.name)),
        );
    } catch {
      return;
    }
    for (const file of files) {
      try {
        const stat = await fs.stat(file);
        if (nowMs - stat.mtimeMs > ageMs) {
          await fs.unlink(file);
          removed += 1;
        }
      } catch {
        // уже удалён
      }
    }
  };

  // sent/<YYYY-MM>/<id>.json: каталоги не старше 30 дней не трогаем, внутри
  // смотрим файлы.
  const sentRoot = getMailSentDir();
  let months: string[] = [];
  try {
    months = (await fs.readdir(sentRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(sentRoot, entry.name));
  } catch {
    months = [];
  }
  for (const month of months) {
    await removeOlderThan(month, 30 * DAY);
    try {
      if ((await fs.readdir(month)).length === 0) await fs.rmdir(month);
    } catch {
      // не пуст или уже удалён
    }
  }

  await removeOlderThan(getMailFailedDir(), 7 * DAY);
  await removeOlderThan(getMailKeysDir(), 30 * DAY);
  await removeOlderThan(getMailPreviewDir(), 1 * DAY);

  let events = 0;
  try {
    const raw = await fs.readFile(getMailEventsFile(), 'utf8');
    const lines = raw.split('\n').filter((line) => line.trim() !== '');
    const kept = lines.filter((line) => {
      try {
        const parsed = JSON.parse(line) as { at?: unknown };
        if (typeof parsed.at !== 'string') return false;
        return nowMs - Date.parse(parsed.at) <= 30 * DAY;
      } catch {
        return false;
      }
    });
    events = lines.length - kept.length;
    if (events > 0) {
      const tmp = `${getMailEventsFile()}.tmp`;
      await fs.writeFile(
        tmp,
        kept.length ? `${kept.join('\n')}\n` : '',
        'utf8',
      );
      await fs.rename(tmp, getMailEventsFile());
    }
  } catch {
    // файла нет
  }

  return { removed, events };
}
