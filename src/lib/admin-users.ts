import fs from 'fs/promises';
import type { Dirent } from 'node:fs';
import path from 'path';

import { resolveCharacterSystemId } from '@/games/character-system';
import { revokeSharesForUser } from '@/lib/characters';

import {
  addAccountReservation,
  findReservedEmail,
  findReservedLogin,
  isEmailReserved,
  removeAccountReservation,
} from './account-reservations';
import {
  type AdminActionResponse,
  type AdminCharacterStatus,
  type AdminCharacterSummary,
  type AdminUsersStats,
  type AdminUserStatus,
  type AdminUserSummary,
  type AdminUserUpdatePatch,
} from './admin-types';
import { resetWriteSeqGuard } from './characters';
import { getAccountTrashDir, getCharactersDir, getUserDir } from './data-dir';
import { withDataLock } from './data-lock';
import { isUid, normalizeLogin } from './ids';
import { normalizeEmail } from './mail/address';
import { getMailRuntimeConfig } from './mail/config';
import {
  claimEmailInIndex,
  lookupEmailOwner,
  readEmailIndexForUpdate,
  releaseEmailInIndex,
  writeEmailIndex,
} from './mail/email-index';
import { applyLoginChangeToContact } from './mail/login-change';
import { cascadeDeletedAccountParties } from './parties/cascade';
import { clearReadCache } from './read-cache';
import { revokeEmailOtpCode } from './security/email-otp-store';
import { hashPasswordAsync, passwordPolicyError } from './security/password';
import { revokeAllSessionsForUser } from './security/sessions';
import { registerUser, type StoredUser } from './server-auth';
import {
  isTrashExpired,
  moveAccountToTrash,
  moveFileOrDir,
  readTrashMeta,
  type AccountTrashMeta,
} from './trash';
import {
  readLoginIndexForUpdate,
  rebuildLoginIndex,
  resolveLogin,
  writeLoginIndex,
} from './user-index';
import { isUserRole, normalizeUserRole, type UserRole } from './user-role';
import {
  normalizeStoredUser,
  readStoredUser,
  scanUserRecords,
  USER_SCHEMA_VERSION,
  writeStoredUser,
} from './user-schema';

/**
 * ─── LANDMARK: ADMIN USER MANAGEMENT ────────────────────────────────────────
 * Слой операций админки над `users/<uid>`:
 *   • список пользователей (активные + корзина) с фильтрами и страницами;
 *   • список листов конкретного пользователя (активные, архив, корзина);
 *   • правка полей (логин, отображаемое имя, пароль, роль, блокировка);
 *   • создание, удаление и восстановление аккаунта.
 *
 * Всё, что меняет профиль/индекс, выполняется под `withDataLock` и
 * переиспользует ту же схему, что обычная авторизация. Инварианты:
 *   • нельзя удалить/заблокировать себя;
 *   • нельзя оставить систему без активного администратора (последний админ
 *     не удаляется, не блокируется и не разжаловывается);
 *   • логин остаётся уникальным ключом индекса, а логин/подтверждённый email
 *     удалённого аккаунта зарезервированы, пока каталог в корзине.
 */

export type AdminUsersSort =
  'user' | 'role' | 'status' | 'sheets' | 'created' | 'login';

export interface AdminUsersQuery {
  page?: number;
  pageSize?: number;
  q?: string;
  role?: UserRole | '';
  status?: AdminUserStatus | 'all' | '';
  sort?: AdminUsersSort;
  order?: 'asc' | 'desc';
}

export interface AdminUsersList {
  users: AdminUserSummary[];
  stats: AdminUsersStats;
  total: number;
}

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

const PAGE_SIZES = [25, 50, 100] as const;
const DEFAULT_PAGE_SIZE = 25;

function parseDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function compareNullable(
  a: number | string | null,
  b: number | string | null,
  order: 'asc' | 'desc',
): number {
  if (a === null && b === null) return 0;
  // Пустые даты всегда в конце: иначе «Вход» с null всплывает наверх.
  if (a === null) return 1;
  if (b === null) return -1;
  const result =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b));
  return order === 'asc' ? result : -result;
}

function statusOf(user: StoredUser, deleted: boolean): AdminUserStatus {
  if (deleted) return 'deleted';
  return user.isBlocked ? 'blocked' : 'active';
}

