/**
 * ─── LANDMARK: LEGAL DATA MAP ─────────────────────────────────────────────
 * Структурная карта обработки данных: категории, получатели и сроки. Это
 * единственный источник для `tests/unit/legal-data-map.test.ts`: тест берёт
 * маркеры отсюда и проверяет, что политика (RU и EN) и условия их называют.
 *
 * Правило «текст = код»: правка обработки обязана попасть и в код, и в текст;
 * текстовая правка меняет `PRIVACY_VERSION` (пишется в consent-журнал) или
 * `TERMS_VERSION`. Хэши ниже снимаются с полного текста документа; тест
 * падает, если текст изменился без смены версии (или версия сменилась без
 * содержательной правки — тогда хэш новой версии совпал бы с прошлой).
 */

/** Маркеры, которые обязаны присутствовать в обеих локалях документа. */
export interface LegalMarkers {
  ru: readonly string[];
  en: readonly string[];
}

export interface LegalDataCategory {
  id: string;
  title: string;
  policy: LegalMarkers;
  /** Условия описывают не все технические категории: причина в `termsNote`. */
  terms?: LegalMarkers;
  termsNote?: string;
  /** Категория появляется в политике только при включённом почтовом канале. */
  mailOnly?: boolean;
}

export interface LegalRecipient {
  id: string;
  title: string;
  policy: LegalMarkers;
  terms?: LegalMarkers;
}

export interface LegalRetention {
  id: string;
  title: string;
  policy: LegalMarkers;
}

export interface LegalVersionRule {
  current: string;
  /** История версий: текстовая правка обязана дать уникальный хэш. */
  history: readonly { version: string; hash: string }[];
}

export const LEGAL_DATA_CATEGORIES: readonly LegalDataCategory[] = [
  {
    id: 'account',
    title: 'Аккаунт и вход',
    policy: {
      ru: ['Аккаунт и вход', 'хэш пароля', 'двухфакторной'],
      en: ['Account and sign-in', 'password hash', 'two-factor'],
    },
    terms: {
      ru: ['Аккаунт', 'пароль и фраза восстановления'],
      en: ['Account', 'password and a recovery phrase'],
    },
  },
  {
    id: 'mail',
    title: 'Почтовый контакт',
    mailOnly: true,
    policy: {
      ru: ['Почтовый контакт', 'email-логина'],
      en: ['Mail contact', 'e-mail login'],
    },
    termsNote:
      'Почта — опциональный канал инстанса: условия не обещают её и не описывают адрес отдельно, политика делает это только при mail.enabled.',
  },
  {
    id: 'sheets',
    title: 'Листы персонажей',
    policy: {
      ru: ['Ваши листы', 'история изменений', 'гостевые ссылки'],
      en: ['Your sheets', 'change history', 'guest links'],
    },
    terms: {
      ru: ['Ваш контент', 'историю', 'гостевой доступ'],
      en: ['Your content', 'history', 'guest link'],
    },
  },
  {
    id: 'tables',
    title: 'Столы, сцены и экран',
    policy: {
      ru: [
        'Столы',
        'заметки мастера',
        'журнал сессий',
        'векторные сцены',
        'ссылк',
      ],
      en: ['Tables', "GM's notes", 'session journal', 'vector scenes', 'link'],
    },
    terms: {
      ru: [
        'Столы и публичный экран',
        'грант',
        'Раздатки и журнал сессий',
        'Ссылка на экран стола',
      ],
      en: [
        'Tables and the public screen',
        'grant',
        'session journal',
        'bearer secret',
      ],
    },
  },
  {
    id: 'requests',
    title: 'Журнал обслуженных запросов',
    policy: {
      ru: ['Обслуженные запросы', 'bearer-токены', 'идентификатор запроса'],
      en: ['Requests served', 'bearer tokens', 'request id'],
    },
    termsNote:
      'Технический журнал веб-сервера — категория политики: условия регулируют пользование сервисом, а неоперационные логи оператора.',
  },
  {
    id: 'rateLimit',
    title: 'Защита от подбора и перегрузки',
    policy: {
      ru: ['Защита от подбора', 'IP-адрес', '60 минут'],
      en: ['Protection from password guessing', 'IP address', '60 minutes'],
    },
    termsNote:
      'Техническая защита сервиса; срок и основание описаны политикой.',
  },
  {
    id: 'consent',
    title: 'Согласие с политикой',
    policy: {
      ru: ['приняли эту политику', 'дата и версия политики'],
      en: ['accepted this policy', 'policy version'],
    },
    terms: {
      ru: ['галочка', 'принимаю соглашение и политику'],
      en: ['ticking', 'I accept the terms'],
    },
  },
  {
    id: 'sessions',
    title: 'Сессии',
    policy: {
      ru: ['Сессии', 'Cookie сессии', '14 дней'],
      en: ['Sessions', 'Session cookie', '14 days'],
    },
    termsNote:
      'Сессии — техническая категория политики; условия описывают вход и аккаунт.',
  },
  {
    id: 'destructionAct',
    title: 'Акт об уничтожении',
    policy: {
      ru: ['Акт об уничтожении', 'идентификатор аккаунта', 'категории'],
      en: ['Destruction act', 'account id', 'categories'],
    },
    termsNote:
      'Акт подтверждает уничтожение данных по приказу РКН № 179; условия его не регулируют.',
  },
];

