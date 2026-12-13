import type { AdminUsersStats, AdminUserSummary } from '../../admin-types';

/**
 * Счётчики для шапки списка. `deletedUsers` приходит из корзины отдельно и
 * в `totalUsers` не входит: удалённые профили не должны раздувать число
 * активных, но оператору нужно видеть их объём. Поэтому все остальные
 * счётчики считаются только по строкам, у которых статус не `deleted`.
 */
export function computeStats(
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
