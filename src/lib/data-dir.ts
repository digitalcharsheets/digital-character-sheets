import path from 'path';

import { isPartyId, isSceneId } from './parties/ids';
import { isSafeId, resolveInside } from './security/paths';

/**
 * Каталог, в котором лежат аккаунты и листы персонажей.
 *
 * ─── LANDMARK: DATA LAYOUT v2 ───────────────────────────────────────────────
 * Схема хранения (с версии 2):
 *
 *   <data-dir>/users/<uid>/user.json          — профиль (uid неизменяем)
 *   <data-dir>/users/<uid>/characters/<id>.json
 *   <data-dir>/users/<uid>/history/<id>.jsonl  — изменения листа (append-only)
 *   <data-dir>/index/logins.json              — индекс «логин → uid» (производный)
 *   <data-dir>/index/emails.json              — индекс «подтверждённый email → uid»
 *   <data-dir>/tokens.json                    — хэши одноразовых recovery-токенов
 *   <data-dir>/email-tokens.json              — хэши verify/reset-токенов почты
 *   <data-dir>/mail/                          — очередь, отправленные, ключи, события
 *   <data-dir>/sessions.json                  — серверный реестр сессий (jti)
 *   <data-dir>/shares.json                    — хэши токенов гостевых ссылок
 *   <data-dir>/.session-secret                — ключ подписи cookie (0600)
 *   <data-dir>/.lock                          — каталог-мьютекс для операций записи
 *   <data-dir>/.quarantine/                   — копии битых листов + report.jsonl
 *
 * `<uid>` — случайный UUID из `ids.ts`, а не хеш логина. Логин меняется без
 * переноса каталога: достаточно обновить `user.json` и запись в индексе.
 *
 * По умолчанию — `<cwd>/data`; `DCS_DATA_DIR` (абсолютный или относительный)
 * переопределяет путь для тестов и деплоя, когда данные лежат вне проекта.
 * Переменная читается при каждом вызове, поэтому её можно менять в рантайме.
 *
 * Полная схема и операции — `docs/data-storage.md`.
 */
export function getDataDir(): string {
  const fromEnv = process.env.DCS_DATA_DIR;
  if (fromEnv && fromEnv.trim() !== '') {
    return path.resolve(fromEnv.trim());
  }
  return path.join(process.cwd(), 'data');
}

/** Корень всех аккаунтов: `<data-dir>/users`. */
export function getUsersDir(): string {
  return path.join(getDataDir(), 'users');
}

/** Каталог одного пользователя: `<data-dir>/users/<uid>`. */
export function getUserDir(uid: string): string {
  return path.join(getUsersDir(), uid);
}

/** Файл профиля: `<data-dir>/users/<uid>/user.json`. */
export function getUserFile(uid: string): string {
  return path.join(getUserDir(uid), 'user.json');
}

/** Каталог листов: `<data-dir>/users/<uid>/characters`. */
export function getCharactersDir(uid: string): string {
  return path.join(getUserDir(uid), 'characters');
}

/** Каталог истории листов: `<data-dir>/users/<uid>/history`. */
export function getHistoryDir(uid: string): string {
  return path.join(getUserDir(uid), 'history');
}

/**
 * Каталог ручного архива: `<data-dir>/users/<uid>/archive`.
 * Лист лежит здесь, пока владелец не вернёт его или не очистит архив;
 * активный список и квота листов его не видят.
 */
export function getArchiveDir(uid: string): string {
  return path.join(getUserDir(uid), 'archive');
}

/**
 * Файл архивного листа: `archive/<id>.json`. `null` — id небезопасен или
 * путь вышел за каталог архива.
 */
export function getArchiveFile(
  uid: string,
  characterId: string,
): string | null {
  if (!isSafeId(characterId)) return null;
  return resolveInside(getArchiveDir(uid), `${characterId}.json`);
}

/**
 * Каталог корзины листов: `<data-dir>/users/<uid>/trash`.
 * Здесь лежат удалённые листы до истечения срока (`TRASH_RETENTION_DAYS`).
 */
export function getTrashDir(uid: string): string {
  return path.join(getUserDir(uid), 'trash');
}

/** Файл листа в корзине: `trash/<id>.json`; `null` — небезопасный id. */
export function getTrashFile(uid: string, characterId: string): string | null {
  if (!isSafeId(characterId)) return null;
  return resolveInside(getTrashDir(uid), `${characterId}.json`);
}

/**
 * Метаданные записи корзины: `trash/<id>.meta.json`. Отдельный файл, чтобы
 * не добавлять служебные поля в JSON листа и не менять схему редакции.
 */
export function getTrashMetaFile(
  uid: string,
  characterId: string,
): string | null {
  if (!isSafeId(characterId)) return null;
  return resolveInside(getTrashDir(uid), `${characterId}.meta.json`);
}

/**
 * Корень теневых копий удалённых аккаунтов: `<data-dir>/.trash/users`.
 * Каталог намеренно вне `users/`, чтобы восстановление индекса логинов,
 * нормализация профилей и обычные чтения не видели удалённый аккаунт.
 */
