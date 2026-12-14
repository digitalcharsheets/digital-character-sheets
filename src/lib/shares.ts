import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import {
  getSharesFile,
  isSafeId,
  withDataLock,
  writeJsonAtomic,
} from '@/lib/storage';

import { isUid } from './ids';
import {
  DEFAULT_SHARE_PERMISSIONS,
  isSharePermissions,
  normalizeSharePermissions,
  parseSharePermissionsPatch,
  type SharePermissions,
} from './share-permissions';
import { readStoredUser } from './user-schema';

/**
 * ─── LANDMARK: SHARE TOKEN ──────────────────────────────────────────────────
 * Гостевая ссылка — bearer-токен: кто угодно с ней видит лист в режиме
 * просмотра. Поэтому токен должен быть длинным и случайным, а на диске
 * хранится только его хэш (как у recovery-токенов): копия `shares.json` не
 * даёт открыть лист.
 *
 * 32 байта в base64url — 43 символа `[A-Za-z0-9_-]`. Этого достаточно, чтобы
 * подбор был бессмысленным, а URL не разрастался.
 *
 * Запись одна на пару `uid + characterId`: новая ссылка заменяет старую, а
 * отзыв не требует перебирать историю токенов. Просроченные записи вычищаются
 * при записи; чтение ничего не меняет.
 *
 * Файл имеет фиксированную версию формата; запись другой версии не
 * читается, чтобы будущий формат не был понят как текущий.
 */

export const SHARE_TOKEN_BYTES = 32;
export const SHARE_TOKEN_LENGTH = 43;

/** Сроки, которые можно выбрать в UI/API. `null` — до отзыва. */
export type ShareExpiryDays = 7 | 30 | 90 | null;

/** Значение по умолчанию для новой ссылки. */
export const DEFAULT_SHARE_EXPIRY_DAYS: ShareExpiryDays = 30;

/** Больше живых ссылок одновременно не держим. */
const MAX_ACTIVE_SHARES = 10_000;
const SHARES_FILE_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const HASH_RE = /^[0-9a-f]{64}$/;

const SHARE_TOKEN_RE = new RegExp(`^[A-Za-z0-9_-]{${SHARE_TOKEN_LENGTH}}$`);

interface ShareRecord {
  uid: string;
  characterId: string;
  createdAt: string;
  expiresAt: string | null;
  includeHistory: boolean;
  permissions: SharePermissions;
}

interface SharesFile {
  version: number;
  shares: Record<string, ShareRecord>;
}

export interface ShareMetadata {
  createdAt: string;
  expiresAt: string | null;
  includeHistory: boolean;
  /** Какие необязательные разделы листа видит гость. */
  permissions: SharePermissions;
}

export interface ResolvedShare extends ShareMetadata {
  uid: string;
  characterId: string;
  /** Отображаемое имя владельца: сервер показывает его гостю, uid наружу не идёт. */
  ownerName: string;
}

export interface IssueShareOptions {
  expiresInDays?: ShareExpiryDays;
  /** Показывать гостю историю изменений; по умолчанию выключено. */
  includeHistory?: boolean;
  /** Что из необязательных разделов видит гость; по умолчанию всё. */
  permissions?: SharePermissions;
  /** Часы (тесты подставляют управляемое время). */
  nowMs?: number;
}

export interface UpdateShareOptions {
  /** Только присланные ключи; остальные остаются как были. */
  permissions?: Partial<SharePermissions>;
  includeHistory?: boolean;
  nowMs?: number;
}

export interface ShareClock {
  nowMs?: number;
}

/** Новый случайный токен ссылки. */
export function generateShareToken(): string {
  return crypto.randomBytes(SHARE_TOKEN_BYTES).toString('base64url');
}

/**
 * Проверка формы токена до любых обращений к диску: 43 символа base64url,
 * без padding и посторонних символов.
 */
export function isShareToken(value: unknown): value is string {
  return typeof value === 'string' && SHARE_TOKEN_RE.test(value);
}

/** Хэш токена — ключ записи в `shares.json`; сам токен на диск не попадает. */
export function hashShareToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Проверка значения срока из тела запроса/UI. */
export function isShareExpiryDays(value: unknown): value is ShareExpiryDays {
  return value === null || value === 7 || value === 30 || value === 90;
}

function emptySharesFile(): SharesFile {
  return { version: SHARES_FILE_VERSION, shares: {} };
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}

/**
 * Прочитать реестр. Битый/чужой файл или файл другой версии считается пустым:
 * ссылки просто не работают (fail closed), листы не страдают.
 */
