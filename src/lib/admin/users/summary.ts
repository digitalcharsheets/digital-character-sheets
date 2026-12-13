import type { AdminUserStatus, AdminUserSummary } from '../../admin-types';
import { normalizeUserRole } from '../../user-role';
import type { StoredUser } from '../../user-schema';

/**
 * Сводка профиля для админского API. Это единственное место, где StoredUser
 * превращается в DTO: хеш пароля, TOTP и прочие секреты остаются в профиле
 * и никогда не попадают в ответ, даже если поле добавят в схему.
 */

function statusOf(user: StoredUser, deleted: boolean): AdminUserStatus {
  if (deleted) return 'deleted';
  return user.isBlocked ? 'blocked' : 'active';
}

export function toSummary(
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
