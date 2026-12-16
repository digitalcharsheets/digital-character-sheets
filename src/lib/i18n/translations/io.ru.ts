/** RU-словарь домена «io»: ключи/значения перенесены из монолита без изменений. */
export const ruIo = {
  'io.exportCharacters': 'Экспорт списка (.xlsx)',
  'io.exportSheet': 'Экспорт листа (.xlsx)',
  'io.importSuccess': 'Персонажи успешно скопированы!',
  'io.failedToCreateCharacter': 'Не удалось создать персонажа.',
  'io.importExport': 'Импорт/Экспорт',
  'io.exportCharacter': 'Экспорт персонажа',
  'io.chooseJsonFile': 'Выбрать или перетащить JSON-файл',
  'io.chooseJsonFileHint':
    'Перетащите файл в эту область или выберите его. Подходит только экспорт Digital Character Sheets.',
  'io.selectedFile': 'Выбран',
  'io.importCharacter': 'Импорт персонажа (только JSON)',
  'io.exportDesc':
    'Выберите разделы данных, которые вы хотите включить в JSON-экспорт.',
  'io.importDesc':
    'Загрузите ранее экспортированный JSON-файл и выберите, что объединить.',
  'io.exportBasicInfo': 'Основная информация',
  'io.exportStats': 'Характеристики и способности',
  'io.exportCombat': 'Бой и здоровье',
  'io.exportEquipment': 'Снаряжение и оружие',
  'io.exportInventory': 'Инвентарь и валюта',
  'io.exportSpells': 'Заклинания и магия',
  'io.exportNarrative': 'История и черты',
  'io.exportProgression': 'Прогресс и опыт',
  'io.exportCompanions': 'Спутники и последователи',
  'io.exportQuestLog': 'Журнал заданий',
  'io.exportHouseRules': 'Домашние правила',
  'io.downloadJson': 'Скачать JSON',
  'io.applyImport': 'Применить импорт',
  'io.readyToMerge':
    "Файл загружен. Проверьте выбранные разделы выше и нажмите 'Применить импорт' для объединения.",
  'io.importDashboardDesc':
    'Загрузите ранее экспортированный JSON-файл, чтобы создать нового персонажа.',
  'io.importSuccessDashboard': 'Персонаж успешно создан! Перенаправление...',
  'io.importResultSummary':
    'Импортировано: персонажей — {characters}, столов — {tables}.',
  'io.importGmNotesWarning':
    'Файл бэкапа может содержать заметки мастера и раздатки — храните его как секрет.',
  'io.importWarningsTitle': 'Пропущено или изменено:',
  'io.importNothingCreated': 'Данные не импортированы.',
  'io.importTooLarge':
    'Файл слишком большой для импорта: 8 MiB на стол, 20 MiB на бэкап.',
  'io.importWarningUnknownField':
    'Стол #{table}: неизвестное поле «{field}» отброшено.',
  'io.importWarningScenes':
    'Стол #{table}: сцены не импортируются до фазы показа, поле отброшено.',
  'io.importWarningFolderIgnored':
    'Стол #{table}: папка «{folder}» сцены #{scene} из прежней версии отброшена — в файле уже есть главы.',
  'io.importWarningCharacterCount':
    'В metadata указано {declared} персонажей, в файле {actual}.',
  'io.importWarningTableCount':
    'В metadata указано {declared} столов, в файле {actual}.',
  'io.importWarningModuleForbidden':
    'Персонаж #{index} ({name}): редакция недоступна вашей роли, лист пропущен.',
  'io.importWarningModuleDisabled':
    'Персонаж #{index} ({name}): редакция отключена администратором, лист пропущен.',
  'io.importWarningCharacterInvalid':
    'Персонаж #{index} ({name}): данные некорректны или не поддерживаются, лист пропущен.',
  'io.importWarningQuota':
    'Персонаж #{index} ({name}): превышена квота листов, импорт листов остановлен.',
  'io.importWarningStorage':
    'Персонаж #{index} ({name}): ошибка хранилища, лист не сохранён.',
  'io.importWarningTableInvalid':
    'Стол «{name}» не создан: неизвестная редакция.',
  'io.importWarningTableModuleForbidden':
    'Стол «{name}» не создан: редакция недоступна вашей роли.',
  'io.importWarningTableModuleDisabled':
    'Стол «{name}» не создан: игра отключена администратором.',
  'io.importWarningTableCreate':
    'Стол «{name}» не создан (лимит или ошибка хранилища).',
  'io.importWarningGrantsRestore': 'Стол «{name}»: гранты не восстановлены.',
  'io.importWarningGrantsUnresolved':
    'Стол «{name}»: {count} грант(ов) не восстановлено — листов из файла нет в этом импорте.',
  'io.importWarningNote': 'Стол «{name}»: заметка «{title}» не восстановлена.',
  'io.importWarningShared':
    'Стол «{name}»: раздатка «{title}» не восстановлена.',
  'io.importWarningSharedVisibility':
    'Стол «{name}»: раздатка «{title}» была ограничена списком игроков — восстановлена видимой всем.',
  'io.importWarningJournal':
    'Стол «{name}»: сессия «{title}» не восстановлена.',
  'io.importWarningArchive': 'Стол «{name}»: архивный статус не восстановлен.',
  'io.importWarningArchivedRestored':
    'Лист «{name}» восстановлен из архива как активный.',
  'io.importWarningScene': 'Стол «{table}»: сцена «{scene}» не восстановлена.',
  'io.importWarningChapter':
    'Стол «{table}»: глава «{title}» не восстановлена, её сцены остались без главы.',
  'io.importWarningLocation':
    'Стол «{table}»: локация «{title}» не восстановлена, её сцены восстановлены вне локации.',
  'io.importWarningLocationScene':
    'Стол «{table}»: сцена «{scene}» не подходит локации «{location}» (сетка, фон или позиция); восстановлена вне локации.',
  'io.importWarningScenePlace':
    'Стол «{table}»: сцена «{scene}» восстановлена без главы и локации.',
  'io.importWarningPortal':
    'Стол «{table}»: переходы сцены «{scene}» не восстановлены.',
  'io.importWarningCopy':
    'Импорт всегда создаёт новые копии: повторный импорт того же файла добавит ещё один набор.',
  'io.exportJSON': 'Выгрузить JSON-файл',
  'io.importErrorBadFormat':
    'Неизвестный файл: ожидался экспорт Digital Character Sheets.',
  'io.importErrorNoMetadata':
    'Неизвестный файл: нет metadata. Переэкспортируйте файл текущей версией приложения.',
  'io.importErrorForeignFormat':
    'Неизвестный формат файла: поддерживаются только файлы dcs-export.',
  'io.importErrorForeignApp': 'Файл создан другим приложением, импорт отменён.',
  'io.importErrorLegacyApp':
    'Файл создан прежней версией Digital Character Sheets; импорт таких файлов не поддерживается. Переэкспортируйте данные текущей версией приложения.',
  'io.importErrorNoVersion': 'В файле не указана версия формата.',
  'io.importErrorUnsupportedVersion':
    'Неподдерживаемая версия формата: импортируются только файлы 5.x. Переэкспортируйте данные текущей версией приложения.',
  'io.importErrorNoKind':
    'В файле не указан тип экспорта (персонаж, стол или бэкап).',
  'io.importErrorMissingCharacter':
    'Экспорт помечен как персонаж, но данных персонажа в нём нет.',
  'io.importErrorMissingCharacters':
    'Экспорт помечен как бэкап, но персонажей в нём нет.',
  'io.importErrorMissingTable':
    'Экспорт помечен как стол, но данных стола в нём нет.',
  'io.importErrorInvalidTable': 'Данные стола некорректны или неполны.',
  'io.importErrorEmpty': 'Файл не содержит ни персонажей, ни столов.',
  'io.importErrorInvalidCharacter': 'Данные персонажа некорректны или неполны.',
  'io.importErrorBadJson':
    'Не удалось разобрать JSON. Убедитесь, что это валидный бэкап.',
  'io.exportFailed': 'Не удалось выполнить экспорт.',
  'io.backupFailed':
    'Не удалось создать резервную копию. Файл не скачан — попробуйте ещё раз.',
  'io.unknownError': 'Неизвестная ошибка',
  'io.importedCharacterName': 'Импортированный персонаж',
  'io.backupInCharacterImport':
    'Файл содержит {count} персонажей — это бэкап. Импортируйте его через «Import» на дашборде.',
  'io.noCharacterData': 'В файле нет данных персонажа.',
  'io.gameSystemMismatch':
    'Несовпадение игровой системы: файл для {file}, текущий персонаж — {current}.',
  'io.excel.exportTitle': 'Digital Character Sheets — экспорт персонажа',
  'io.excel.app': 'Приложение',
  'io.excel.format': 'Формат',
  'io.excel.formatVersion': 'Версия формата',
  'io.excel.kind': 'Тип',
  'io.excel.exportDate': 'Дата выгрузки',
  'io.excel.characterId': 'ID персонажа',
  'io.excel.character': 'Персонаж',
  'io.excel.gameSystem': 'Игровая система',
  'io.excel.none': 'Нет',
  'io.excel.yes': 'Да',
  'io.excel.no': 'Нет',
} satisfies Record<string, string>;
