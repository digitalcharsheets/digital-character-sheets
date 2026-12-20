import path from 'path';

import { countCharacterFiles } from '@/lib/characters';
import { getCharactersDir } from '@/lib/storage';

import { scanUserRecords } from '../../user-schema';
import { listDeletedAccounts } from '../internal';
import { computeStats } from '../stats';
import { filterUsers, normalizePageSize, sortUsers } from './filters';
import { toSummary } from './summary';
import type { AdminUsersList, AdminUsersQuery } from './types';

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
