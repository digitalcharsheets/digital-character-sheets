/** RU-словарь домена «transfer»: ключи/значения перенесены из монолита без изменений. */
export const ruTransfer = {
  'share.button': 'Ссылка для просмотра',
  'share.dialogTitle': 'Ссылка только для просмотра',
  'share.dialogDescription':
    'Любой, у кого есть ссылка, увидит лист без входа. Редактирование остаётся у вас.',
  'share.create': 'Создать ссылку',
  'share.regenerate': 'Перевыпустить ссылку',
  'share.revoke': 'Отозвать ссылку',
  'share.revokeConfirmTitle': 'Отозвать ссылку?',
  'share.revokeConfirmDesc':
    'Старый адрес сразу перестанет работать. Новую ссылку можно выпустить позже.',
  'share.regenerateConfirmTitle': 'Перевыпустить ссылку?',
  'share.regenerateConfirmDesc':
    'Текущий адрес сразу перестанет работать. Не забудьте скопировать новую ссылку.',
  'share.copy': 'Копировать ссылку',
  'share.copied': 'Ссылка скопирована',
  'share.copyFailed': 'Не удалось скопировать. Выделите ссылку вручную.',
  'share.statusActive': 'Активна',
  'share.statusInactive': 'Активной ссылки нет',
  'share.active': 'Ссылка активна.',
  'share.noActive': 'Активной ссылки пока нет.',
  'share.createdAt': 'Создана',
  'share.expiresAt': 'Истекает',
  'share.expiryLabel': 'Срок',
  'share.expires7': '7 дней',
  'share.expires30': '30 дней',
  'share.expires90': '90 дней',
  'share.expiresNever': 'До отзыва',
  'share.linkOnce':
    'Ссылка показывается один раз. Если потеряли — перевыпустите: старая перестанет работать.',
  'share.includeHistory': 'Показывать историю изменений',
  'share.includeHistoryHint':
    'Гость увидит старые значения разрешённых разделов, включая текст, которого уже нет в текущем листе.',
  'share.historyIncluded': 'История включена в эту ссылку.',
  'share.historyNotIncluded': 'История не включена в эту ссылку.',
  'share.sheetTab': 'Лист',
  'share.historyTab': 'История',
  'share.historyReadOnly':
    'Журнал изменений только для чтения. Это не бэкап, откатить лист нельзя.',
  'share.warning':
    'Сам лист по ссылке виден всегда. Ниже выберите дополнительные разделы, которые увидит гость; остальное вырезается до отрисовки страницы.',
  'share.readOnlyTitle': 'Просмотр по ссылке',
  'share.readOnlyHint':
    'Вы смотрите лист, которым поделились. Изменения не сохраняются.',
  'share.ownerName': 'Владелец листа',
  'share.invalidTitle': 'Ссылка недействительна',
  'share.invalidDesc':
    'Ссылка неизвестна, истекла или отозвана. Попросите владельца выпустить новую.',
  'share.loadError': 'Не удалось загрузить статус ссылки.',
  'share.createError': 'Не удалось создать ссылку.',
  'share.revokeError': 'Не удалось отозвать ссылку.',
  'share.expiryError': 'Выберите допустимый срок.',
  'share.permissionsTitle': 'Что увидит гость',
  'share.permissionsHint':
    'Базовый лист виден всегда. Отключите всё, что должно остаться личным: данные не попадут гостю вообще.',
  'share.permissionNotes': 'Заметки',
  'share.permissionNotesHint': 'Диалог «Заметки» и все дополнительные вкладки.',
  'share.permissionSheetNotes': 'Заметки на листе',
  'share.permissionSheetNotesHint':
    'Пометки внутри предметов, ресурсов, характеристик и других строк листа.',
  'share.permissionBackstory': 'Предыстория',
  'share.permissionBackstoryHint':
    'Текст предыстории и кнопка или раздел, который его открывает.',
  'share.permissionQuests': 'Журнал заданий',
  'share.permissionQuestsHint':
    'Журнал заданий только для чтения: цели, награды и заметки.',
  'share.savePermissions': 'Сохранить доступ',
  'share.permissionsSaved': 'Доступ обновлён.',
  'share.permissionsError': 'Выберите допустимые настройки доступа.',
  'share.updateError': 'Не удалось обновить настройки ссылки.',
  'share.notActiveError': 'Ссылка больше не активна. Выпустите новую.',
} satisfies Record<string, string>;
