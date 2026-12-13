/** RU-словарь домена «settings»: ключи/значения перенесены из монолита без изменений. */
export const ruSettings = {
  'settings.addRecoveryPhrase': 'Добавить фразу восстановления',
  'settings.title': 'Настройки',
  'settings.profileSettingsDesc': 'Профиль, безопасность и внешний вид.',
  'settings.profileSettings': 'Настройки профиля',
  'settings.tabAccount': 'Аккаунт',
  'settings.tabSecurity': 'Вход и защита',
  'settings.tabInterface': 'Интерфейс',
  'settings.tabDanger': 'Опасная зона',
  'settings.accessLockedTitle': 'Доступ заблокирован',
  'settings.accessLockedDesc':
    'Подтвердите личность один раз, чтобы менять почту, пароль, 2FA и логин 10 минут.',
  'settings.accessLockedAction': 'Подтвердить личность',
  'settings.accessBadgeRequired': 'нужно подтверждение',
  'settings.accessUnlockedTitle': 'Доступ подтверждён',
  'settings.accessUnlockedDesc':
    'Пароль не спросим до {time}. Окно не продлевается действиями.',
  'settings.accessBadgeUntil': 'до {time}',
  'settings.accessBadgeRemaining': 'осталось {time}',
  'settings.accessUnlockedAction': 'Заблокировать',
  'settings.accessExpiredTitle': 'Подтверждение истекло',
  'settings.accessExpiredDesc':
    '10 минут прошли. Подтвердите личность, чтобы продолжить.',
  'settings.accessBadgeExpired': 'истекло',
  'settings.accessExpiredAction': 'Подтвердить снова',
  'settings.accessHint':
    'Панель закреплена под вкладками. Блокировка закрывает окно сразу.',
  'settings.accessLoadError': 'Не удалось прочитать состояние доступа.',
  'settings.reauthTitle': 'Подтвердите личность',
  'settings.reauthDescription':
    'Один раз на 10 минут. Пароль и код из приложения защищают почту, пароль, 2FA и смену логина.',
  'settings.reauthPassword': 'Текущий пароль',
  'settings.reauthCode': 'Код из приложения',
  'settings.reauthCodeHint':
    'TOTP включён, поэтому код обязателен. Резервный код тоже подойдёт.',
  'settings.reauthSubmit': 'Подтвердить на 10 минут',
  'settings.reauthInvalidPassword': 'Неверный пароль.',
  'settings.reauthTotpInvalid': 'Код не подошёл.',
  'settings.reauthTotpUnavailable':
    'Двухфакторная аутентификация временно недоступна.',
  'settings.reauthRateLimited':
    'Слишком много попыток. Повторите через {seconds} с.',
  'settings.reauthFailed': 'Не удалось подтвердить личность.',
  'settings.reauthLocked': 'Доступ заблокирован. Подтвердите ещё раз.',
  'settings.generalInformation': 'Общая информация',
  'settings.updateYourDisplayNameAndLogin': 'Обновить никнейм и логин',
  'settings.twoFactor': 'Двухфакторная аутентификация',
  'settings.twoFactorDesc':
    'Требовать код из приложения-аутентификатора в дополнение к паролю.',
  'settings.twoFactorEnabled': 'Включена',
  'settings.twoFactorDisabled': 'Не включена',
  'settings.twoFactorSetup': 'Настроить двухфакторную аутентификацию',
  'settings.twoFactorQrAlt': 'QR-код для приложения-аутентификатора',
  'settings.twoFactorQrHint':
    'Отсканируйте код в приложении-аутентификаторе. Если не получается — введите секрет ниже.',
  'settings.twoFactorSecretHint':
    'Добавьте этот секрет в приложение-аутентификатор и введите текущий код.',
  'settings.twoFactorEnable': 'Включить',
  'settings.twoFactorDisable': 'Выключить',
  'settings.twoFactorRegenerate': 'Новые резервные коды',
  'settings.twoFactorBackupCodes': 'Резервные коды (показываются один раз)',
  'settings.twoFactorBackupHint':
    'Сохраните их офлайн: каждый код срабатывает один раз, если устройство потеряно.',
  'settings.twoFactorUnavailable':
    'Двухфакторная аутентификация не настроена на этой инсталляции.',
  'settings.twoFactorInvalid': 'Код не подошёл.',
  'settings.twoFactorRequired': 'Введите пароль и текущий код.',
  'settings.secondFactorTitle': 'Способы подтверждения',
  'settings.secondFactorDesc':
    'Чем подтверждать вход после пароля: приложением или кодом на почту.',
  'settings.secondFactorEnabledStatus': 'Включено',
  'settings.secondFactorDisabledStatus': 'Выключено',
  'settings.secondFactorAppRow': 'Код из приложения',
  'settings.secondFactorEmailRow': 'Код на почту',
  'settings.secondFactorEmailAddress': 'Почта: {email}',
  'settings.secondFactorEmailHint':
    'Почта — резервный способ. Если ящик недоступен, используйте код из приложения или резервный код.',
  'settings.secondFactorEmailOnlyWarning':
    'Почта — единственный второй фактор. Если доступ к ящику пропадёт, войти можно будет только по фразе восстановления.',
  'settings.secondFactorEmailNeedContact':
    'Сначала добавьте и подтвердите почту.',
  'settings.secondFactorEmailPending':
    'Смена почты не завершена: подтвердите новый адрес, чтобы включить код на почту.',
  'settings.secondFactorMailOff':
    'Почта выключена на этом инстансе — код на почту недоступен.',
  'settings.secondFactorEmailEnable': 'Включить код на почту',
  'settings.secondFactorEmailDisable': 'Выключить код на почту',
  'settings.secondFactorEmailOn': 'Код на почту включён.',
  'settings.secondFactorEmailOff': 'Код на почту выключен.',
  'settings.secondFactorEmailFailed': 'Не удалось изменить способ.',
  'settings.secondFactorCodeLabel': 'Код из приложения',
  'settings.secondFactorCodePlaceholder': '6 цифр или резервный код',
  'settings.security': 'Безопасность',
  'settings.updatePasswordAndRecovery':
    'Обновите пароль и фразу для восстановления.',
  'settings.leaveBlankToKeepCurrent':
    'Оставьте пустым чтобы сохранить текущий пароль',
  'settings.updateRecoveryPhrase': 'Введите новую фразу для восстановления',
  'settings.currentPassword': 'Текущий пароль',
  'settings.currentPasswordPlaceholder': 'Введите текущий пароль',
  'settings.currentPasswordHint':
    'Нужен для смены пароля или фразы восстановления.',
  'settings.currentPasswordRequired':
    'Введите текущий пароль, чтобы сменить пароль или фразу восстановления.',
  'settings.saved': 'Настройки успешно сохранены!',
  'settings.saveFailed': 'Не удалось сохранить настройки.',
  'settings.displaySettings': 'Настройки отображения',
  'settings.adjustUiAppearance': 'Настройки шрифта и масштаба интерфейса',
  'settings.fontSize': 'Размер шрифта',
  'settings.minFontSizeWarning':
    'Минимальный размер шрифта - 8pt (10.67px). Изменения применяются мгновенно.',
  'settings.uiScale': 'Масштаб интерфейса',
  'settings.uiScaleWarning':
    'Масштаб варьируется от 50% до 150%. Изменения применяются мгновенно.',
  'settings.keepScreenAwake': 'Не выключать экран',
  'settings.keepScreenAwakeHint':
    'Не даёт устройству гасить экран, пока приложение открыто (только в поддерживающих браузерах).',
  'settings.keepScreenAwakeUnsupported':
    'Этот браузер не поддерживает удержание экрана включённым.',
  'settings.keepScreenAwakeError':
    'Браузер отказал в удержании экрана. Проверьте разрешения сайта.',
  'settings.gameThemeTitle': 'Оформление игры',
  'settings.gameThemeDescription':
    'Встроенные цвета и шрифт игр вместо оформления сайта.',
  'settings.gameThemeToggle': 'Использовать стили игр',
  'settings.gameThemeHint':
    'Действует для всех игр сразу и только там, где администратор разрешил оформление игры. По умолчанию выключено.',
  'settings.resetToDefaults': 'Сбросить к стандартным настройкам',
  'settings.sessionsTitle': 'Сессии',
  'settings.sessionsDescription':
    'Выйти из аккаунта на всех устройствах, где он ещё открыт. Полезно, если устройство потеряно или пароль мог утечь.',
  'settings.signOutEverywhere': 'Выйти на всех устройствах',
  'settings.signOutEverywhereTitle': 'Завершить все сессии?',
  'settings.signOutEverywhereDescription':
    'Все сессии аккаунта будут завершены, включая эту. Войти снова можно будет паролем.',
  'settings.signOutEverywhereFailed':
    'Не удалось завершить сессии на сервере. Проверьте соединение и попробуйте ещё раз.',
  'settings.dangerZone': 'Опасная зона',
  'settings.dangerZoneDescription':
    'Необратимые действия. Перед продолжением внимательно прочитайте предупреждение.',
  'settings.deleteAccount': 'Удалить аккаунт',
  'settings.deleteAccountDescription':
    'Безвозвратно удалить профиль и все листы персонажей.',
  'settings.deleteAccountConfirmTitle': 'Удалить ваш аккаунт?',
  'settings.deleteAccountIrreversible':
    'Это действие нельзя отменить. Аккаунт будет удалён навсегда.',
  'settings.deleteAccountWarning':
    'Профиль, все листы персонажей и фраза восстановления этого аккаунта будут стёрты. Логин снова станет свободным, а новый аккаунт под ним получит новый идентификатор. Сразу после удаления аккаунт недоступен, а листы и профиль попадают в служебную корзину на 14 дней; затем они уничтожаются. Вернуть аккаунт может только оператор и только в эти 14 дней.',
  'settings.deleteAccountPasswordLabel': 'Подтвердите пароль',
  'settings.deleteAccountPasswordPlaceholder': 'Введите текущий пароль',
  'settings.deleteAccountTotpHint':
    'Нужен действующий код из приложения или резервный — даже если панель доступа зелёная.',
  'settings.deleteAccountPasswordHint':
    'Введите текущий пароль, чтобы подтвердить, что это ваш аккаунт.',
  'settings.deleteAccountConfirmAction': 'Удалить аккаунт навсегда',
  'settings.deleteAccountDeleting': 'Удаление...',
  'settings.deleteAccountFailed': 'Не удалось удалить аккаунт.',
  'settings.deleteAccountIncorrectPassword':
    'Неверный пароль. Аккаунт не удалён.',
  'settings.deleteAccountPasswordRequired': 'Введите пароль для подтверждения.',
  'settings.decreaseTextSize': 'Уменьшить размер текста',
  'settings.increaseTextSize': 'Увеличить размер текста',
  'settings.decreaseUiScale': 'Уменьшить масштаб интерфейса',
  'settings.increaseUiScale': 'Увеличить масштаб интерфейса',
  'settings.usernamePlaceholder': 'например, DungeonMaster',
  'settings.emailPlaceholder': 'например, user@example.com',
  'settings.role': 'Роль',
  'settings.email': 'Почта',
  'settings.emailDesc':
    'Контакт для подтверждения, сброса пароля и уведомлений о безопасности. Это не способ входа.',
  'settings.emailVerified': 'Подтверждён',
  'settings.emailUnverified': 'Не подтверждён',
  'settings.emailBounced': 'Письма на этот адрес не доставляются',
  'settings.emailDisabled': 'Почта выключена на этом инстансе.',
  'settings.emailUnavailable':
    'Почта недоступна: конфигурация инстанса заполнена не полностью.',
  'settings.emailNoAddress': 'Почты нет',
  'settings.emailNoAddressHint':
    'Адрес появляется из email-логина, или добавьте его ниже и подтвердите.',
  'settings.emailPending': 'Ожидает подтверждения',
  'settings.confirmEmail': 'Подтвердить почту',
  'settings.resendEmail': 'Отправить ещё раз',
  'settings.emailSent':
    'Письмо с подтверждением отправлено. Ссылка действует 24 часа.',
  'settings.emailRequestFailed':
    'Не удалось отправить письмо. Повторите позже.',
  'settings.removeEmail': 'Удалить почту',
  'settings.removeEmailHint':
    'Подтверждение личности откроется в диалоге доступа, если окно заблокировано.',
  'settings.removeEmailConfirm': 'Удалить почтовый контакт и письма в очереди?',
  'settings.removeEmailPassword': 'Текущий пароль',
  'settings.removeEmailCode': 'Код двухфакторной аутентификации',
  'settings.emailRemoved': 'Почта удалена.',
  'settings.emailRemoveFailed': 'Не удалось удалить почту. Повторите попытку.',
  'settings.emailBanner':
    'Подтвердите почту, чтобы включить восстановление доступа и уведомления о безопасности.',
  'settings.emailChangeTotp':
    'Код второго фактора (нужен при смене email-логина)',
  'settings.emailChangeHint':
    'Смена логина на email или с email откроет подтверждение личности в диалоге доступа.',
  'settings.addEmail': 'Добавить почту',
  'settings.addEmailHint':
    'Адрес можно добавить без смены логина. Его нужно подтвердить по ссылке; если окно доступа заблокировано, откроется диалог подтверждения.',
  'settings.emailInput': 'Адрес почты',
  'settings.emailAdded': 'Письмо с подтверждением отправлено на новый адрес.',
  'settings.emailAddFailed': 'Не удалось добавить адрес. Повторите попытку.',
  'settings.emailAddInvalidPassword':
    'Текущий пароль не подошёл. Проверьте раскладку и Caps Lock.',
  'settings.emailAddTotpInvalid':
    'Код из приложения не подошёл. Введите новый или резервный.',
  'settings.emailAddTotpUnavailable':
    'Второй фактор временно недоступен. Попробуйте позже.',
  'settings.emailAddRateLimited': 'Слишком часто. Повторите через {seconds} с.',
  'settings.emailAddAddressTaken':
    'Этот адрес уже занят или недоступен. Укажите другой.',
  'settings.emailAddExists':
    'У аккаунта уже есть почта. Сначала удалите текущую.',
  'settings.emailAddMailFailed':
    'Письмо не отправлено. Адрес сохранён, попробуйте ещё раз.',
  'settings.emailAddInvalidAddress': 'Проверьте адрес: похоже, в нём опечатка.',
  'settings.resendEmailHint':
    'Письмо не пришло? Отправьте новую ссылку после отсчёта; повторный запрос гасит предыдущую ссылку.',
  'settings.changeEmail': 'Заменить почту',
  'settings.twoFactorShowSecret': 'Показать секрет и ссылку',
  'settings.twoFactorHideSecret': 'Скрыть секрет',
  'settings.twoFactorCopyHint':
    'Нажмите на секрет или ссылку, чтобы скопировать в буфер обмена.',
  'settings.twoFactorSecretCopied': 'Секрет скопирован.',
  'settings.twoFactorLinkCopied': 'Ссылка скопирована.',
  'settings.twoFactorCopyFailed':
    'Не удалось скопировать. Выделите текст вручную.',
} satisfies Record<string, string>;
