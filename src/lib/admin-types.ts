import type { UserRole } from './user-role';

/**
 * ─── LANDMARK: ADMIN API CONTRACTS ─────────────────────────────────────────
 * Общие типы ответов /api/admin/*. Вынесены отдельно, чтобы клиентская
 * страница /admin импортировала только типы и в её бандл не попадал
 * серверный код (fs, data-dir, локи).
 */

export type AdminUserStatus = 'active' | 'blocked' | 'deleted';

export interface AdminUserSummary {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  isBlocked: boolean;
  /** Состояние строки: удалённый аккаунт важнее блокировки. */
  status: AdminUserStatus;
  createdAt: string | null;
  updatedAt: string | null;
  lastLoginAt: string | null;
  /** Момент удаления; `null` — аккаунт активен или заблокирован. */
  deletedAt: string | null;
  /** Срок корзины; после него restore невозможен. */
  expiresAt: string | null;
  /** Сколько листов персонажей лежит в `users/<uid>/characters`. */
  characterCount: number;
  hasRecoveryPhrase: boolean;
  mustChangePassword: boolean;
  /** Почтовый контакт и состояние; вход по нему не выполняется. */
  contactEmail: string | null;
  contactEmailVerifiedAt: string | null;
  contactEmailStatus: 'ok' | 'bounced' | null;
  pendingContactEmail: string | null;
}

export interface AdminUsersStats {
  totalUsers: number;
  admins: number;
  blocked: number;
  /** Аккаунты в корзине; в `totalUsers` не входят. */
  deletedUsers: number;
  totalCharacters: number;
}

export interface AdminUsersResponse {
  success: boolean;
  users: AdminUserSummary[];
  stats: AdminUsersStats;
  /** Сколько строк после фильтров (для пагинации). */
  total?: number;
  page?: number;
  pageSize?: number;
  error?: string;
}

export type AdminCharacterStatus = 'active' | 'archived' | 'trashed';

export interface AdminCharacterSummary {
  id: string;
  name: string;
  status: AdminCharacterStatus;
  /** Машинный id редакции (null — плагин не установлен). */
  systemId: string | null;
  gameSystem: string;
  /**
   * Лист как есть. Ядро не читает его поля: подпись строки собирает плагин
   * слотом `CardSummary`, поэтому админка не знает ни `level`, ни `rank`.
   */
  sheet: Record<string, unknown>;
  /** Время изменения файла листа (в самих листах нет общего updatedAt). */
  updatedAt: string | null;
  /** Момент удаления в корзину; `null` для активных и архивных. */
  deletedAt: string | null;
  /** Срок корзины; `null` для активных и архивных. */
  expiresAt: string | null;
}

export interface AdminCharactersResponse {
  success: boolean;
  uid: string;
  characters: AdminCharacterSummary[];
}

export interface AdminUserUpdatePatch {
  displayName?: unknown;
  username?: unknown;
  password?: unknown;
  role?: unknown;
  isBlocked?: unknown;
  /** Для нового пароля: попросить сменить его при следующем входе. */
  mustChangePassword?: unknown;
}

export type AdminActionReason =
  | 'invalid_input'
  | 'not_found'
  | 'username_taken'
  | 'email_unavailable'
  | 'last_admin'
  | 'self'
  | 'trash_expired'
  | 'failed';

export interface AdminActionResponse {
  success: boolean;
  user?: AdminUserSummary;
  error?: string;
  reason?: AdminActionReason;
}

export interface AdminOverview {
  stats: AdminUsersStats;
  activity: {
    logins24h: number;
    logins7d: number;
    sessionsActive: number;
    sessionsLastHour: number;
    uniqueUsersLastHour: number;
  };
  server: {
    uptimeSeconds: number;
    load1: number;
    load5: number;
    load15: number;
    cpuCount: number;
    memoryRss: number;
    heapUsed: number;
    diskTotal: number;
    diskFree: number;
  };
}

export interface AdminStatsResponse extends AdminOverview {
  success: boolean;
}
