/**
 * ─── LANDMARK: STORAGE / SERVER ENTRY ───────────────────────────────────────
 * Серверный вход системы storage: пути в data-dir, атомарная запись JSON,
 * локи, кэш чтения и проверка путей.
 *
 * Система нижняя: она не импортирует другие системы (`mayDependOn: []`), а все
 * остальные импортируют её. Правила и раскладка — `docs/storage.md`.
 *
 * Клиентский код сюда не ходит: `node:fs` и `node:path` утащили бы половину
 * сервера в бандл. Для идентификаторов и чистых хелперов есть
 * `@/lib/storage/shared`, для клиентского сохранения — `@/lib/storage/client`.
 */

export {
  getAccountReservationsFile,
  getAccountTrashDir,
  getArchiveDir,
  getArchiveFile,
  getCharactersDir,
  getDataDir,
  getDataLockDir,
  getEmailIndexFile,
  getEmailOtpFile,
  getEmailTokensFile,
  getGameCatalogFile,
  getHistoryDir,
  getHistoryFile,
  getIndexDir,
  getLoginIndexFile,
  getMailDir,
  getMailEventsFile,
  getMailFailedDir,
  getMailKeysDir,
  getMailOutboxDir,
  getMailPreviewDir,
  getMailSendingDir,
  getMailSentDir,
  getMailStateFile,
  getPartiesDir,
  getPartyDir,
  getPartyFile,
  getPartyInvitesFile,
  getPartyJournalFile,
  getPartyNotesFile,
  getPartySceneFile,
  getPartyScenesDir,
  getPartySharedFile,
  getPartyTrashDir,
  getQuarantineDir,
  getQuarantineReportFile,
  getRateLimitStateFile,
  getRecoveryTokensFile,
  getSecurityDir,
  getSessionSecretFile,
  getSessionsFile,
  getSettingsDir,
  getSharesFile,
  getStateDir,
  getTotpKeyFile,
  getTrashDir,
  getTrashFile,
  getTrashMetaFile,
  getTwoFactorChallengesFile,
  getUserDir,
  getUserFile,
  getUsersDir,
} from './data-dir';

export {
  writeJsonAtomic,
  type AtomicWriteOptions,
  type WriteJsonAtomicOptions,
} from './fs-atomic';

export { writeTextAtomic, type WriteTextAtomicOptions } from './text-atomic';

export { withDataLock, withSheetLock } from './data-lock';

export {
  clearReadCache,
  invalidateCachedFile,
  readCacheStats,
  readJsonThroughCache,
  readThroughCache,
} from './read-cache';

export {
  InstanceLockError,
  holdInstanceLock,
  type InstanceLockHandle,
  type InstanceLockInfo,
} from './instance-lock';

export { BACKUP_POLICY, type BackupPolicyEntry } from './backup-policy';

export {
  MAX_SAFE_ID_LENGTH,
  isSafeId,
  resolveCharacterFile,
  resolveInside,
} from './path-safety';
