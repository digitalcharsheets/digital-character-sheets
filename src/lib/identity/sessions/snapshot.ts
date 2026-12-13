import type { LocalUser } from '../../local-storage';
import { getMailRuntimeConfig } from '../../mail/config';
import { normalizeUserRole } from '../../user-role';
import type { StoredUser } from '../../user-schema';

/**
 * Снимок профиля для клиента и сессии.
 *
 * `toLocalUser` — единственное место, где решается, какие поля профиля видит
 * UI. Снимок собирают вход, второй фактор, восстановление и
 * GET /api/auth/session, поэтому он не принадлежит ни одному из сценариев.
 */

/**
 * Публичный снимок профиля для UI. `role`/`isBlocked` нужны клиенту, чтобы
 * показать пункт «Админка» и предупреждение о сгенерированном пароле, но
 * никаких прав они не дают: сервер каждый раз проверяет роль сам.
 */
export function toLocalUser(user: StoredUser): LocalUser {
  const mail = getMailRuntimeConfig();
  return {
    uid: user.uid,
    username: user.username,
    displayName: user.displayName,
    hasRecoveryPhrase: !!user.recoveryPhrase,
    role: normalizeUserRole(user.role),
    isBlocked: !!user.isBlocked,
    mustChangePassword: !!user.mustChangePassword,
    totpEnabled: !!user.totp?.enabledAt,
    emailOtpEnabled: !!user.emailOtpEnabled,
    language: user.language,
    contactEmail: user.contactEmail,
    contactEmailVerifiedAt: user.contactEmailVerifiedAt,
    contactEmailStatus: user.contactEmailStatus,
    ...(mail.enabled && user.pendingContactEmail
      ? { pendingContactEmail: user.pendingContactEmail }
      : {}),
    mailEnabled: mail.enabled,
    mailAvailable: mail.available,
  };
}
