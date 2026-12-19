/**
 * Reason-коды ошибок импорта и их i18n-ключи. Отдельный лёгкий модуль, чтобы
 * клиентские диалоги не тянули парсер экспорта с реестром игр.
 */

export type ExportParseErrorReason =
  | 'bad_format'
  | 'no_metadata'
  | 'foreign_format'
  | 'foreign_app'
  | 'legacy_app'
  | 'no_version'
  | 'unsupported_version'
  | 'no_kind'
  | 'missing_character'
  | 'missing_characters'
  | 'missing_table'
  | 'invalid_table'
  | 'empty'
  | 'invalid_character'
  | 'bad_json';

/** Reason-код ошибки импорта → i18n-ключ для UI (см. io.importError*). */
export const IMPORT_ERROR_I18N_KEYS: Record<ExportParseErrorReason, string> = {
  bad_format: 'io.importErrorBadFormat',
  no_metadata: 'io.importErrorNoMetadata',
  foreign_format: 'io.importErrorForeignFormat',
  foreign_app: 'io.importErrorForeignApp',
  legacy_app: 'io.importErrorLegacyApp',
  no_version: 'io.importErrorNoVersion',
  unsupported_version: 'io.importErrorUnsupportedVersion',
  no_kind: 'io.importErrorNoKind',
  missing_character: 'io.importErrorMissingCharacter',
  missing_characters: 'io.importErrorMissingCharacters',
  missing_table: 'io.importErrorMissingTable',
  invalid_table: 'io.importErrorInvalidTable',
  empty: 'io.importErrorEmpty',
  invalid_character: 'io.importErrorInvalidCharacter',
  bad_json: 'io.importErrorBadJson',
};
