import type { ImportWarningCode } from '@/lib/transfer';

/**
 * Коды предупреждений импорта → ключи словаря. Сервер отдаёт только код и
 * параметры (без текста), поэтому en-интерфейс не показывает русские строки.
 * Тип Record по объединению кодов заставляет добавить ключ для каждого нового
 * кода — компилятор ловит забытый перевод.
 */
export const IMPORT_WARNING_I18N_KEYS: Record<ImportWarningCode, string> = {
  unknown_field: 'io.importWarningUnknownField',
  folder_ignored: 'io.importWarningFolderIgnored',
  scenes_unsupported: 'io.importWarningScenes',
  character_count_mismatch: 'io.importWarningCharacterCount',
  table_count_mismatch: 'io.importWarningTableCount',
  character_module_forbidden: 'io.importWarningModuleForbidden',
  character_module_disabled: 'io.importWarningModuleDisabled',
  character_invalid: 'io.importWarningCharacterInvalid',
  character_quota: 'io.importWarningQuota',
  character_storage: 'io.importWarningStorage',
  table_invalid: 'io.importWarningTableInvalid',
  table_module_forbidden: 'io.importWarningTableModuleForbidden',
  table_module_disabled: 'io.importWarningTableModuleDisabled',
  table_create_failed: 'io.importWarningTableCreate',
  grants_restore_failed: 'io.importWarningGrantsRestore',
  grants_unresolved: 'io.importWarningGrantsUnresolved',
  note_restore_failed: 'io.importWarningNote',
  shared_restore_failed: 'io.importWarningShared',
  shared_visibility_reset: 'io.importWarningSharedVisibility',
  journal_restore_failed: 'io.importWarningJournal',
  archive_restore_failed: 'io.importWarningArchive',
  scene_restore_failed: 'io.importWarningScene',
  chapter_restore_failed: 'io.importWarningChapter',
  location_restore_failed: 'io.importWarningLocation',
  location_scene_skipped: 'io.importWarningLocationScene',
  scene_place_failed: 'io.importWarningScenePlace',
  portal_restore_failed: 'io.importWarningPortal',
  archived_restored: 'io.importWarningArchivedRestored',
  copy_on_repeat: 'io.importWarningCopy',
};