async function readSharesFile(): Promise<SharesFile> {
  let raw: string;
  try {
    raw = await fs.readFile(getSharesFile(), 'utf8');
  } catch {
    return emptySharesFile();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptySharesFile();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptySharesFile();
  }
  // Номер версии обязателен: без него или с чужим номером формат не
  // угадываем, иначе будущая схема записи будет прочитана как текущая.
  if ((parsed as { version?: unknown }).version !== SHARES_FILE_VERSION) {
    return emptySharesFile();
  }

  const rawShares = (parsed as { shares?: unknown }).shares;
  if (!rawShares || typeof rawShares !== 'object' || Array.isArray(rawShares)) {
    return emptySharesFile();
  }

  const shares: Record<string, ShareRecord> = {};
  for (const [hash, value] of Object.entries(
    rawShares as Record<string, unknown>,
  )) {
    // Ключ — SHA-256 в hex. Мусорный ключ не должен попадать даже в память.
    if (!HASH_RE.test(hash)) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

    const record = value as Record<string, unknown>;
    if (typeof record.uid !== 'string' || !isUid(record.uid)) continue;
    if (
      typeof record.characterId !== 'string' ||
      !isSafeId(record.characterId)
    ) {
      continue;
    }
    if (!isValidDate(record.createdAt)) continue;

    let expiresAt: string | null;
    if (record.expiresAt === null) {
      expiresAt = null;
    } else if (isValidDate(record.expiresAt)) {
      expiresAt = record.expiresAt;
    } else {
      // Неизвестный/битый срок — fail closed, запись не принимаем.
      continue;
    }

    shares[hash] = {
      uid: record.uid,
      characterId: record.characterId,
      createdAt: record.createdAt,
      expiresAt,
      includeHistory: record.includeHistory === true,
      permissions: normalizeSharePermissions(record.permissions),
    };
  }

  return { version: SHARES_FILE_VERSION, shares };
}

async function writeSharesFile(file: SharesFile): Promise<void> {
  await fs.mkdir(path.dirname(getSharesFile()), { recursive: true });
  // Одна копия предыдущего реестра: ошибочная перезапись не должна требовать
  // перевыпуска уже выданных ссылок (перевыпуск меняет токен). В .bak только
  // SHA-256-хэши, не bearer-токены; одна копия, приложение его не читает.
  await writeJsonAtomic(getSharesFile(), file, { backup: true });
}

function isExpired(record: ShareRecord, nowMs: number): boolean {
  return record.expiresAt !== null && Date.parse(record.expiresAt) <= nowMs;
}

/** Убрать просроченные записи; при переполнении — самые старые. */
function pruneShares(
  shares: Record<string, ShareRecord>,
  nowMs: number,
): Record<string, ShareRecord> {
  const alive: [string, ShareRecord][] = [];
  for (const [hash, record] of Object.entries(shares)) {
    if (!isExpired(record, nowMs)) alive.push([hash, record]);
  }

  alive.sort((a, b) => Date.parse(a[1].createdAt) - Date.parse(b[1].createdAt));
  if (alive.length > MAX_ACTIVE_SHARES) {
    alive.splice(0, alive.length - MAX_ACTIVE_SHARES);
  }

  return Object.fromEntries(alive);
}

function findShareForCharacter(
  shares: Record<string, ShareRecord>,
  uid: string,
  characterId: string,
): ShareRecord | undefined {
  for (const record of Object.values(shares)) {
    if (record.uid === uid && record.characterId === characterId) return record;
  }
  return undefined;
}

/**
 * Выдать (или перевыпустить) ссылку. Старая запись для этого же листа
 * удаляется в той же транзакции: активная ссылка всегда одна.
 */
export async function issueShareToken(
  uid: string,
  characterId: string,
  options: IssueShareOptions = {},
): Promise<{
  token: string;
  createdAt: string;
  expiresAt: string | null;
  permissions: SharePermissions;
}> {
  if (!isUid(uid)) throw new Error('Share link requires a valid uid.');
  if (!isSafeId(characterId)) {
    throw new Error('Share link requires a safe character id.');
  }

  const expiresInDays =
    options.expiresInDays === undefined
      ? DEFAULT_SHARE_EXPIRY_DAYS
      : options.expiresInDays;
  if (!isShareExpiryDays(expiresInDays)) {
    throw new Error('Unsupported share expiry.');
  }

  const permissions = options.permissions
    ? options.permissions
    : { ...DEFAULT_SHARE_PERMISSIONS };
  if (!isSharePermissions(permissions)) {
    throw new Error('Unsupported share permissions.');
  }

  const nowMs = options.nowMs ?? Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt =
    expiresInDays === null
      ? null
      : new Date(nowMs + expiresInDays * DAY_MS).toISOString();
  const token = generateShareToken();
  const hash = hashShareToken(token);

  await withDataLock(async () => {
    const file = await readSharesFile();
    const shares = pruneShares(file.shares, nowMs);

    for (const [existingHash, record] of Object.entries(shares)) {
      if (record.uid === uid && record.characterId === characterId) {
        delete shares[existingHash];
      }
    }

    shares[hash] = {
      uid,
      characterId,
      createdAt,
      expiresAt,
      includeHistory: options.includeHistory === true,
      permissions,
    };
    await writeSharesFile({
      version: SHARES_FILE_VERSION,
      shares: pruneShares(shares, nowMs),
    });
  });

  return { token, createdAt, expiresAt, permissions };
}

