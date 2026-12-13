import type { AdminUserStatus, AdminUserSummary } from '../../admin-types';
import type { AdminUsersQuery, AdminUsersSort } from './types';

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

export function normalizePageSize(value: unknown): number {
  const size = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(size)
    ? size
    : DEFAULT_PAGE_SIZE;
}

export function filterUsers(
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

export function sortUsers(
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