export function getAccountTrashDir(): string {
  return path.join(getDataDir(), '.trash', 'users');
}

/**
 * Карантин битых листов: `<data-dir>/.quarantine/<uid>/`.
 * Лежит рядом с `.trash/`, а не внутри `users/<uid>/`: копия не попадает ни в
 * квоту, ни в экспорт, ни в список листов. Оригинал при карантине остаётся на
 * месте — копируем, а не перемещаем.
 */
export function getQuarantineDir(uid?: string): string {
  const base = path.join(getDataDir(), '.quarantine');
  return uid ? path.join(base, uid) : base;
}

/** Отчёт карантина: `<data-dir>/.quarantine/report.jsonl`, одна строка на файл. */
export function getQuarantineReportFile(): string {
  return path.join(getQuarantineDir(), 'report.jsonl');
}

/**
 * Файл истории одного листа: `history/<id>.jsonl`. `null` — id небезопасен
 * или путь вышел за каталог истории (та же защита, что у листа).
 */
export function getHistoryFile(
  uid: string,
  characterId: string,
): string | null {
  if (!isSafeId(characterId)) return null;
  return resolveInside(getHistoryDir(uid), `${characterId}.jsonl`);
}

/** Каталог индексов: `<data-dir>/index`. */
export function getIndexDir(): string {
  return path.join(getDataDir(), 'index');
}

/** Индекс «логин → uid»: `<data-dir>/index/logins.json`. */
export function getLoginIndexFile(): string {
  return path.join(getIndexDir(), 'logins.json');
}

/**
 * Резервы удалённых аккаунтов: `index/reservations.json`. Логин и
 * подтверждённый email из корзины нельзя занять, пока аккаунт не удалён
 * окончательно (docs/data-storage.md).
 */
export function getAccountReservationsFile(): string {
  return path.join(getIndexDir(), 'reservations.json');
}

/**
 * Индекс «подтверждённый contactEmail → uid»: `index/emails.json`.
 * Производный, как и индекс логинов: источник истины — профили с
 * `contactEmailVerifiedAt`. Уникальность подтверждённого адреса проверяется
 * под `withDataLock`.
 */
export function getEmailIndexFile(): string {
  return path.join(getIndexDir(), 'emails.json');
}

/**
 * Одноразовые токены подтверждения и сброса: `<data-dir>/email-tokens.json`.
 * На диске только SHA-256 токена и `emailHash`, не сам адрес.
 */
export function getEmailTokensFile(): string {
  return path.join(getDataDir(), 'email-tokens.json');
}

/** Корень почтового канала: `<data-dir>/mail`. */
export function getMailDir(): string {
  return path.join(getDataDir(), 'mail');
}

/** Очередь к отправке: `mail/outbox/<id>.json`. */
export function getMailOutboxDir(): string {
  return path.join(getMailDir(), 'outbox');
}

/** Взято в работу: `mail/sending/<id>.json` (rename из outbox). */
export function getMailSendingDir(): string {
  return path.join(getMailDir(), 'sending');
}

/** Отправленные метаданные: `mail/sent/<YYYY-MM>/<id>.json`. */
export function getMailSentDir(): string {
  return path.join(getMailDir(), 'sent');
}

/** Неудачные письма для разбора: `mail/failed/<id>.json`, TTL 7 дней. */
export function getMailFailedDir(): string {
  return path.join(getMailDir(), 'failed');
}

/** Ключи идемпотентности: `mail/keys/<sha256>`. */
export function getMailKeysDir(): string {
  return path.join(getMailDir(), 'keys');
}

/** Dev-транспорт `file`: `mail/preview/<id>.eml` (только non-production). */
export function getMailPreviewDir(): string {
  return path.join(getMailDir(), 'preview');
}

/** Аудит отправки без адресов: `mail/events.jsonl`. */
export function getMailEventsFile(): string {
  return path.join(getMailDir(), 'events.jsonl');
}

/** Пауза, счётчики и lastTick: `mail/state.json`. */
export function getMailStateFile(): string {
  return path.join(getMailDir(), 'state.json');
}

/** Каталог-мьютекс: `<data-dir>/.lock` (создаётся/удаляется в data-lock.ts). */
export function getDataLockDir(): string {
  return path.join(getDataDir(), '.lock');
}

/** Каталог настроек приложения: `<data-dir>/settings`. */
export function getSettingsDir(): string {
  return path.join(getDataDir(), 'settings');
}

/** Каталог видимости игр: `<data-dir>/settings/game-catalog.json`. */
export function getGameCatalogFile(): string {
  return path.join(getSettingsDir(), 'game-catalog.json');
}

/**
 * Ключ TOTP, если `DCS_TOTP_KEY` не задан: `<data-dir>/.totp-key` (0600).
 * Файл создаётся при первом включении второго фактора; бэкап data-dir
 * содержит и его, поэтому для раздельного хранения ключа задайте env.
 */
export function getTotpKeyFile(): string {
  return path.join(getDataDir(), '.totp-key');
}

/** Ключ подписи сессионных cookie: `<data-dir>/.session-secret`. */
export function getSessionSecretFile(): string {
  return path.join(getDataDir(), '.session-secret');
}

