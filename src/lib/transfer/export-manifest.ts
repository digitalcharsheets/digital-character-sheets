/**
 * ─── LANDMARK: EXPORT MANIFEST ────────────────────────────────────────────
 * Parity-манифест экспорта 5.10: какие сущности и поля обязаны попадать в файл
 * (`dcs-export`), что явно исключено и почему. Это единственный источник для
 * `tests/unit/export-completeness.test.ts`: новый ключ в конверте/столе/сцене
 * без записи здесь роняет тест, а исключения проверяются выборочным обходом
 * ключей — чтобы uid, участники, инвайты, токены и поля прежних версий не
 * вернулись молча.
 *
 * Манифест описывает то, что экспортируется сейчас; импорт принимает только
 * major 5, поэтому legacy-ключи перечислены в исключениях как запрещённые.
 * Причина исключения всегда ссылается на политику/решение, а не на «так
 * исторически вышло».
 */

export interface ExportShape {
  /** Обязательные ключи объекта. */
  required: readonly string[];
  /** Допустимые необязательные ключи; всё остальное — ошибка храповика. */
  optional: readonly string[];
}

export interface ExportManifestEntry {
  id: string;
  title: string;
  /** Где сущность живёт: конверт бэкапа, лист или стол. */
  document: 'backup' | 'character' | 'table';
  shape: ExportShape;
  note?: string;
}

export interface ExportExclusion {
  id: string;
  title: string;
  /** Ключи, которых не должно быть ни в одном объекте экспорта. */
  forbiddenKeys: readonly string[];
  reason: string;
  /** Где записано правило (политика/решение/security). */
  policyRef: string;
}

export const EXPORT_FORMAT_VERSION = '5.10';

export const EXPORT_MANIFEST: readonly ExportManifestEntry[] = [
  {
    id: 'backup',
    title: 'Конверт полного бэкапа',
    document: 'backup',
    shape: {
      required: ['metadata', 'characters', 'tables'],
      optional: ['archivedCharacters'],
    },
    note: 'Архивные листы идут отдельно: право на доступ отдаёт и их (D16).',
  },
  {
    id: 'backup.metadata',
    title: 'Метаданные конверта',
    document: 'backup',
    shape: {
      required: [
        'appName',
        'format',
        'version',
        'kind',
        'exportDate',
        'characterCount',
      ],
      optional: ['tableCount', 'archivedCharacterCount', 'config', 'account'],
    },
  },
  {
    id: 'table',
    title: 'Переносимый стол',
    document: 'table',
    shape: {
      required: [
        'name',
        'description',
        'systemId',
        'settings',
        'grants',
        'chapters',
        'locations',
      ],
      optional: [
        'notes',
        'shared',
        'journal',
        'scenes',
        'activeSceneIndex',
        'archivedAt',
      ],
    },
    note: 'Гранты — только владельца; чужие и участники не экспортируются. Главы и локации 5.1+ пишет всегда (пустые массивы, если структуры нет); локации с 5.3+ несут холст cols/rows.',
  },
  {
    id: 'table.settings',
    title: 'Настройки стола',
    document: 'table',
    shape: {
      required: [
        'playersSeeRoster',
        'playersSeeOtherCharacters',
        'playersSeeHandouts',
        'playersSeeJournal',
        'defaultGrant',
      ],
      optional: [],
    },
  },
  {
    id: 'table.grant',
    title: 'Грант владельца',
    document: 'table',
    shape: {
      required: [
        'characterRef',
        'mode',
        'permissions',
        'kind',
        'active',
        'visibleToPlayers',
      ],
      optional: [],
    },
  },
  {
    id: 'table.doc',
    title: 'Заметка/раздатка',
    document: 'table',
    shape: {
      required: ['title', 'body'],
      optional: ['kind', 'tag', 'visibility'],
    },
  },
  {
    id: 'table.session',
    title: 'Сессия журнала',
    document: 'table',
    shape: {
      required: ['title', 'date', 'recap', 'attended'],
      optional: ['gmNotes', 'xp', 'loot'],
    },
  },
  {
    id: 'table.scene',
    title: 'Сцена в экспорте',
    document: 'table',
    shape: {
      required: [
        'name',
        'grid',
        'background',
        'texture',
        'primitives',
        'tokens',
        'visibleToPlayers',
      ],
      optional: ['chapterRef', 'portals', 'initiative'],
    },
    note: 'portals (5.2) — переходы сцены в той же локации; цель задаётся индексом scenes, id портала не переносится. Содержимое сцены — schema v11 (5.9): обязательная texture (off|soft|strong), примитивы со всеми полями, включая arc, path (contours L/C/A, start, closed, fillRule, width), width у rect/ellipse/polygon/замкнутой arc, groupId и аффинную matrix, и токены с необязательным groupId (плоские однородные группы; всё переносится как есть, локальная геометрия не снапится); v/rev/id сцены в файл не пишутся. Файлы 5.0–5.8 читаются и поднимаются до v11 при импорте: старые сцены без matrix = identity и получают texture off, токены 5.0–5.7 групп не имеют (5.8 их уже знает), width у новых фигур в 5.0–5.8 не существовал и даёт invalid_table; 5.9 без texture — ошибка формата.',
  },
  {
    id: 'table.portal',
    title: 'Переход сцены в экспорте',
    document: 'table',
    shape: {
      required: ['targetSceneIndex', 'x', 'y'],
      optional: ['label'],
    },
    note: 'targetSceneIndex — индекс сцены той же локации в scenes; серверный po_… и sc_… в файл не попадают, импорт выдаёт новые id.',
  },
  {
    id: 'table.chapter',
    title: 'Глава в экспорте',
    document: 'table',
    shape: {
      required: ['ref', 'name', 'order'],
      optional: [],
    },
    note: 'ref — короткая ссылка внутри файла; внутренний ch_… выдаёт импорт.',
  },
  {
    id: 'table.location',
    title: 'Локация в экспорте',
    document: 'table',
    shape: {
      required: [
        'ref',
        'chapterRef',
        'name',
        'order',
        'cols',
        'rows',
        'grid',
        'background',
        'visibleToPlayers',
        'scenes',
      ],
      optional: [],
    },
    note: 'ref — ссылка внутри файла; chapterRef указывает на главу из chapters, scenes — расстановка по индексам scenes; cols/rows (5.3+) — холст локации, в который целиком влезает каждая размещённая сцена; visibleToPlayers (5.10) — локация открыта игрокам (в 5.0–5.9 поля нет, импорт ставит false). В 5.0–5.2 холста нет, импорт строит легаси-холст по bbox.',
  },
  {
    id: 'table.locationGrid',
    title: 'Сетка локации',
    document: 'table',
    shape: {
      required: ['unit', 'size'],
      optional: [],
    },
  },
  {
    id: 'table.locationScene',
    title: 'Позиция сцены в локации',
    document: 'table',
    shape: {
      required: ['sceneIndex', 'x', 'y'],
      optional: [],
    },
    note: 'sceneIndex — индекс в общем массиве scenes; сцена не может быть одновременно в главе и в локации и обязана целиком влезать в холст locations[].cols/rows.',
  },
  {
    id: 'table.sceneToken',
    title: 'Токен сцены в экспорте',
    document: 'table',
    shape: {
      required: ['id', 'kind', 'label', 'x', 'y', 'size', 'visible', 'showHp'],
      optional: ['characterId', 'opacity', 'groupId', 'manualVitals'],
    },
    note: 'memberId вырезан: перенос не должен уносить id участников. groupId токена (5.8) переносится как есть и при импорте пересобирается в сцене заново; в 5.0–5.7 его не было.',
  },
  {
    id: 'character',
    title: 'Лист в экспорте',
    document: 'character',
    shape: {
      required: ['name', 'systemId', 'schemaVersion'],
      optional: [],
    },
    note: 'Остальные поля листа принадлежат плагину и его схеме; их набор задаёт игра, а не core.',
  },
];

