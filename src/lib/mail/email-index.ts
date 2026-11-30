import fs from 'fs/promises';
import path from 'path';

import { getEmailIndexFile } from '../data-dir';
import { writeJsonAtomic } from '../fs-atomic';
import { isUid } from '../ids';
import { readThroughCache } from '../read-cache';
import { scanUserRecords } from '../user-schema';
import { normalizeEmail } from './address';

/**
 * ─── LANDMARK: EMAIL INDEX ──────────────────────────────────────────────────
 * Подтверждённый `contactEmail` уникален: один адрес — один аккаунт. Индекс
 * `<data-dir>/index/emails.json`:
 *
 *   { "version": 1, "emails": { "hero@example.com": "<uid>" } }
 *
 * Он производный: источник истины — `users/<uid>/user.json` с
 * `contactEmailVerifiedAt`. Файл можно удалить, он пересоберётся сканом.
 * Индекс не подтверждает адрес и не выдаёт вход: это только карта «адрес →
 * владелец» для проверки уникальности и поиска при сбросе.
 *
 * Мутации (`claimEmailInIndex`/`releaseEmailInIndex` + `writeEmailIndex`)
 * вызываются под `withDataLock` вместе с записью профиля, иначе два
 * параллельных подтверждения могли бы занять один адрес.
 */

export interface EmailIndex {
  version: 1;
  emails: Record<string, string>;
}

function emptyEmailIndex(): EmailIndex {
  return { version: 1, emails: {} };
}

/** Прочитать индекс с диска. `null` — файла нет или он битый. */
async function readIndexFile(): Promise<EmailIndex | null> {
  return readThroughCache<EmailIndex>(getEmailIndexFile(), (raw) => {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const rawEmails = (parsed as { emails?: unknown }).emails;
    if (
      !rawEmails ||
      typeof rawEmails !== 'object' ||
      Array.isArray(rawEmails)
    ) {
      return null;
    }
    const emails: Record<string, string> = {};
    for (const [email, uid] of Object.entries(
      rawEmails as Record<string, unknown>,
    )) {
      const key = normalizeEmail(email);
      if (key && typeof uid === 'string' && isUid(uid)) emails[key] = uid;
    }
    return { version: 1, emails };
  });
}

async function writeIndexFile(index: EmailIndex): Promise<void> {
  await fs.mkdir(path.dirname(getEmailIndexFile()), { recursive: true });
  await writeJsonAtomic(getEmailIndexFile(), index);
}

/**
 * Пересобрать индекс сканом профилей. Адрес попадает в индекс только при
 * наличии `contactEmailVerifiedAt`; статус `bounced` уникальность не отменяет
 * (адрес всё ещё принадлежит аккаунту, письма просто запрещены).
 *
 * Конфликт двух подтверждённых адресов не роняет старт: один владелец
 * выбирается детерминированно (меньший uid), оба uid попадают в `issues` —
 * без самого адреса, чтобы не писать PII в лог.
 */
export async function rebuildEmailIndex(): Promise<{
  index: EmailIndex;
  issues: string[];
}> {
  const { records, issues } = await scanUserRecords();
  const index = emptyEmailIndex();
  const sorted = [...records].sort((a, b) => a.uid.localeCompare(b.uid));

  for (const record of sorted) {
    const user = record.user;
    if (!user.contactEmailVerifiedAt) continue;
    const email = normalizeEmail(user.contactEmail);
    if (!email) continue;
    const owner = index.emails[email];
    if (owner && owner !== user.uid) {
      issues.push(
        `email-индекс: адрес подтверждён у двух аккаунтов (${owner}, ${user.uid})`,
      );
      continue;
    }
    index.emails[email] = user.uid;
  }

  try {
    await writeIndexFile(index);
  } catch {
    // Каталог только для чтения: отдаём индекс в памяти, следующий вызов
    // попробует записать снова.
  }
  return { index, issues };
}

/** Индекс «для чтения»; отсутствующий/битый файл пересобирается. */
async function readEmailIndex(
  options: { rebuildIfMissing?: boolean } = {},
): Promise<EmailIndex> {
  const fromDisk = await readIndexFile();
  if (fromDisk) return fromDisk;
  if (options.rebuildIfMissing === false) return emptyEmailIndex();
  return (await rebuildEmailIndex()).index;
}

/** Индекс «для записи» (вызывать под `withDataLock`). */
export async function readEmailIndexForUpdate(): Promise<EmailIndex> {
  return (await readIndexFile()) ?? (await rebuildEmailIndex()).index;
}

/** Записать индекс (вызывать под `withDataLock`). */
export async function writeEmailIndex(index: EmailIndex): Promise<void> {
  await writeIndexFile(index);
}

/** Найти владельца подтверждённого адреса; адрес нормализуется. */
export async function lookupEmailOwner(email: unknown): Promise<string | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const index = await readEmailIndex();
  return index.emails[normalized] ?? null;
}

export type ClaimEmailResult = { ok: true } | { ok: false; owner: string };

/**
 * Занять адрес за uid в уже прочитанном индексе. Чистая мутация: запись
 * файла — на вызывающем, под тем же `withDataLock`, что и запись профиля.
 */
export function claimEmailInIndex(
  index: EmailIndex,
  email: string,
  uid: string,
): ClaimEmailResult {
  const normalized = normalizeEmail(email);
  if (!normalized) return { ok: false, owner: '' };
  const owner = index.emails[normalized];
  if (owner && owner !== uid) return { ok: false, owner };
  index.emails[normalized] = uid;
  return { ok: true };
}

/** Освободить адрес, если он принадлежит uid. */
export function releaseEmailInIndex(
  index: EmailIndex,
  email: string,
  uid: string,
): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  if (index.emails[normalized] !== uid) return false;
  delete index.emails[normalized];
  return true;
}