/**
 * Одноразовые токены восстановления: `<data-dir>/tokens.json`.
 * Ключ записи — хэш токена, сам токен на диске не хранится (см.
 * `src/lib/security/tokens.ts`).
 */
export function getRecoveryTokensFile(): string {
  return path.join(getDataDir(), 'tokens.json');
}

/**
 * Серверный реестр сессий: `<data-dir>/sessions.json`.
 * Cookie хранит только `jti`, а запись можно отозвать (logout, смена пароля,
 * «выйти на всех устройствах»); см. `src/lib/security/sessions.ts`.
 */
export function getSessionsFile(): string {
  return path.join(getDataDir(), 'sessions.json');
}

/**
 * Каталог второй ступени входа: `<data-dir>/security`.
 * Здесь только служебные записи второй ступени (хэши кодов и одноразовые
 * challenge-записи); профили и листы остаются в своих каталогах.
 */
export function getSecurityDir(): string {
  return path.join(getDataDir(), 'security');
}

/**
 * Активные коды входа на почту: `security/email-otp.json`.
 * Хранится только HMAC-хэш кода, срок и счётчик попыток; сам код на диск не
 * попадает (см. `src/lib/security/email-otp-store.ts`).
 */
export function getEmailOtpFile(): string {
  return path.join(getSecurityDir(), 'email-otp.json');
}

/**
 * Живые challenge-записи второй ступени: `security/two-factor-challenges.json`.
 * Подпись cookie самодостаточна, но одноразовость проверяется по записи
 * (см. `src/lib/security/two-factor-challenge.ts`).
 */
export function getTwoFactorChallengesFile(): string {
  return path.join(getSecurityDir(), 'two-factor-challenges.json');
}

/**
 * Служебное состояние процесса, которое не является данными пользователя:
 * `<data-dir>/.state`. Здесь живёт снапшот лимитера; каталог не бэкапится
 * отдельно и может быть потерян без потери аккаунтов.
 */
export function getStateDir(): string {
  return path.join(getDataDir(), '.state');
}

/**
 * Снапшот истории лимитера: `<data-dir>/.state/rate-limit.json`.
 * Нужен, чтобы перезапуск процесса не обнулял счётчики неудачных попыток.
 */
export function getRateLimitStateFile(): string {
  return path.join(getStateDir(), 'rate-limit.json');
}

/**
 * Реестр гостевых ссылок: `<data-dir>/shares.json`.
 * Ключ записи — хэш токена, сам токен на диске не хранится (см.
 * `src/lib/shares.ts`). Одна запись на пару `uid + characterId`.
 */
export function getSharesFile(): string {
  return path.join(getDataDir(), 'shares.json');
}

/**
 * Корень партий: `<data-dir>/parties`. Намеренно вне `users/<uid>`: партию
 * читают несколько аккаунтов, а владелец и участник — разные uid.
 */
export function getPartiesDir(): string {
  return path.join(getDataDir(), 'parties');
}

/**
 * Каталог одной партии: `<data-dir>/parties/<partyId>`.
 * `null` — id небезопасен для пути (как у листов: `..`, `/`, абсолютный путь).
 */
export function getPartyDir(partyId: string): string | null {
  if (!isPartyId(partyId)) return null;
  return resolveInside(getPartiesDir(), partyId);
}

/** Файл партии: `<data-dir>/parties/<partyId>/party.json`; `null` — плохой id. */
export function getPartyFile(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'party.json') : null;
}

/** Заметки мастера: `parties/<id>/notes.json`; `null` — плохой id. */
export function getPartyNotesFile(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'notes.json') : null;
}

/** Общие заметки и раздатки: `parties/<id>/shared.json`. */
export function getPartySharedFile(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'shared.json') : null;
}

/** Именные приглашения: `parties/<id>/invites.json`, отдельно от party.json. */
export function getPartyInvitesFile(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'invites.json') : null;
}

/** Журнал сессий: `parties/<id>/journal.json`. */
export function getPartyJournalFile(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'journal.json') : null;
}

/**
 * Сцены стола: `parties/<id>/scenes/`. Отдельный каталог, а не массив внутри
 * `party.json`: правка одной сцены не переписывает участников и гранты, а
 * битый файл сцены стоит только этой локации.
 */
export function getPartyScenesDir(partyId: string): string | null {
  const dir = getPartyDir(partyId);
  return dir ? path.join(dir, 'scenes') : null;
}

/** Файл сцены: `parties/<id>/scenes/<sceneId>.json`; `null` — плохой id. */
export function getPartySceneFile(
  partyId: string,
  sceneId: string,
): string | null {
  const dir = getPartyScenesDir(partyId);
  if (!dir || !isSceneId(sceneId)) return null;
  return path.join(dir, `${sceneId}.json`);
}

/**
 * Корзина партий: `<data-dir>/.trash/parties`. Отдельно от `users/`: партию
 * удаляет владелец, а читают её несколько аккаунтов. Восстановление —
 * операторское (P3), каталог живёт 14 дней.
 */
export function getPartyTrashDir(): string {
  return path.join(getDataDir(), '.trash', 'parties');
}
