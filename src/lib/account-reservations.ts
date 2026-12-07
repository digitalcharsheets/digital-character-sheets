import fs from 'fs/promises';
import type { Dirent } from 'node:fs';
import path from 'path';

import { getAccountReservationsFile, getAccountTrashDir } from './data-dir';
import { writeJsonAtomic } from './fs-atomic';
import { isUid, normalizeLogin } from './ids';
import { normalizeEmail } from './mail/address';
import { readJsonThroughCache } from './read-cache';
import type { AccountTrashMeta } from './trash';
import type { StoredUser } from './user-schema';

/**
 * ─── LANDMARK: ACCOUNT RESERVATIONS ────────────────────────────────────────
 * Пока удалённый аккаунт лежит в корзине, его логин и подтверждённый email
 * нельзя занять другому человеку: иначе восстановление из корзины либо
 * перезапишет чужой аккаунт, либо восстановит его под чужим адресом.
 *
 * Файл `index/reservations.json` — производный от `.trash/users`: он
 * пересобирается сканом корзины на старте и обновляется при удалении и
 * восстановлении. Резерв живёт ровно столько, сколько каталог в корзине:
 * после физической очистки запись перестаёт действовать даже если файл ещё
 * не пересобран (проверяется наличие каталога).
 *
 * Запись файла выполняется под `withDataLock` теми же операциями, что меняют
 * `users/` и индекс логинов; чтение — через общий кэш JSON.
 */

const FILE_VERSION = 1;

/**
 * Имя каталога корзины: `<uid>-<ISO stamp>-<suffix>`. Оно не проходит
 * `isSafeId` из-за длины и двоеточий, поэтому проверяем отдельно: только
 * буквы, цифры, `_` и `-`, без разделителей пути.
 */
const TRASH_ENTRY_RE = /^[A-Za-z0-9_-]{1,160}$/;

export interface AccountReservation {
  uid: string;
  login: string;
  /** Подтверждённый почтовый контакт; `null` — контакта нет. */
  email: string | null;
  deletedAt: string;
  expiresAt: string;
  /** Имя каталога в `.trash/users`, а не абсолютный путь. */
  trashEntry: string;
}

interface AccountReservationsFile {
  version: 1;
  accounts: Record<string, AccountReservation>;
}

function emptyReservations(): AccountReservationsFile {
  return { version: FILE_VERSION, accounts: {} };
}

function isSafeTrashEntry(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    TRASH_ENTRY_RE.test(value) &&
    path.basename(value) === value
  );
}

function isTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    !Number.isNaN(Date.parse(value))
  );
}

function parseReservation(value: unknown): AccountReservation | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;

  if (!isUid(record.uid)) return null;
  if (!isSafeTrashEntry(record.trashEntry)) return null;
  // Каталог корзины всегда начинается с uid: чужая запись не должна
  // удерживать логин.
  if (!record.trashEntry.startsWith(`${record.uid}-`)) return null;

  const login =
    typeof record.login === 'string' ? normalizeLogin(record.login) : '';
  if (!login) return null;

  const email =
    typeof record.email === 'string' ? normalizeEmail(record.email) : null;

  if (!isTimestamp(record.deletedAt) || !isTimestamp(record.expiresAt)) {
    return null;
  }

  return {
    uid: record.uid,
    login,
    email,
    deletedAt: record.deletedAt,
    expiresAt: record.expiresAt,
    trashEntry: record.trashEntry,
  };
}

function parseReservationsFile(raw: unknown): AccountReservationsFile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== FILE_VERSION) return null;
  if (
    !record.accounts ||
    typeof record.accounts !== 'object' ||
    Array.isArray(record.accounts)
  ) {
    return null;
  }

  const accounts: Record<string, AccountReservation> = {};
  for (const value of Object.values(
    record.accounts as Record<string, unknown>,
  )) {
    const reservation = parseReservation(value);
    if (reservation) accounts[reservation.uid] = reservation;
  }
  return { version: FILE_VERSION, accounts };
}

async function readFile(): Promise<AccountReservationsFile | null> {
  const raw = await readJsonThroughCache<unknown>(getAccountReservationsFile());
  return raw === null ? null : parseReservationsFile(raw);
}

async function writeFile(file: AccountReservationsFile): Promise<void> {
  await writeJsonAtomic(getAccountReservationsFile(), file);
}

/**
 * Пересобрать резервы сканом `.trash/users`. Битые записи пропускаются:
 * невозможность прочитать профиль не должна обнулять чужие резервы.
 * Вызывается на старте и после операций, меняющих корзину.
 */
