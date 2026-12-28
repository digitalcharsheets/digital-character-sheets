/**
 * ─── LANDMARK: BACKUP POLICY ────────────────────────────────────────────────
 * Манифест `.bak`: кто пишет файл, получает ли он копию предыдущей версии и
 * почему. Решение об одном `.bak` зафиксировано в docs/storage.md: защита от
 * потерянной правки — это копия предыдущей версии, а от потери каталога —
 * операторский tar-бэкап (`scripts/dcs-backup.sh`), не ротация `.bak`.
 *
 * Список — источник истины для теста `backup-policy.test`: каждый модуль,
 * который вызывает `writeJsonAtomic`/`writeTextAtomic`, обязан иметь запись, а
 * флаг `backup` в записи — совпадать с фактическими вызовами. Новый писатель
 * без записи или с расхождением флага роняет тест, поэтому правило «важное
 * бэкапится» проверяется, а не записано в комментарии.
 */

export interface BackupPolicyEntry {
  /** Модуль-писатель (от корня репозитория). */
  source: string;
  /** Что пишется: путь или шаблон внутри data-dir. */
  target: string;
  /** Получает ли файл `<file>.bak` перед перезаписью. */
  backup: boolean;
  /** Владелец данных (система из docs/systems.md). */
  owner: string;
  /** Почему так. */
  reason: string;
}