function toSummary(
  user: StoredUser,
  characterCount: number,
  deleted: { deletedAt: string; expiresAt: string } | null = null,
): AdminUserSummary {
  return {
    uid: user.uid,
    username: user.username,
    displayName: user.displayName,
    role: normalizeUserRole(user.role),
    isBlocked: !!user.isBlocked,
    status: statusOf(user, deleted !== null),
    createdAt: user.createdAt ?? null,
    updatedAt: user.updatedAt ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
    deletedAt: deleted?.deletedAt ?? null,
    expiresAt: deleted?.expiresAt ?? null,
    characterCount,
    hasRecoveryPhrase: !!user.recoveryPhrase,
    mustChangePassword: !!user.mustChangePassword,
    contactEmail: user.contactEmail ?? null,
    contactEmailVerifiedAt: user.contactEmailVerifiedAt ?? null,
    contactEmailStatus: user.contactEmailStatus ?? null,
    pendingContactEmail: user.pendingContactEmail ?? null,
  };
}

async function countCharacterFiles(dir: string): Promise<number> {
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
async function listDeletedAccounts(): Promise<DeletedAccount[]> {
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

function computeStats(
  users: AdminUserSummary[],
  deletedUsers: number,
): AdminUsersStats {
  const active = users.filter((user) => user.status !== 'deleted');
  return {
    totalUsers: active.length,
    admins: active.filter(
      (user) => user.role === 'admin' && user.status === 'active',
    ).length,
    blocked: active.filter((user) => user.status === 'blocked').length,
    deletedUsers,
    totalCharacters: active.reduce((sum, user) => sum + user.characterCount, 0),
  };
}

function normalizePageSize(value: unknown): number {
  const size = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(size)
    ? size
    : DEFAULT_PAGE_SIZE;
}

function filterUsers(
  users: AdminUserSummary[],
  query: AdminUsersQuery,
): AdminUserSummary[] {
  const value = (query.q ?? '').trim().toLowerCase();
  const role = query.role ?? '';
  const status = query.status ?? '';

  return users.filter((user) => {
    if (role && user.role !== role) return false;
    if (status && status !== 'all' && user.status !== status) return false;
    if (!value) return true;
    return [user.username, user.displayName, user.uid, user.contactEmail ?? '']
      .join('\n')
      .toLowerCase()
      .includes(value);
  });
}

function sortUsers(
  users: AdminUserSummary[],
  sort: AdminUsersSort,
  order: 'asc' | 'desc',
): AdminUserSummary[] {
  const statusRank: Record<AdminUserStatus, number> = {
    active: 0,
    blocked: 1,
    deleted: 2,
  };

  return [...users].sort((a, b) => {
    let result = 0;
    switch (sort) {
      case 'user':
        result = compareNullable(
          a.displayName || a.username,
          b.displayName || b.username,
          order,
        );
        break;
      case 'role':
        result = compareNullable(a.role, b.role, order);
        break;
      case 'status':
        result = compareNullable(
          statusRank[a.status],
          statusRank[b.status],
          order,
        );
        break;
      case 'sheets':
        result = compareNullable(a.characterCount, b.characterCount, order);
        break;
      case 'login':
        result = compareNullable(
          parseDate(a.lastLoginAt),
          parseDate(b.lastLoginAt),
          order,
        );
        break;
      case 'created':
      default:
        result = compareNullable(
          parseDate(a.createdAt),
          parseDate(b.createdAt),
          order,
        );
        break;
    }
    if (result !== 0) return result;
    return a.username.localeCompare(b.username);
  });
}

/**
 * Список активных и удалённых профилей. Без `page`/`pageSize` отдаёт всё —
 * так старые вызовы и тесты получают прежний полный список.
 */
export async function listUsersForAdmin(
  query: AdminUsersQuery = {},
): Promise<AdminUsersList> {
  const records = (await scanUserRecords()).records;
  const deleted = await listDeletedAccounts();
  const deletedByUid = new Map(deleted.map((entry) => [entry.uid, entry]));

  const activeUsers = await Promise.all(
    records.map(async (record) =>
      toSummary(
        record.user,
        await countCharacterFiles(getCharactersDir(record.uid)),
      ),
    ),
  );

  const deletedUsers = await Promise.all(
    deleted.map(async (entry) =>
      toSummary(
        entry.user,
        await countCharacterFiles(path.join(entry.dir, 'characters')),
        { deletedAt: entry.meta.deletedAt, expiresAt: entry.meta.expiresAt },
      ),
    ),
  );

  const all = [...activeUsers, ...deletedUsers];
  const stats = computeStats(activeUsers, deletedByUid.size);
  const filtered = sortUsers(
    filterUsers(all, query),
    query.sort ?? 'created',
    query.order ?? 'desc',
  );

  const pageSize = normalizePageSize(query.pageSize);
  const wantsPages = query.page !== undefined || query.pageSize !== undefined;
  if (!wantsPages) {
    return { users: filtered, stats, total: filtered.length };
  }

  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const start = (page - 1) * pageSize;
  return {
    users: filtered.slice(start, start + pageSize),
    stats,
    total: filtered.length,
  };
}

/** Аккаунт для админских операций: активный каталог или тень в корзине. */
async function findAccountLocation(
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

async function readCharacterSummary(
  filePath: string,
  fallbackId: string,
  status: AdminCharacterStatus,
  deletedAt: string | null,
  expiresAt: string | null,
): Promise<AdminCharacterSummary | null> {
  try {
    const stat = await fs.stat(filePath);
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as Record<
      string,
      unknown
    >;
    return {
      id:
        typeof raw.id === 'string' && raw.id
          ? raw.id
          : fallbackId.replace(/\.json$/, ''),
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : '—',
      status,
      systemId: resolveCharacterSystemId(raw as Record<string, string>) ?? null,
      gameSystem:
        typeof raw.gameSystem === 'string' ? raw.gameSystem : 'Unknown',
      sheet: raw,
      updatedAt: stat.mtime.toISOString(),
      deletedAt,
      expiresAt,
    };
  } catch {
    // Битый лист не должен ломать весь список — просто пропускаем.
    return null;
  }
}

/**
 * Листы пользователя для диалога «список чарлистов». `null` — профиля нет.
 * Отдаём только безопасную сводку: без backstory/notes и прочего содержимого.
 * Активные, архивные и удалённые листы помечаются статусом.
 */
export async function listCharactersForAdmin(
  uid: string,
): Promise<AdminCharacterSummary[] | null> {
  const location = await findAccountLocation(uid);
  if (!location) return null;

  const characters: AdminCharacterSummary[] = [];
  const activeDir = path.join(location.dir, 'characters');
  const archiveDir = path.join(location.dir, 'archive');
  const trashDir = path.join(location.dir, 'trash');

  /*
    Удалённый аккаунт целиком лежит в корзине: его листы ещё не потеряны, но
    восстановить их можно только вместе с аккаунтом. Поэтому для такого
    профиля все строки помечаются `trashed` и получают срок корзины аккаунта.
  */
  const accountDeleted = location.deleted;

  try {
    const files = (await fs.readdir(activeDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const summary = await readCharacterSummary(
        path.join(activeDir, file),
        file,
        accountDeleted ? 'trashed' : 'active',
        accountDeleted?.deletedAt ?? null,
        accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Каталога ещё нет — это нормально.
  }

  try {
    const files = (await fs.readdir(archiveDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const summary = await readCharacterSummary(
        path.join(archiveDir, file),
        file,
        'archived',
        accountDeleted?.deletedAt ?? null,
        accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Архива может не быть.
  }

  try {
    const files = (await fs.readdir(trashDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const id = file.replace(/\.json$/, '');
      const meta = await readTrashMeta(path.join(trashDir, `${id}.meta.json`));
      const summary = await readCharacterSummary(
        path.join(trashDir, file),
        file,
        'trashed',
        meta?.deletedAt ?? accountDeleted?.deletedAt ?? null,
        meta?.expiresAt ?? accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Корзины может не быть.
  }

  return characters.sort((a, b) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
  );
}

const invalid = (error: string): AdminActionResponse => ({
  success: false,
  error,
  reason: 'invalid_input',
});

export interface AdminCreateUserInput {
  username: string;
  password: string;
  displayName?: string;
  recoveryPhrase: string;
  role?: unknown;
  mustChangePassword?: unknown;
}

/**
 * Создание аккаунта администратором. Использует `registerUser`, чтобы не
 * дублировать политику пароля/фразы и запись индексов; роль и временный
 * пароль — единственные отличия от обычной регистрации.
 */
export async function createUserByAdmin(
  input: AdminCreateUserInput,
): Promise<AdminActionResponse> {
  const login = normalizeLogin(input.username);
  if (!login) return invalid('Username is required.');

  const role = input.role === undefined ? 'user' : input.role;
  if (!isUserRole(role)) return invalid('Unknown role.');

  const mustChangePassword = input.mustChangePassword !== false;

  const reservedLogin = await findReservedLogin(login);
  if (reservedLogin) {
    return {
      success: false,
      error: 'This login belongs to an account awaiting deletion.',
      reason: 'username_taken',
    };
  }

  const contactEmail = normalizeEmail(login);
  if (contactEmail) {
    const reservedEmail = await findReservedEmail(contactEmail);
    if (reservedEmail) {
      return {
        success: false,
        error: 'This email belongs to an account awaiting deletion.',
        reason: 'email_unavailable',
      };
    }
  }

  const result = await registerUser(
    login,
    input.password,
    input.displayName,
    input.recoveryPhrase,
    { role, mustChangePassword },
  );
  if (!result.success || !result.user) {
    const reason =
      result.reason === 'exists'
        ? ('username_taken' as const)
        : result.reason === 'invalid_phrase'
          ? ('invalid_input' as const)
          : ('invalid_input' as const);
    return { success: false, error: result.error, reason };
  }

  const stored = await readStoredUser(result.user.uid);
  if (!stored) {
    return {
      success: false,
      error: 'Failed to read the new user.',
      reason: 'failed',
    };
  }
  return { success: true, user: toSummary(stored, 0) };
}

/**
 * Правка полей пользователя администратором.
 *
 * `patch` приходит из JSON, поэтому каждое поле проверяется на тип. Пустой
 * `password` означает «не менять» (клиент не отправляет его без ввода), а
 * `role`/`isBlocked` — явные действия с проверкой инвариантов.
 */
export async function updateUserByAdmin(
  actorUid: string,
  targetUid: string,
  patch: AdminUserUpdatePatch,
): Promise<AdminActionResponse> {
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }
  if (!patch || typeof patch !== 'object') {
    return invalid('Nothing to update.');
  }

  try {
    // Флаг нужен снаружи лока: после записи профиля гасим сессии, уже не
    // держа файловый мьютекс.
    let passwordChanged = false;
    // Блокировка тоже снимает выданный код входа, а пишется код в другой файл:
    // делать это внутри лока нельзя (он не реентрантный).
    let blocked = false;
    const result = await withDataLock(
      async (): Promise<AdminActionResponse> => {
        const stored = await readStoredUser(targetUid);
        if (!stored) {
          return {
            success: false,
            error: 'User not found.',
            reason: 'not_found',
          };
        }

        const updated: StoredUser = { ...stored };
        let renamedFrom: string | null = null;
        let hasChanges = false;

        if (patch.displayName !== undefined) {
          if (
            typeof patch.displayName !== 'string' ||
            !patch.displayName.trim()
          ) {
            return invalid('Display name is required.');
          }
          updated.displayName = patch.displayName.trim();
          hasChanges = true;
        }

        if (patch.username !== undefined) {
          if (typeof patch.username !== 'string') {
            return invalid('Username is required.');
          }
          const login = normalizeLogin(patch.username);
          if (!login) return invalid('Username is required.');

          const oldLogin = normalizeLogin(stored.username);
          if (login !== oldLogin) {
            const owner = await resolveLogin(login);
            if (owner && owner !== targetUid) {
              return {
                success: false,
                error: 'This login is already taken.',
                reason: 'username_taken',
              } as AdminActionResponse;
            }
            const reserved = await findReservedLogin(login);
            if (reserved && reserved.uid !== targetUid) {
              return {
                success: false,
                error: 'This login belongs to an account awaiting deletion.',
                reason: 'username_taken',
              } as AdminActionResponse;
            }
            const nextEmail = normalizeEmail(login);
            if (nextEmail && (await isEmailReserved(nextEmail))) {
              return {
                success: false,
                error: 'This email belongs to an account awaiting deletion.',
                reason: 'email_unavailable',
              } as AdminActionResponse;
            }
            renamedFrom = oldLogin;
            updated.username = login;
            hasChanges = true;
          }
        }

        if (patch.password !== undefined) {
          if (typeof patch.password !== 'string') {
            return invalid('Password is required.');
          }
          const policyError = passwordPolicyError(patch.password);
          if (policyError) return invalid(policyError);
          updated.passwordHash = await hashPasswordAsync(patch.password);
          // Сброс пароля администратором отключает TOTP: иначе пользователь
          // без устройства не сможет войти даже с новым паролем.
          delete updated.totp;
          delete updated.totpBackupCodes;
          passwordChanged = true;
          hasChanges = true;
        }

        if (patch.mustChangePassword !== undefined) {
          if (typeof patch.mustChangePassword !== 'boolean') {
            return invalid('mustChangePassword must be a boolean.');
          }
          if (patch.mustChangePassword) updated.mustChangePassword = true;
          else delete updated.mustChangePassword;
          hasChanges = true;
        } else if (passwordChanged) {
          // Старое поведение для клиентов, которые не знают про флаг:
          // смена пароля снимает предупреждение. Админский UI присылает
          // явный true, когда пароль сгенерирован.
          delete updated.mustChangePassword;
        }

        if (patch.role !== undefined) {
          if (!isUserRole(patch.role)) {
            return invalid('Unknown role.');
          }
          // Снять с себя админа нельзя (в т.ч. переведя себя в tester).
          if (targetUid === actorUid && patch.role !== 'admin') {
            return {
              success: false,
              error: 'You cannot remove your own administrator role.',
              reason: 'self',
            } as AdminActionResponse;
          }
          if (
            patch.role !== 'admin' &&
            stored.role === 'admin' &&
            !(await hasOtherActiveAdmin(targetUid))
          ) {
            return {
              success: false,
              error: 'Cannot demote the last active administrator.',
              reason: 'last_admin',
            } as AdminActionResponse;
          }
          updated.role = patch.role;
          hasChanges = true;
        }

        if (patch.isBlocked !== undefined) {
          if (typeof patch.isBlocked !== 'boolean') {
            return invalid('Blocked must be a boolean.');
          }
          if (patch.isBlocked && targetUid === actorUid) {
            return {
              success: false,
              error: 'You cannot block your own account.',
              reason: 'self',
            } as AdminActionResponse;
          }
          if (
            patch.isBlocked &&
            stored.role === 'admin' &&
            !(await hasOtherActiveAdmin(targetUid))
          ) {
            return {
              success: false,
              error: 'Cannot block the last active administrator.',
              reason: 'last_admin',
            } as AdminActionResponse;
          }
          updated.isBlocked = patch.isBlocked;
          blocked = patch.isBlocked === true;
          if (patch.isBlocked) {
            updated.blockedAt = new Date().toISOString();
          } else {
            delete updated.blockedAt;
          }
          hasChanges = true;
        }

        if (!hasChanges) return invalid('Nothing to update.');

        updated.schemaVersion = USER_SCHEMA_VERSION;
        updated.updatedAt = new Date().toISOString();

        if (renamedFrom !== null) {
          // Админская смена логина подчиняется тем же правилам почты, что и
          // пользовательская, только без пароля цели.
          const mail = getMailRuntimeConfig();
          const emailIndex = await readEmailIndexForUpdate();
          const change = applyLoginChangeToContact({
            user: updated,
            oldLogin: renamedFrom,
            newLogin: updated.username,
            mailEnabled: mail.enabled,
            emailIndex,
            nowIso: updated.updatedAt,
          });
          if (change.kind === 'conflict') {
            return {
              success: false,
              error: 'This email is already in use.',
              reason: 'email_unavailable',
            } as AdminActionResponse;
          }
          if (change.kind === 'copied') await writeEmailIndex(emailIndex);
        }

        // user.json — источник истины; индекс правим после него.
        await writeStoredUser(targetUid, updated);

        if (renamedFrom !== null) {
          const index = await readLoginIndexForUpdate();
          delete index.logins[renamedFrom];
          index.logins[updated.username] = targetUid;
          try {
            await writeLoginIndex(index);
          } catch (error) {
            console.error(
              'Failed to update login index after admin rename:',
              error,
            );
            await rebuildLoginIndex();
          }
        }

        return {
          success: true,
          user: toSummary(
            updated,
            await countCharacterFiles(getCharactersDir(targetUid)),
          ),
        };
      },
    );

    /*
      Пароль сменил администратор или аккаунт заблокировали: выданный код
      входа больше не должен действовать. Пароль меняет привязку кода сам, но
      при блокировке пароль тот же — там нужен явный отзыв.
    */
    if (result.success && (passwordChanged || blocked)) {
      try {
        await revokeEmailOtpCode(targetUid);
      } catch (e) {
        console.error('Failed to revoke email OTP code:', e);
      }
    }

    // Пароль сменил администратор: все живые сессии пользователя гасим —
    // старый пароль больше не действует, значит и старые сессии не должны.
    if (result.success && passwordChanged) {
      try {
        await revokeAllSessionsForUser(targetUid);
      } catch (e) {
        console.error(
          'Failed to revoke sessions after admin password change:',
          e,
        );
      }
    }
    return result;
  } catch (error) {
    console.error('Admin user update failed:', error);
    return {
      success: false,
      error: 'Failed to update the user.',
      reason: 'failed',
    };
  }
}

/** Удалить чужой аккаунт вместе с листами и записью в индексе. */
export async function deleteUserByAdmin(
  actorUid: string,
  targetUid: string,
): Promise<AdminActionResponse> {
  if (targetUid === actorUid) {
    return {
      success: false,
      error: 'Use your profile settings to delete your own account.',
      reason: 'self',
    };
  }
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }

  try {
    const result = await withDataLock(
      async (): Promise<AdminActionResponse> => {
        const stored = await readStoredUser(targetUid);
        if (!stored) {
          return {
            success: false,
            error: 'User not found.',
            reason: 'not_found',
          } as AdminActionResponse;
        }
        if (
          stored.role === 'admin' &&
          !(await hasOtherActiveAdmin(targetUid))
        ) {
          return {
            success: false,
            error: 'Cannot delete the last active administrator.',
            reason: 'last_admin',
          } as AdminActionResponse;
        }

        const verifiedEmail = stored.contactEmailVerifiedAt
          ? normalizeEmail(stored.contactEmail)
          : null;

        // Сначала перемещаем каталог: если move упадёт, профиль и индексы
        // должны остаться нетронутыми.
        const moved = await moveAccountToTrash(targetUid);
        if (!moved) {
          return {
            success: false,
            error: 'Failed to move the account to trash.',
            reason: 'failed',
          };
        }

        // Столы не лежат в каталоге аккаунта: свои — в корзину, членство в
        // чужих — убрать. Каскад не отменяет уже состоявшееся удаление.
        try {
          await cascadeDeletedAccountParties(targetUid);
        } catch (error) {
          console.error(
            'Failed to cascade parties after admin account deletion:',
            error,
          );
        }

        // Пока каталог в корзине, адрес держит резерв, а не email-индекс.
        if (verifiedEmail) {
          try {
            const emailIndex = await readEmailIndexForUpdate();
            if (releaseEmailInIndex(emailIndex, verifiedEmail, targetUid)) {
              await writeEmailIndex(emailIndex);
            }
          } catch (error) {
            console.error(
              'Failed to release email index after admin delete:',
              error,
            );
          }
        }

        try {
          const index = await readLoginIndexForUpdate();
          for (const [login, owner] of Object.entries(index.logins)) {
            if (owner === targetUid) delete index.logins[login];
          }
          await writeLoginIndex(index);
        } catch (error) {
          console.error(
            'Failed to update login index after admin delete:',
            error,
          );
          await rebuildLoginIndex();
        }

        try {
          await addAccountReservation({
            uid: targetUid,
            login: normalizeLogin(stored.username),
            email: verifiedEmail,
            meta: moved.meta,
            trashEntry: path.basename(moved.dir),
          });
        } catch (error) {
          // Удаление уже состоялось; резерв — производный индекс, его
          // восстановит следующий rebuild. Логин не должен потеряться молча.
          console.error('Failed to reserve deleted account:', error);
        }

        resetWriteSeqGuard(targetUid);

        return { success: true } as AdminActionResponse;
      },
    );

    // Гостевые ссылки лежат в общем shares.json, а не в каталоге пользователя:
    // после rm -rf их нужно погасить отдельно и уже вне withDataLock.
    if (result.success) {
      try {
        await revokeSharesForUser(targetUid);
      } catch (error) {
        console.error(
          'Failed to revoke share links after admin delete:',
          error,
        );
      }
    }
    return result;
  } catch (error) {
    console.error('Admin user deletion failed:', error);
    return {
      success: false,
      error: 'Failed to delete the user.',
      reason: 'failed',
    };
  }
}

/**
 * Восстановить удалённый аккаунт из корзины. Резерв логина/email снимается
 * только после успешного возврата каталога и индексов.
 */
export async function restoreUserByAdmin(
  targetUid: string,
): Promise<AdminActionResponse> {
  if (!isUid(targetUid)) {
    return { success: false, error: 'User not found.', reason: 'not_found' };
  }

  try {
    return await withDataLock(async (): Promise<AdminActionResponse> => {
      const entry = (await listDeletedAccounts()).find(
        (item) => item.uid === targetUid,
      );
      if (!entry) {
        return {
          success: false,
          error: 'The deleted account was not found.',
          reason: 'not_found',
        };
      }
      if (isTrashExpired(entry.meta)) {
        return {
          success: false,
          error: 'The trash entry has expired.',
          reason: 'trash_expired',
        };
      }

      // Каталог уже существует — restore не должен перезаписывать данные.
      try {
        await fs.stat(getUserDir(targetUid));
        return {
          success: false,
          error: 'The account directory already exists.',
          reason: 'failed',
        };
      } catch {
        // Каталога нет — это ожидаемое состояние.
      }

      const login = normalizeLogin(entry.user.username);
      if (!login) {
        return {
          success: false,
          error: 'The deleted account has no valid login.',
          reason: 'failed',
        };
      }

      const owner = await resolveLogin(login);
      if (owner && owner !== targetUid) {
        return {
          success: false,
          error: 'This login is already taken.',
          reason: 'username_taken',
        };
      }
      const reservedLogin = await findReservedLogin(login);
      if (reservedLogin && reservedLogin.uid !== targetUid) {
        return {
          success: false,
          error: 'This login belongs to another trashed account.',
          reason: 'username_taken',
        };
      }

      const email = entry.user.contactEmailVerifiedAt
        ? normalizeEmail(entry.user.contactEmail)
        : null;
      if (email) {
        const emailOwner = await lookupEmailOwner(email);
        if (emailOwner && emailOwner !== targetUid) {
          return {
            success: false,
            error: 'This email is already in use.',
            reason: 'email_unavailable',
          };
        }
        const reservedEmail = await findReservedEmail(email);
        if (reservedEmail && reservedEmail.uid !== targetUid) {
          return {
            success: false,
            error: 'This email belongs to another trashed account.',
            reason: 'email_unavailable',
          };
        }
      }

      await moveFileOrDir(entry.dir, getUserDir(targetUid));
      await fs
        .unlink(path.join(getUserDir(targetUid), 'meta.json'))
        .catch(() => undefined);
      clearReadCache();

      try {
        const index = await readLoginIndexForUpdate();
        index.logins[login] = targetUid;
        await writeLoginIndex(index);
      } catch (error) {
        console.error(
          'Failed to restore login index after admin restore:',
          error,
        );
        await rebuildLoginIndex();
      }

      if (email) {
        try {
          const emailIndex = await readEmailIndexForUpdate();
          if (claimEmailInIndex(emailIndex, email, targetUid).ok) {
            await writeEmailIndex(emailIndex);
          }
        } catch (error) {
          console.error(
            'Failed to restore email index after admin restore:',
            error,
          );
        }
      }

      try {
        await removeAccountReservation(targetUid);
      } catch (error) {
        // Резерв проверяет наличие каталога, поэтому после перемещения он
        // уже не блокирует логин; ошибка записи не отменяет restore.
        console.error('Failed to remove account reservation:', error);
      }

      const restored = await readStoredUser(targetUid);
      if (!restored) {
        return {
          success: false,
          error: 'The account was restored but could not be read.',
          reason: 'failed',
        };
      }

      return {
        success: true,
        user: toSummary(
          restored,
          await countCharacterFiles(getCharactersDir(targetUid)),
        ),
      };
    });
  } catch (error) {
    console.error('Admin user restore failed:', error);
    return {
      success: false,
      error: 'Failed to restore the user.',
      reason: 'failed',
    };
  }
}

/** Есть ли активный админ кроме `excludeUid`. */
async function hasOtherActiveAdmin(excludeUid: string): Promise<boolean> {
  return (await scanUserRecords()).records.some(
    (record) =>
      record.uid !== excludeUid &&
      record.user.role === 'admin' &&
      !record.user.isBlocked,
  );
}
