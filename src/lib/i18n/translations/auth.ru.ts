/** RU-словарь домена «auth»: ключи/значения перенесены из монолита без изменений. */
export const ruAuth = {
  'auth.saveAndContinue': 'Сохранить и продолжить',
  'auth.changeRecoveryPhrase': 'Изменить фразу восстановления',
  'auth.phraseDesc':
    'Эта фраза используется для восстановления вашей учетной записи, если вы забудете пароль. Нужно не меньше 6 слов или 24 символов (например, "французский масляный дракон серебряный янтарь мороз").',
  'auth.enterRecoveryPhrase': 'Введите вашу фразу восстановления',
  'auth.phraseMinLength':
    'Нужно не меньше 6 слов или 24 символов (максимум 256).',
  'auth.phrasePolicy': 'Нужно не меньше 6 слов или 24 символов (максимум 256).',
  'auth.phraseUpdateFailed': 'Не удалось обновить фразу.',
  'auth.totpCode': 'Код двухфакторной аутентификации',
  'auth.totpCodePlaceholder': '6 цифр или резервный код',
  'auth.totpRequired': 'Введите код из приложения-аутентификатора.',
  'auth.totpInvalid': 'Код не подошёл. Попробуйте следующий.',
  'auth.totpUnavailable':
    'Двухфакторная аутентификация временно недоступна. Обратитесь к администратору.',
  'auth.twoFactorTitle': 'Подтвердите вход',
  'auth.twoFactorChoose': 'Как подтвердить вход?',
  'auth.twoFactorApp': 'Код из приложения',
  'auth.twoFactorEmail': 'Код на почту',
  'auth.twoFactorCodeLabel': 'Код подтверждения',
  'auth.twoFactorSendCode': 'Отправить код',
  'auth.twoFactorResend': 'Отправить ещё раз',
  'auth.twoFactorResendIn': 'Ещё раз через {seconds} с',
  'auth.twoFactorSentTo': 'Код отправлен на {email}',
  'auth.twoFactorVerify': 'Подтвердить',
  'auth.twoFactorExpired': 'Подтверждение входа истекло. Войдите снова.',
  'auth.twoFactorInvalid': 'Код не подошёл.',
  'auth.twoFactorCodeExpired': 'Код просрочен. Запросите новый.',
  'auth.twoFactorTooMany': 'Слишком много попыток. Запросите новый код.',
  'auth.twoFactorMailOff': 'Почта недоступна. Используйте код из приложения.',
  'auth.twoFactorBack': 'Назад к паролю',
  'auth.twoFactorAnotherMethod': 'Другой способ',
  'auth.twoFactorRecoveryHint': 'Не получается войти? Войти по фразе',
  'auth.currentPassword': 'Текущий пароль',
  'auth.currentPasswordPlaceholder': 'Введите текущий пароль',
  'auth.currentPasswordRequired':
    'Введите текущий пароль, чтобы задать фразу восстановления.',
  'auth.savePhrase': 'Сохранить фразу',
  'auth.login': 'Логин',
  'auth.phrase': 'Новая фраза восстановления',
  'auth.changeWarning':
    'Изменение логина обновит идентификатор вашей учетной записи. Обязательно запомните его.',
  'auth.loginRegister': 'Вход / Регистрация',
  'auth.brandTagline': 'Цифровые листы персонажей для настольных игр',
  'auth.loginTitle': 'С возвращением',
  'auth.loginDesc': 'Войдите в существующий аккаунт.',
  'auth.recoverTitle': 'Восстановление аккаунта',
  'auth.recoverDesc':
    'Подтвердите владение аккаунтом фразой восстановления: сервер выдаст одноразовый код для смены пароля.',
  'auth.registerTitle': 'Регистрация',
  'auth.registerDesc':
    'Укажите логин, отображаемое имя и запоминающуюся фразу восстановления.',
  'auth.usernameOrEmail': 'Логин или Email',
  'auth.usernamePlaceholder': 'you@example.com или логин',
  'auth.accountUsernameOrEmail': 'Логин или Email аккаунта',
  'auth.password': 'Пароль',
  'auth.passwordPlaceholder': '••••••••',
  'auth.forgotPassword': 'Забыли пароль?',
  'auth.signIn': 'Войти',
  'auth.signingIn': 'Вход...',
  'auth.createAccount': 'Создать аккаунт',
  'auth.createAndSignIn': 'Создать аккаунт и войти',
  'auth.registrationClosed': 'Регистрация новых аккаунтов закрыта.',
  'auth.registrationClosedHint':
    'Вход в существующий аккаунт работает как обычно.',
  'auth.loginRestricted':
    'Вход временно открыт только администраторам и тестерам.',
  'auth.preConsentHint':
    'Принимать редакцию не обязательно: можно забрать свои данные или удалить аккаунт — для этого согласие не нужно.',
  'auth.preConsentExport': 'Выгрузить мои данные',
  'auth.preConsentDelete': 'Удалить аккаунт',
  'auth.preConsentDeleteSure': 'Удалить безвозвратно?',
  'auth.preConsentDeleted': 'Аккаунт и его данные удалены.',
  'auth.preConsentFailed':
    'Не получилось. Проверьте пароль и попробуйте снова.',
  'auth.preConsentAlreadyAccepted':
    'Политика уже принята — просто войдите обычным способом.',
  'auth.preConsentServerError':
    'Сервер не смог собрать выгрузку. Напишите оператору — данные не потеряны.',
  'auth.consentLabel': 'Принимаю',
  'auth.consentLink': 'политику конфиденциальности',
  'auth.consentTermsLink': 'пользовательское соглашение',
  'auth.consentJoin': 'и',
  'auth.consentRevisions': 'Редакции: соглашение {terms} · политика {privacy}',
  'auth.consentRequired':
    'Примите политику конфиденциальности, чтобы создать аккаунт.',
  'auth.consentRequiredLogin':
    'Чтобы войти, примите действующую редакцию политики конфиденциальности.',
  'auth.consentVersionMismatch':
    'Политика изменилась, пока страница была открыта. Обновите страницу и попробуйте снова.',
  'auth.creatingAccount': 'Создание аккаунта...',
  'auth.displayName': 'Отображаемое имя',
  'auth.displayNamePlaceholder': 'например, Aria the Bard',
  'auth.recoveryPhraseLabel': 'Фраза восстановления',
  'auth.recoveryPhrasePlaceholder': 'например, french butter',
  'auth.recoveryPhraseHint':
    'Не меньше 6 слов или 24 символов. Запомните её — это единственный способ восстановить аккаунт.',
  'auth.yourRecoveryPhrase': 'Ваша фраза восстановления',
  'auth.phraseMatchHint':
    'Регистр не важен, но все слова и их порядок должны совпадать с исходной фразой.',
  'auth.verifyContinue': 'Проверить и продолжить',
  'auth.verifying': 'Проверка...',
  'auth.backToLogin': 'Назад ко входу',
  'auth.localDataNote':
    'Проект работает на вашей инфраструктуре — все данные остаются на вашем сервере.',
  'auth.enterUsernamePassword': 'Введите логин/email и пароль.',
  'auth.fillAllFields': 'Заполните все поля.',
  'auth.authPhraseMinLength':
    'Нужно не меньше 6 слов или 24 символов (максимум 256).',
  'auth.noAccountFound':
    'Аккаунт с таким логином не найден. Сначала создайте аккаунт.',
  'auth.accountExists':
    'Аккаунт с таким логином уже существует. Войдите в него.',
  'auth.invalidCredentials': 'Неверный логин или пароль.',
  'auth.incorrectPassword': 'Неверный пароль.',
  'auth.loginFailed': 'Не удалось войти.',
  'auth.registrationFailed': 'Не удалось зарегистрироваться.',
  'auth.checkingAccount': 'Проверка аккаунта...',
  'auth.connectFailed': 'Не удалось подключиться к серверу.',
  'auth.genericError': 'Произошла непредвиденная ошибка.',
  'auth.accountBlocked': 'Этот аккаунт заблокирован администратором.',
  'auth.recoveryFailed':
    'Фраза восстановления не подошла. Проверьте логин и фразу.',
  'auth.recoveryRateLimited': 'Слишком много попыток. Попробуйте позже.',
  'auth.recoveryTokenInvalid':
    'Код восстановления истёк. Проверьте фразу ещё раз.',
  'auth.recoverySuccess':
    'Данные для входа обновлены. Войдите с новым паролем.',
  'auth.phraseExample':
    'например, французский масляный дракон серебряный янтарь мороз',
  'auth.secureAccountTitle': 'Защитите аккаунт',
  'auth.secureAccountDesc':
    'Добро пожаловать! Настройте фразу восстановления, чтобы сохранить доступ к аккаунту, если забудете пароль.',
  'auth.resetCredentialsTitle': 'Сбросить данные для входа',
  'auth.resetCredentialsDesc':
    'Вы успешно подтвердили личность. Задайте новый пароль и новую фразу восстановления, чтобы завершить сброс.',
  'auth.phraseHint':
    'Сделайте фразу запоминающейся! При желании можно использовать прежнюю фразу.',
  'auth.credentialsUpdateFailed': 'Не удалось обновить данные для входа.',
  'auth.verifyEmail.title': 'Подтверждение почты',
  'auth.verifyEmail.verifying': 'Подтверждаем адрес…',
  'auth.verifyEmail.success':
    'Почта подтверждена. Сброс пароля и уведомления о безопасности теперь доступны.',
  'auth.verifyEmail.invalid': 'Ссылка неполная или недействительная.',
  'auth.verifyEmail.expired':
    'Срок ссылки истёк. Запросите новую в настройках.',
  'auth.verifyEmail.used': 'Ссылка уже использована.',
  'auth.verifyEmail.changed':
    'Адрес изменился после отправки письма. Запросите новую ссылку в настройках.',
  'auth.verifyEmail.unavailable':
    'Подтверждение почты недоступно на этом инстансе.',
  'auth.verifyEmail.confirmButton': 'Подтвердить почту',
  'auth.verifyEmail.goToSettings': 'Открыть настройки',
  'auth.verifyEmail.ready': 'Нажмите кнопку, чтобы подтвердить адрес.',
  'auth.resetByEmail': 'Сбросить по почте',
  'auth.resetEmailTitle': 'Сброс пароля',
  'auth.resetEmailRequestDesc':
    'Введите логин или подтверждённый адрес почты. Ответ одинаковый, есть аккаунт или нет.',
  'auth.resetEmailRequestButton': 'Отправить ссылку',
  'auth.resetEmailSent':
    'Если аккаунт с подтверждённой почтой существует, ссылка для сброса отправлена.',
  'auth.resetEmailUnavailable':
    'Сброс пароля по почте недоступен на этом инстансе.',
  'auth.resetEmailNewPassword': 'Новый пароль',
  'auth.resetEmailConfirmPassword': 'Повторите новый пароль',
  'auth.resetEmailMismatch': 'Пароли не совпадают.',
  'auth.resetEmailSubmit': 'Установить новый пароль',
  'auth.resetEmailDone':
    'Пароль изменён. Двухфакторная аутентификация и резервные коды отключены. Войдите с новым паролем и включите 2FA заново в настройках.',
  'auth.resetEmailInvalid':
    'Ссылка недействительна или истекла. Запросите новую.',
  'auth.resetEmailRateLimited':
    'Слишком много попыток. Повторите через {seconds} с.',
  'auth.resetEmailRequestFailed':
    'Не удалось отправить письмо для сброса. Проверьте соединение и повторите.',
  'auth.resetEmailConfirmFailed':
    'Не удалось изменить пароль. Проверьте соединение и повторите.',
  'auth.resetEmailBackToLogin': 'Вернуться ко входу',
} satisfies Record<string, string>;