export const BACKUP_POLICY: BackupPolicyEntry[] = [
  {
    source: 'src/lib/characters/store/write.ts',
    target: 'users/<uid>/characters/<id>.json',
    backup: true,
    owner: 'characters',
    reason:
      'лист — единственная копия правок пользователя; .bak возвращает версию до последней записи',
  },
  {
    source: 'src/lib/character-schema.ts',
    target: 'users/<uid>/characters/<id>.json',
    backup: true,
    owner: 'characters',
    reason:
      'миграция переписывает существующий лист; .bak сохраняет версию до пересчёта',
  },
  {
    source: 'src/lib/user-schema.ts',
    target: 'users/<uid>/user.json',
    backup: true,
    owner: 'identity',
    reason: 'профиль аккаунта; .bak сохраняет предыдущую схему и поля',
  },
  {
    source: 'src/lib/user-index.ts',
    target: 'index/logins.json',
    backup: true,
    owner: 'identity',
    reason:
      'индекс логинов производный, но пересобирается только сканированием; .bak даёт мгновенный откат',
  },
  {
    source: 'src/lib/parties/store.ts',
    target: 'parties/<id>/party.json',
    backup: true,
    owner: 'parties',
    reason:
      'стол: участники, гранты, приглашение и настройки — единственная копия',
  },
  {
    source: 'src/lib/parties/docs.ts',
    target: 'parties/<id>/{notes,shared,journal}.json',
    backup: true,
    owner: 'parties',
    reason: 'документы и журнал стола — контент мастера и игроков',
  },
  {
    source: 'src/lib/parties/named-invites.ts',
    target: 'parties/<id>/invites.json',
    backup: true,
    owner: 'parties',
    reason: 'именные приглашения: хэши кодов, потерянных кодов не восстановить',
  },
  {
    source: 'src/lib/parties/scenes-store.ts',
    target: 'parties/<id>/scenes/<sceneId>.json',
    backup: true,
    owner: 'parties',
    reason:
      'сцена — рисунок мастера, пересоздать её не из чего; runtime-сохранение ведения (X-DCS-Scene-Save: runtime) пишет файл без .bak',
  },
  {
    source: 'src/lib/character-history.ts',
    target: 'users/<uid>/history/<id>.jsonl',
    backup: false,
    owner: 'characters',
    reason:
      'best-effort журнал изменений; компакция сама отбрасывает старое, .bak вернул бы выброшенные ревизии и удвоил объём',
  },
  {
    source: 'src/lib/legal/consents.ts',
    target: 'consents.jsonl',
    backup: false,
    owner: 'compliance',
    reason:
      'append-only журнал согласий; компакция удаляет строки удалённых аккаунтов по сроку, .bak сохранил бы их снова (ПДн)',
  },
  {
    source: 'src/lib/account-reservations.ts',
    target: 'index/reservations.json',
    backup: false,
    owner: 'identity',
    reason: 'производный индекс резервов; пересобирается сканированием .trash',
  },
  {
    source: 'src/lib/mail/email-index.ts',
    target: 'index/emails.json',
    backup: false,
    owner: 'mail',
    reason:
      'производный индекс подтверждённых адресов; пересобирается из профилей',
  },
  {
    source: 'src/lib/mail/outbox.ts',
    target: 'mail/{outbox,sending,sent,failed,keys,state}/*, mail/events.jsonl',
    backup: false,
    owner: 'mail',
    reason:
      'очередь и аудит доставки: адрес и тело письма не должны оставаться в .bak; state и ключи идемпотентности короткоживущие',
  },
  {
    source: 'src/lib/mail/transport.ts',
    target: 'mail/preview/<id>.eml',
    backup: false,
    owner: 'mail',
    reason:
      'dev-only file-транспорт: письмо в preview живёт сутки и не перезаписывается (UUID-имя); .bak не нужен и оставил бы тело письма с токеном рядом',
  },
  {
    source: 'src/lib/security/sessions.ts',
    target: 'sessions.json',
    backup: false,
    owner: 'identity',
    reason:
      'живые сессии; .bak воскресил бы отозванные записи и продлил бы вход',
  },
  {
    source: 'src/lib/security/token-file.ts',
    target: 'tokens.json, email-tokens.json',
    backup: false,
    owner: 'identity',
    reason:
      'одноразовые хэши токенов с коротким сроком; .bak не должен продлевать их жизнь',
  },
  {
    source: 'src/lib/security/email-otp-store.ts',
    target: 'security/email-otp.json',
    backup: false,
    owner: 'identity',
    reason: 'активные коды входа на почту, живут минуты',
  },
  {
    source: 'src/lib/security/two-factor-challenge.ts',
    target: 'security/two-factor-challenges.json',
    backup: false,
    owner: 'identity',
    reason: 'пятиминутные challenge-записи второй ступени',
  },
  {
    source: 'src/lib/security/rate-limit.ts',
    target: '.state/rate-limit.json',
    backup: false,
    owner: 'kernel',
    reason:
      'оперативный снапшот лимитера: потеря лишь сбрасывает окна, .bak не нужен',
  },
  {
    source: 'src/lib/shares.ts',
    target: 'shares.json',
    backup: true,
    owner: 'characters',
    reason:
      'реестр выданных гостевых ссылок: перевыпуск меняет токен и ломает уже разосланные ссылки; .bak — одна копия предыдущего реестра, в ней только SHA-256-хэши, не bearer-токены',
  },
  {
    source: 'src/lib/site-settings.ts',
    target: 'site-settings.json',
    backup: false,
    owner: 'admin',
    reason: 'рантайм-тумблеры админки; меняются из /admin и легко возвращаются',
  },
  {
    source: 'src/lib/game-catalog.ts',
    target: 'settings/game-catalog.json',
    backup: false,
    owner: 'admin',
    reason:
      'видимость и статусы плагинов; потеря возвращает значения по умолчанию',
  },
  {
    source: 'src/lib/trash.ts',
    target: '.trash/**/meta.json',
    backup: false,
    owner: 'kernel',
    reason:
      'метаданные записи корзины: срок и владелец; копия не защищает от потери самого объекта',
  },
  {
    source: 'src/lib/characters/store/trash.ts',
    target: 'users/<uid>/trash/<id>.meta.json',
    backup: false,
    owner: 'characters',
    reason:
      'метаданные листа в корзине; срок и id восстанавливаются из имени записи',
  },
  {
    source: 'src/lib/parties/cascade.ts',
    target: '.trash/parties/<id>-<ts>/meta.json',
    backup: false,
    owner: 'parties',
    reason: 'метаданные удалённого стола при каскаде аккаунта',
  },
  {
    source: 'src/lib/parties/manage.ts',
    target: '.trash/parties/<id>-<ts>/meta.json',
    backup: false,
    owner: 'parties',
    reason: 'метаданные удалённого владельцем стола',
  },
];
