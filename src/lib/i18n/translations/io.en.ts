/** EN-словарь домена «io»: ключи/значения перенесены из монолита без изменений. */
export const enIo = {
  'io.exportCharacters': 'Export List (.xlsx)',
  'io.exportSheet': 'Export Sheet (.xlsx)',
  'io.importSuccess': 'Characters successfully copied!',
  'io.failedToCreateCharacter': 'Failed to create character.',
  'io.importExport': 'Import/Export',
  'io.exportCharacter': 'Export Character',
  'io.chooseJsonFile': 'Choose or drop a JSON file',
  'io.chooseJsonFileHint':
    'Drop the file into this area or choose it. Only a file exported from Digital Character Sheets will import.',
  'io.selectedFile': 'Selected',
  'io.importCharacter': 'Import Character (JSON only)',
  'io.exportDesc':
    'Select the data sections you want to include in the JSON export.',
  'io.importDesc':
    'Upload a previously exported JSON file and choose what to merge.',
  'io.exportBasicInfo': 'Basic Info',
  'io.exportStats': 'Characteristics & Abilities',
  'io.exportCombat': 'Combat & Health',
  'io.exportEquipment': 'Equipment & Weapons',
  'io.exportInventory': 'Inventory & Currency',
  'io.exportSpells': 'Spells & Magic',
  'io.exportNarrative': 'Narrative & Traits',
  'io.exportProgression': 'Progression & Experience',
  'io.exportCompanions': 'Companions & Followers',
  'io.exportQuestLog': 'Quest Log',
  'io.exportHouseRules': 'House Rules',
  'io.downloadJson': 'Download JSON',
  'io.applyImport': 'Apply Import',
  'io.readyToMerge':
    "File loaded. Review selected sections above and click 'Apply Import' to merge.",
  'io.importDashboardDesc':
    'Upload a previously exported JSON file to create a new character.',
  'io.importSuccessDashboard': 'Character successfully created! Redirecting...',
  'io.importResultSummary':
    'Imported: {characters} characters, {tables} tables.',
  'io.importGmNotesWarning':
    'A backup file may contain GM notes and handouts — keep it secret.',
  'io.importWarningsTitle': 'Skipped or adjusted:',
  'io.importNothingCreated': 'No data was imported.',
  'io.importTooLarge':
    'The file is too large to import: 8 MiB per table, 20 MiB per backup.',
  'io.importWarningUnknownField':
    'Table #{table}: unknown field «{field}» was dropped.',
  'io.importWarningScenes':
    'Table #{table}: scenes are not imported until the display phase; the field was dropped.',
  'io.importWarningFolderIgnored':
    'Table #{table}: legacy folder «{folder}» of scene #{scene} was ignored — the file already defines chapters.',
  'io.importWarningCharacterCount':
    'Metadata says {declared} characters, the file has {actual}.',
  'io.importWarningTableCount':
    'Metadata says {declared} tables, the file has {actual}.',
  'io.importWarningModuleForbidden':
    'Character #{index} ({name}): the edition is unavailable for your role; the sheet was skipped.',
  'io.importWarningModuleDisabled':
    'Character #{index} ({name}): the edition is disabled by the administrator; the sheet was skipped.',
  'io.importWarningCharacterInvalid':
    'Character #{index} ({name}): invalid or unsupported data; the sheet was skipped.',
  'io.importWarningQuota':
    'Character #{index} ({name}): sheet quota exceeded; character import stopped.',
  'io.importWarningStorage':
    'Character #{index} ({name}): storage error; the sheet was not saved.',
  'io.importWarningTableInvalid':
    'Table "{name}" was not created: unknown system.',
  'io.importWarningTableModuleForbidden':
    'Table "{name}" was not created: the system is not available for your role.',
  'io.importWarningTableModuleDisabled':
    'Table "{name}" was not created: the game is disabled by the administrator.',
  'io.importWarningTableCreate':
    'Table «{name}» was not created (limit or storage error).',
  'io.importWarningGrantsRestore': 'Table «{name}»: grants were not restored.',
  'io.importWarningGrantsUnresolved':
    'Table «{name}»: {count} grant(s) not restored — their sheets are not in this import.',
  'io.importWarningNote': 'Table «{name}»: note «{title}» was not restored.',
  'io.importWarningShared':
    'Table «{name}»: handout «{title}» was not restored.',
  'io.importWarningSharedVisibility':
    'Table «{name}»: handout «{title}» was limited to certain players; restored visible to all.',
  'io.importWarningJournal':
    'Table «{name}»: session «{title}» was not restored.',
  'io.importWarningArchivedRestored':
    'Sheet "{name}" was restored from the archive as an active sheet.',
  'io.importWarningScene': 'Table «{table}»: scene «{scene}» was not restored.',
  'io.importWarningChapter':
    'Table «{table}»: chapter «{title}» was not restored; its scenes have no chapter.',
  'io.importWarningLocation':
    'Table «{table}»: location «{title}» was not restored; its scenes were restored outside the location.',
  'io.importWarningLocationScene':
    'Table «{table}»: scene «{scene}» does not fit location «{location}» (grid, background or position conflict); restored outside the location.',
  'io.importWarningScenePlace':
    'Table «{table}»: scene «{scene}» was restored without a chapter or location.',
  'io.importWarningPortal':
    'Table «{table}»: portals of scene «{scene}» were not restored.',
  'io.importWarningArchive':
    'Table «{name}»: the archived state was not restored.',
  'io.importWarningCopy':
    'Import always creates new copies: importing the same file again adds another set.',
  'io.exportJSON': 'Export JSON File',
  'io.importErrorBadFormat':
    'Unrecognized file: expected a Digital Character Sheets export.',
  'io.importErrorNoMetadata':
    'Unrecognized file: metadata is missing. Re-export it with the current app version.',
  'io.importErrorForeignFormat':
    'Unrecognized file format. Only dcs-export files are supported.',
  'io.importErrorForeignApp':
    'The file was created by another application; import cancelled.',
  'io.importErrorLegacyApp':
    'This file was created by an older version of Digital Character Sheets; importing such files is not supported. Re-export your data with the current app version.',
  'io.importErrorNoVersion': 'The file does not specify a format version.',
  'io.importErrorUnsupportedVersion':
    'Unsupported format version: only 5.x files can be imported. Re-export your data with the current app version.',
  'io.importErrorNoKind':
    'The file does not specify the export kind (character, table or backup).',
  'io.importErrorMissingCharacter':
    'The export is marked as a character but contains no character.',
  'io.importErrorMissingCharacters':
    'The export is marked as a backup but contains no characters.',
  'io.importErrorMissingTable':
    'The export is marked as a table but contains no table.',
  'io.importErrorInvalidTable': 'The table data is invalid or incomplete.',
  'io.importErrorEmpty': 'The file contains no characters or tables.',
  'io.importErrorInvalidCharacter':
    'The character data is invalid or incomplete.',
  'io.importErrorBadJson':
    'Failed to parse the JSON file. Make sure it is a valid backup.',
  'io.exportFailed': 'Export failed.',
  'io.backupFailed':
    'Could not create the backup. The file was not downloaded — try again.',
  'io.unknownError': 'Unknown error',
  'io.importedCharacterName': 'Imported Character',
  'io.backupInCharacterImport':
    'The file contains {count} characters — it is a backup. Import it via Import on the dashboard.',
  'io.noCharacterData': 'The file contains no character data.',
  'io.gameSystemMismatch':
    'Game system mismatch: the file is for {file}, the current character is {current}.',
  'io.excel.exportTitle': 'Digital Character Sheets — Character Export',
  'io.excel.app': 'App',
  'io.excel.format': 'Format',
  'io.excel.formatVersion': 'Format version',
  'io.excel.kind': 'Kind',
  'io.excel.exportDate': 'Export date',
  'io.excel.characterId': 'Character ID',
  'io.excel.character': 'Character',
  'io.excel.gameSystem': 'Game system',
  'io.excel.none': 'None',
  'io.excel.yes': 'Yes',
  'io.excel.no': 'No',
} satisfies Record<string, string>;
