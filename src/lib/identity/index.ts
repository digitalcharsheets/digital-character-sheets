/**
 * ─── LANDMARK: USER IDENTITY / AUTH ─────────────────────────────────────────
 * Личность пользователя — неизменяемый `uid` (UUID), который живёт в
 * `users/<uid>/user.json`. Логин (`username`) — изменяемый атрибут и ключ
 * индекса `index/logins.json`.
 *
 * Поэтому:
 *   • смена логина НЕ переносит каталог и не трогает листы — меняются две
 *     строки (user.json и запись в индексе);
 *   • регистрация идёт под файловым локом, чтобы два одновременных входа с
 *     одним логином не создали два аккаунта;
 *   • вход не зависит от формата логина: `Hero@Example.com` и
 *     `  hero@example.com ` — один и тот же ключ.
 *
 * Пароль хранится как scrypt-хэш с солью и версией формата
 * (`security/password.ts`); legacy sha256 читается один раз и перехэшируется
 * при входе (`needsRehash`).
 */

/**
 * Публичный вход системы личности.
 *
 * Сценарии разложены по каталогам (`login`, `recovery`, `sessions`,
 * `second-factor`, `account`), но снаружи это один модуль: потребители берут
 * всё из этого входа, а `server-auth` больше не существует.
 * Имена, которые не были публичными (например, помощники записи профиля),
 * остаются во внутренних модулях и отсюда не выходят.
 */

/**
 * Хэш пароля живёт в `security/password.ts` (scrypt + соль); реэкспорт нужен,
 * чтобы админка и служебные скрипты не тянули приватный путь модуля.
 */
export { hashPassword } from '../security/password';

// Резервы логина/адреса после удаления — часть жизненного цикла аккаунта,
// поэтому админка и регистрация берут их из входа, а не по пути файла.
export * from '../account-reservations';
export type { StoredUser } from '../user-schema';

export { deleteOwnAccount } from './account/delete-route';
export {
  deleteUserAccount,
  type DeleteAccountResult,
} from './account/deletion';
export {
  updateUserCharacterOrder,
  updateUserLanguage,
} from './account/preferences';
export {
  getStoredUser,
  updateUserProfile,
  userExists,
  type UpdateProfileOptions,
  type UpdateProfileResult,
} from './account/profile';
export {
  createServiceAdmin,
  type CreateServiceAdminResult,
} from './account/service-admin';
export { registerUser, type RegisterUserOptions } from './login/register';
export {
  accountExists,
  authenticateUser,
  type AuthenticateOptions,
} from './login/sign-in';
export {
  hashLegacyRecoveryPhrases,
  type HashLegacyPhrasesReport,
} from './recovery/migrate';
export {
  changeRecoveryPhrase,
  setRecoveryPhrase,
  type ChangeRecoveryPhraseReason,
  type ChangeRecoveryPhraseResult,
} from './recovery/phrase';
export {
  resetCredentialsWithToken,
  type ResetWithTokenReason,
  type ResetWithTokenResult,
} from './recovery/reset';
export {
  verifyRecovery,
  type RecoveryFailureReason,
  type VerifyRecoveryResult,
} from './recovery/verify';
export {
  verifySecondFactor,
  type SecondFactorVerifyResult,
} from './second-factor/verify';
export { toLocalUser } from './sessions/snapshot';
