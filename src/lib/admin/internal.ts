import fs from 'fs/promises';
import type { Dirent } from 'node:fs';
import path from 'path';

import { getAccountTrashDir, getUserDir } from '@/lib/storage';

import type { AdminActionResponse } from '../admin-types';
import { isUid } from '../ids';
import { readTrashMeta, type AccountTrashMeta } from '../trash';
import {
  normalizeStoredUser,
  readStoredUser,
  type StoredUser,
} from '../user-schema';

/**
 * Общие помощники админских модулей: форма ответа об ошибке, чтение профиля
 * из активного каталога и корзины, подсчёт листов. Держим их в одном месте,
 * чтобы `users/` и `account/` одинаково понимали, где лежит аккаунт и что
 * считать его текущим состоянием.
 */

interface DeletedAccount {
  uid: string;
  user: StoredUser;
  dir: string;
  entry: string;
  meta: AccountTrashMeta;
}

interface AccountLocation {
  uid: string;
  user: StoredUser;
  dir: string;
  deleted: { deletedAt: string; expiresAt: string } | null;
}

export const invalid = (error: string): AdminActionResponse => ({
  success: false,
  error,
  reason: 'invalid_input',
});

export async function countCharacterFiles(dir: string): Promise<number> {
  try {
    return (await fs.readdir(dir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    ).length;
  } catch {
    return 0;
  }
}

async function readUserFromDir(
  uid: string,
  dir: string,
): Promise<StoredUser | null> {
  try {
    const file = path.join(dir, 'user.json');
    const stat = await fs.stat(file);
    const raw = JSON.parse(await fs.readFile(file, 'utf8')) as Record<
      string,
      unknown
    >;
    return normalizeStoredUser(uid, raw, stat.mtime.toISOString()).user;
  } catch {
    return null;
  }
}

/**
 * Тени удалённых аккаунтов. На один uid может быть несколько каталогов
 * (удалён, восстановлен, снова удалён) — берём самую свежую запись.
 */
export async function listDeletedAccounts(): Promise<DeletedAccount[]> {
  let entries: Dirent[] = [];
  try {
    entries = await fs.readdir(getAccountTrashDir(), { withFileTypes: true });
  } catch {
    return [];
  }

  const byUid = new Map<string, DeletedAccount>();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(getAccountTrashDir(), entry.name);
    const meta = await readTrashMeta(path.join(dir, 'meta.json'));
    if (!meta || meta.kind !== 'account') continue;
    if (!isUid(meta.uid)) continue;
    if (!entry.name.startsWith(`${meta.uid}-`)) continue;

    const user = await readUserFromDir(meta.uid, dir);
    if (!user || user.uid !== meta.uid) continue;

    const existing = byUid.get(meta.uid);
    if (
      existing &&
      Date.parse(existing.meta.deletedAt) >= Date.parse(meta.deletedAt)
    ) {
      continue;
    }
    byUid.set(meta.uid, {
      uid: meta.uid,
      user,
      dir,
      entry: entry.name,
      meta,
    });
  }

  return [...byUid.values()].sort((a, b) =>
    b.meta.deletedAt.localeCompare(a.meta.deletedAt),
  );
}

/** Аккаунт для админских операций: активный каталог или тень в корзине. */
export async function findAccountLocation(
  uid: string,
): Promise<AccountLocation | null> {
  if (!isUid(uid)) return null;
  const active = await readStoredUser(uid);
  if (active) {
    return { uid, user: active, dir: getUserDir(uid), deleted: null };
  }
  const entry = (await listDeletedAccounts()).find((item) => item.uid === uid);
  if (!entry) return null;
  return {
    uid,
    user: entry.user,
    dir: entry.dir,
    deleted: {
      deletedAt: entry.meta.deletedAt,
      expiresAt: entry.meta.expiresAt,
    },
  };
}
