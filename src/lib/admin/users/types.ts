import type {
  AdminUsersStats,
  AdminUserStatus,
  AdminUserSummary,
} from '../../admin-types';
import type { UserRole } from '../../user-role';

/**
 * Контракт списка пользователей. Вынесен из `list.ts`, потому что его
 * одновременно читают фильтры, пагинация и API-роут: без отдельного файла
 * пришлось бы импортировать типы из реализации и получить цикл.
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