/**
 * Активная ссылка листа без самого токена. Токен на диске не хранится, поэтому
 * после закрытия диалога ссылку можно только перевыпустить.
 */
export async function getShareForCharacter(
  uid: string,
  characterId: string,
  options: ShareClock = {},
): Promise<ShareMetadata | null> {
  if (!isUid(uid) || !isSafeId(characterId)) return null;

  const nowMs = options.nowMs ?? Date.now();
  const record = findShareForCharacter(
    (await readSharesFile()).shares,
    uid,
    characterId,
  );
  if (!record || isExpired(record, nowMs)) return null;

  return {
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    includeHistory: record.includeHistory,
    permissions: record.permissions,
  };
}

/**
 * Изменить настройки уже выданной ссылки, не трогая токен: иначе каждая
 * правка видимости ломала бы URL, который владелец уже кому-то отправил.
 * `null` — активной ссылки нет (истекла или отозвана).
 */
export async function updateShareForCharacter(
  uid: string,
  characterId: string,
  options: UpdateShareOptions = {},
): Promise<ShareMetadata | null> {
  if (!isUid(uid) || !isSafeId(characterId)) return null;
  if (options.permissions && !parseSharePermissionsPatch(options.permissions)) {
    throw new Error('Unsupported share permissions.');
  }

  const nowMs = options.nowMs ?? Date.now();
  let updated: ShareMetadata | null = null;

  await withDataLock(async () => {
    const file = await readSharesFile();
    const shares = pruneShares(file.shares, nowMs);
    const hash = Object.keys(shares).find(
      (key) =>
        shares[key].uid === uid && shares[key].characterId === characterId,
    );
    if (!hash) return;

    const record = shares[hash];
    const next: ShareRecord = {
      ...record,
      ...(options.permissions
        ? { permissions: { ...record.permissions, ...options.permissions } }
        : {}),
      ...(options.includeHistory === undefined
        ? {}
        : { includeHistory: options.includeHistory }),
    };
    shares[hash] = next;
    await writeSharesFile({ version: SHARES_FILE_VERSION, shares });
    updated = {
      createdAt: next.createdAt,
      expiresAt: next.expiresAt,
      includeHistory: next.includeHistory,
      permissions: next.permissions,
    };
  });

  return updated;
}

/**
 * Проверить токен из публичного URL. Помимо срока и отзыва проверяем, что
 * владелец ещё существует и не заблокирован: иначе старая ссылка пережила бы
 * блокировку аккаунта.
 */
export async function resolveShareToken(
  token: string,
  options: ShareClock = {},
): Promise<ResolvedShare | null> {
  if (!isShareToken(token)) return null;

  const nowMs = options.nowMs ?? Date.now();
  const record = (await readSharesFile()).shares[hashShareToken(token)];
  if (!record || isExpired(record, nowMs)) return null;

  try {
    const owner = await readStoredUser(record.uid);
    if (!owner || owner.isBlocked) return null;
    return {
      uid: record.uid,
      characterId: record.characterId,
      ownerName: owner.displayName,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      includeHistory: record.includeHistory,
      permissions: record.permissions,
    };
  } catch {
    return null;
  }
}

/** Отозвать ссылку листа; возвращает число удалённых записей. */
export async function revokeShareForCharacter(
  uid: string,
  characterId: string,
  options: { locked?: boolean } = {},
): Promise<number> {
  if (!isUid(uid) || !isSafeId(characterId)) return 0;

  const run = async (): Promise<number> => {
    const file = await readSharesFile();
    const shares = { ...file.shares };
    let removed = 0;
    for (const [hash, record] of Object.entries(shares)) {
      if (record.uid === uid && record.characterId === characterId) {
        delete shares[hash];
        removed += 1;
      }
    }
    if (removed > 0) {
      await writeSharesFile({ version: SHARES_FILE_VERSION, shares });
    }
    return removed;
  };

  return options.locked ? run() : withDataLock(run);
}

/** Отозвать все ссылки пользователя (удаление аккаунта/админское удаление). */
export async function revokeSharesForUser(
  uid: string,
  options: { locked?: boolean } = {},
): Promise<number> {
  if (!isUid(uid)) return 0;

  const run = async (): Promise<number> => {
    const file = await readSharesFile();
    const shares = { ...file.shares };
    let removed = 0;
    for (const [hash, record] of Object.entries(shares)) {
      if (record.uid === uid) {
        delete shares[hash];
        removed += 1;
      }
    }
    if (removed > 0) {
      await writeSharesFile({ version: SHARES_FILE_VERSION, shares });
    }
    return removed;
  };

  return options.locked ? run() : withDataLock(run);
}