export const EXPORT_EXCLUSIONS: readonly ExportExclusion[] = [
  {
    id: 'account-uid',
    title: 'uid владельца и участников',
    forbiddenKeys: ['uid', 'ownerUid', 'archivedBy', 'members'],
    reason:
      'Аккаунт не переносится: импорт создаёт новые uid; uid и список участников — чужие персональные данные.',
    policyRef:
      'docs/security.md § Data directory privacy; docs/export-format.md',
  },
  {
    id: 'member-ids',
    title: 'Идентификаторы участников',
    forbiddenKeys: ['memberId', 'members', 'ownerMemberId'],
    reason:
      'm_…-идентификаторы раскрывают состав стола; в файле остаются только гранты владельца по characterRef.',
    policyRef: 'docs/security.md § Trust boundaries',
  },
  {
    id: 'invites',
    title: 'Коды и хэши приглашений',
    forbiddenKeys: ['invite', 'invites', 'hash', 'inviteHash'],
    reason:
      'Приглашение — bearer-секрет; импорт его не восстанавливает, поэтому ни код, ни HMAC в файл не попадают.',
    policyRef: 'docs/security.md § Invariants; portable-table.ts',
  },
  {
    id: 'display-token',
    title: 'Токен и хэш ссылки экрана',
    forbiddenKeys: ['display', 'displayHash', 'token', 'tokenHash'],
    reason:
      'Ссылка на экран — bearer-креденшл; новый инстанс выдаёт свою, старый токен в переносе бессмысленен и опасен.',
    policyRef: 'docs/security.md § Public display links and scene data',
  },
  {
    id: 'credentials',
    title: 'Секреты аутентификации',
    forbiddenKeys: [
      'passwordHash',
      'recoveryPhraseHash',
      'totpSecret',
      'backupCodes',
      'sessionSecret',
      'contactEmail',
    ],
    reason:
      'Пароли/фразы/2FA/сессии и почтовые контакты не входят в экспорт листов и столов.',
    policyRef:
      'docs/security.md § Authentication, Sessions; docs/deployment.md',
  },
  {
    id: 'legacy-fields',
    title: 'Поля данных прежних версий',
    forbiddenKeys: [
      'gameSystem',
      'advancedPath',
      'alternatePath',
      'migratedFrom',
      'migratedAt',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
      'email',
      'folder',
    ],
    reason:
      'Формат 5.9 хранит только актуальные поля; прежние версии не импортируются, а их поля (включая папку сцены, заменённую главами) не должны возвращаться в файл через непереэкспортированный лист, удалённый плагин или почтовый контакт.',
    policyRef: 'docs/export-format.md; src/lib/export-legacy.ts',
  },
];

/** Все ключи манифеста для документа (для рекурсивных проверок). */
export function manifestShapes(
  document: ExportManifestEntry['document'],
): readonly ExportShape[] {
  return EXPORT_MANIFEST.filter((entry) => entry.document === document).map(
    (entry) => entry.shape,
  );
}