export const LEGAL_RECIPIENTS: readonly LegalRecipient[] = [
  {
    id: 'tableMembers',
    title: 'Участники стола',
    policy: {
      ru: ['участники стола', 'раздатки мастера'],
      en: ['members of a table', "GM's handouts"],
    },
    terms: {
      ru: ['Раздатки и журнал сессий'],
      en: ['Handouts and the session journal'],
    },
  },
  {
    id: 'displayLink',
    title: 'Держатель ссылки на экран',
    policy: {
      ru: ['ссылка на экран стола', 'только чтение', 'скрытые токены'],
      en: ['table screen link', 'read-only', 'hidden tokens'],
    },
    terms: {
      ru: ['Ссылка на экран стола', 'секрет'],
      en: ['bearer secret'],
    },
  },
  {
    id: 'operator',
    title: 'Оператор инстанса',
    policy: {
      ru: ['оператор', 'резервные копии'],
      en: ['operator', 'backups'],
    },
    terms: {
      ru: ['оператор', 'резервную копию'],
      en: ['operator', 'backup'],
    },
  },
];

export const LEGAL_RETENTION: readonly LegalRetention[] = [
  {
    id: 'account',
    title: 'До удаления аккаунта',
    policy: {
      ru: ['до удаления аккаунта'],
      en: ['until the account is deleted'],
    },
  },
  {
    id: 'trash14',
    title: 'Корзина 14 дней',
    policy: { ru: ['14 дней', 'корзин'], en: ['14 days', 'trash'] },
  },
  {
    id: 'rate60',
    title: 'Окно ограничения 60 минут',
    policy: { ru: ['60 минут'], en: ['60 minutes'] },
  },
  {
    id: 'consent3y',
    title: 'Факт согласия три года',
    policy: { ru: ['три года'], en: ['three years'] },
  },
  {
    id: 'sessions14',
    title: 'Сессии 14 дней',
    policy: { ru: ['Сессии', '14 дней'], en: ['Sessions', '14 days'] },
  },
  {
    id: 'mailQueue',
    title: 'Очередь писем до отправки',
    policy: { ru: ['до отправки'], en: ['until sent'] },
  },
  {
    id: 'backups30',
    title: 'Резервные копии',
    policy: { ru: ['Резервные копии', '30 дней'], en: ['Backups', '30 days'] },
  },
  {
    id: 'act3y',
    title: 'Акт и журнал уничтожения — три года',
    policy: {
      ru: ['акт об уничтожении', 'журнала уничтожения', 'три года'],
      en: ['destruction act', 'destruction journal', 'three years'],
    },
  },
];

export const LEGAL_VERSION_RULES: Readonly<
  Record<'privacy' | 'terms', LegalVersionRule>
> = {
  privacy: {
    current: '2026-12-20',
    history: [
      {
        version: '2026-12-12',
        hash: '6f94dd081197b9227a495888fd9e7575883419a76e272f48e7466216d02e1132',
      },
      {
        version: '2026-12-20',
        hash: '3f2dc7d2c5204f0c7e29d6d7daf591734b4ed90d1dff2161707cecd5ea3b1365',
      },
    ],
  },
  terms: {
    current: '2026-12-12',
    history: [
      {
        version: '2026-12-12',
        hash: 'fdf13bd3c8a7bd0aa801fd7ad629f37bf81d9f91e92d4596d74854ad388b0436',
      },
    ],
  },
};