export async function rebuildAccountReservations(): Promise<AccountReservationsFile> {
  const file = emptyReservations();
  let entries: Dirent[] = [];
  try {
    entries = await fs.readdir(getAccountTrashDir(), { withFileTypes: true });
  } catch {
    entries = [];
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !isSafeTrashEntry(entry.name)) continue;
    const dir = path.join(getAccountTrashDir(), entry.name);
    try {
      const metaRaw = JSON.parse(
        await fs.readFile(path.join(dir, 'meta.json'), 'utf8'),
      ) as unknown;
      const userRaw = JSON.parse(
        await fs.readFile(path.join(dir, 'user.json'), 'utf8'),
      ) as StoredUser;
      if (!metaRaw || typeof metaRaw !== 'object') continue;
      const meta = metaRaw as Partial<AccountTrashMeta>;
      if (meta.kind !== 'account' || !isUid(meta.uid)) continue;
      if (!entry.name.startsWith(`${meta.uid}-`)) continue;
      if (!isTimestamp(meta.deletedAt) || !isTimestamp(meta.expiresAt)) {
        continue;
      }
      const login = normalizeLogin(userRaw?.username);
      if (!login) continue;

      const email = userRaw?.contactEmailVerifiedAt
        ? normalizeEmail(userRaw.contactEmail)
        : null;

      const existing = file.accounts[meta.uid];
      // Теоретически один uid может иметь несколько теней (удалён,
      // восстановлен, снова удалён). Для резерва важнее самая свежая.
      if (
        existing &&
        Date.parse(existing.deletedAt) >= Date.parse(meta.deletedAt)
      ) {
        continue;
      }

      file.accounts[meta.uid] = {
        uid: meta.uid,
        login,
        email,
        deletedAt: meta.deletedAt,
        expiresAt: meta.expiresAt,
        trashEntry: entry.name,
      };
    } catch {
      // Битая/недописанная запись корзины не должна ломать остальные.
    }
  }

  try {
    await writeFile(file);
  } catch (error) {
    console.error('Failed to write account reservations:', error);
  }
  return file;
}

/** Прочитать резервы; отсутствующий/битый файл пересобирается. */
export async function readAccountReservations(): Promise<AccountReservationsFile> {
  return (await readFile()) ?? (await rebuildAccountReservations());
}

async function readForUpdate(): Promise<AccountReservationsFile> {
  return (await readFile()) ?? (await rebuildAccountReservations());
}

/** Каталог корзины ещё существует — резерв действует. */
async function reservationIsLive(
  reservation: AccountReservation,
): Promise<boolean> {
  if (!isSafeTrashEntry(reservation.trashEntry)) return false;
  if (!reservation.trashEntry.startsWith(`${reservation.uid}-`)) return false;
  try {
    const stat = await fs.stat(
      path.join(getAccountTrashDir(), reservation.trashEntry),
    );
    return stat.isDirectory();
  } catch {
    return false;
  }
}

/** Резерв по логину или `null`, если логин свободен. */
export async function findReservedLogin(
  login: string,
): Promise<AccountReservation | null> {
  const normalized = normalizeLogin(login);
  if (!normalized) return null;
  const file = await readAccountReservations();
  for (const reservation of Object.values(file.accounts)) {
    if (reservation.login !== normalized) continue;
    if (await reservationIsLive(reservation)) return reservation;
  }
  return null;
}

/** Резерв по подтверждённому email или `null`, если адрес свободен. */
export async function findReservedEmail(
  email: string,
): Promise<AccountReservation | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const file = await readAccountReservations();
  for (const reservation of Object.values(file.accounts)) {
    if (reservation.email !== normalized) continue;
    if (await reservationIsLive(reservation)) return reservation;
  }
  return null;
}

export async function isLoginReserved(login: string): Promise<boolean> {
  return (await findReservedLogin(login)) !== null;
}

export async function isEmailReserved(email: string): Promise<boolean> {
  return (await findReservedEmail(email)) !== null;
}

/**
 * Запомнить логин/почту удалённого аккаунта. Вызывается под `withDataLock`
 * сразу после перемещения каталога в корзину.
 */
export async function addAccountReservation(input: {
  uid: string;
  login: string;
  email: string | null;
  meta: AccountTrashMeta;
  trashEntry: string;
}): Promise<void> {
  const reservation = parseReservation({
    uid: input.uid,
    login: input.login,
    email: input.email,
    deletedAt: input.meta.deletedAt,
    expiresAt: input.meta.expiresAt,
    trashEntry: input.trashEntry,
  });
  if (!reservation) {
    throw new Error('Invalid account reservation.');
  }

  const file = await readForUpdate();
  file.accounts[reservation.uid] = reservation;
  await writeFile(file);
}

/** Снять резерв после восстановления аккаунта. */
export async function removeAccountReservation(uid: string): Promise<boolean> {
  if (!isUid(uid)) return false;
  const file = await readForUpdate();
  if (!file.accounts[uid]) return false;
  delete file.accounts[uid];
  await writeFile(file);
  return true;
}

/**
 * Убрать записи, чьих каталогов уже нет. Сами резервы от этого не зависят:
 * `reservationIsLive` проверяет каталог, поэтому просроченная запись не
 * удерживает логин даже до пересборки.
 */
export async function pruneAccountReservations(): Promise<number> {
  const file = await readForUpdate();
  let removed = 0;
  for (const [uid, reservation] of Object.entries(file.accounts)) {
    if (await reservationIsLive(reservation)) continue;
    delete file.accounts[uid];
    removed += 1;
  }
  if (removed > 0) await writeFile(file);
  return removed;
}
