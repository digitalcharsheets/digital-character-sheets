import fs from 'fs/promises';
import type { Dirent } from 'node:fs';

import {
  getUserDir,
  getUserFile,
  getUsersDir,
  isSafeId,
  readThroughCache,
  withDataLock,
  writeJsonAtomic,
} from '@/lib/storage';

import {
  defaultDisplayName,
  isUid,
  normalizeEmail,
  normalizeLogin,
} from './ids';
import { parseLanguage, type Language } from './language';
import { isUserRole, type UserRole } from './user-role';

/**
 * ─── LANDMARK: USER PROFILE SCHEMA v9 ──────────────────────────────────────
 * `users/<uid>/user.json` — источник истины по аккаунту. Текущая версия — 9;
 * профили другой версии не нормализуются и не переписываются: старые данные
 * преобразует скрипт обновления данных, а на неподготовленном data-dir сервер
 * не стартует (preflight). Это же защищает профиль, который записал более
 * новый инстанс.
 *
 * `contactEmail` не участвует в аутентификации: логин остаётся `username`.
 * Адрес почты — отдельный контакт (`contactEmail*`, `pendingContactEmail*`),
 * подтверждение и второй фактор по почте — `contactEmailVerifiedAt`,
 * `emailOtpEnabled*`.
 *
 * Неизвестная роль нормализуется в `user` (fail-closed). На старте приложения
 * шаблон текущей версии проверяется: недостающие поля дописываются
 * значениями по умолчанию, существующие не перезаписываются.
 *
 * Проверка идемпотентна: файл пишется только если после нормализации его
 * содержимое реально изменилось (сравнение JSON до/после). Это важно, потому
 * что `readStoredUser()` нормализует запись в памяти на каждом чтении — без
 * такой проверки мы бы переписывали `user.json` на каждый запрос.
 *
 * Поля, которые НЕЛЬЗЯ придумать (например, `passwordHash`), только
 * репортятся как отсутствующие: администратор может задать пароль через
 * /admin, а вход по пустому хешу и так невозможен.
 */

/**
 * ─── LANDMARK: CHARACTER ORDER ─────────────────────────────────────────────
 * Порядок карточек персонажей — подсказка сортировки в профиле
 * (`user.json#characterOrder`), а не в листе: `rev` и экспорт не меняются.
 * Нормализация живёт рядом со схемой профиля, потому что проверяет его поле.
 */

/** Больше пятисот карточек один человек вряд ли переставляет вручную. */
export const CHARACTER_ORDER_MAX = 500;

/**
 * Привести значение из профиля/запроса к безопасному списку id: только
 * `[A-Za-z0-9_-]`, без дублей, с лимитом. `undefined` — значение не массив
 * (его нельзя трактовать как «порядок»).
 */
export function normalizeCharacterOrder(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (!isSafeId(item) || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
    if (result.length >= CHARACTER_ORDER_MAX) break;
  }
  return result;
}

export const USER_SCHEMA_VERSION = 9;

/** Состояние доставляемости адреса: `bounced` запрещает письма до сброса. */
export type ContactEmailStatus = 'ok' | 'bounced';

/**
 * Откуда взялся `contactEmail`: регистрация, смена логина или ручное
 * добавление. `login-migration` остаётся допустимым значением для данных,
 * где адрес скопирован из email-логина; нормализация его не создаёт.
 */
export type ContactEmailSource =
  'login-registration' | 'login-migration' | 'login-change' | 'manual-add';

function isContactEmailStatus(value: unknown): value is ContactEmailStatus {
  return value === 'ok' || value === 'bounced';
}

function isContactEmailSource(value: unknown): value is ContactEmailSource {
  return (
    value === 'login-registration' ||
    value === 'login-migration' ||
    value === 'login-change' ||
    value === 'manual-add'
  );
}

/** Строка даты, которую можно показать и сравнить; не строгий ISO-парсер. */
function isTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    !Number.isNaN(Date.parse(value))
  );
}

/** Второй фактор: секрет в шифре, `enabledAt` отсутствует до подтверждения. */
export interface StoredTotp {
  /** `v1.<iv>.<tag>.<cipher>`; ключ — `DCS_TOTP_KEY`, AAD — uid. */
  secret: string;
  /** Момент подтверждения; без него TOTP не требуется при входе. */
  enabledAt?: string;
  /** Последний принятый шаг: защита от повторного использования кода. */
  lastStep?: number;
}

export interface StoredUser {
  schemaVersion?: number;
  uid: string;
  username: string;
  displayName: string;
  passwordHash: string;
  /** `'admin'` — доступ к /admin; отсутствие поля трактуется как `'user'`. */
  role?: UserRole;
  /** true — вход запрещён, существующие сессии перестают действовать. */
  isBlocked?: boolean;
  blockedAt?: string | null;
  lastLoginAt?: string;
  /** Пароль сгенерирован при первом запуске — предложить сменить. */
  mustChangePassword?: boolean;
  recoveryPhrase?: string;
  totp?: StoredTotp;
  /** Ключевые хэши одноразовых backup-кодов (сами коды не хранятся). */
  totpBackupCodes?: string[];
  /**
   * Выбранный язык интерфейса. Отсутствие — «язык не выбран»: первый кадр
   * берёт cookie или `Accept-Language`, а не навязанный `en`.
   */
  language?: Language;
  /**
   * Пользовательский порядок карточек (id листов). Отсутствие — порядок по
   * mtime («свежие сверху»); неизвестные id при выдаче игнорируются.
   */
  characterOrder?: string[];
  /**
   * Контакт для писем: нормализованный адрес или отсутствие. Может быть
   * неподтверждённым; вход по нему не выполняется.
   */
  contactEmail?: string;
  /** Момент подтверждения; без него reset/security/service не работают. */
  contactEmailVerifiedAt?: string;
  /** `bounced` — жёсткий отказ RCPT, письма прекращаются до сброса. */
  contactEmailStatus?: ContactEmailStatus;
  /** Источник адреса: регистрация, смена логина или ручное добавление. */
  contactEmailSource?: ContactEmailSource;
  /** Новый email при смене логина; до подтверждения контакт — старый. */
  pendingContactEmail?: string;
  pendingContactEmailRequestedAt?: string;
  /**
   * Второй фактор по почте включён. Почта остаётся контактом, а не логином:
   * вход по-прежнему начинается с пароля.
   */
  emailOtpEnabled?: boolean;
  /** Момент включения; без него флаг не считается подтверждённым. */
  emailOtpEnabledAt?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/** Версия профиля относительно поддерживаемой. */
export type ProfileVersionState = 'current' | 'older' | 'newer';

export interface ParsedUserRecord {
  user: StoredUser;
  /** Какие поля шаблона отсутствовали/были неверного типа. */
  missing: string[];
  /** Изменилось ли содержимое после нормализации (нужно ли писать файл). */
  changed: boolean;
  /** `older`/`newer` — профиль не текущей версии и оставлен без изменений. */
  versionState: ProfileVersionState;
}

/**
 * Привести запись текущей версии к шаблону. Не бросает на мусоре: всё, что
 * можно восстановить, восстанавливается, остальное попадает в `missing`.
 *
 * Профиль другой версии возвращается как есть: старые данные не дотягиваются
 * до шаблона молча (их преобразует скрипт обновления), а более новый профиль
 * мог записать другой инстанс.
 *
 * `fallbackIso` — дата файла (mtime) для отсутствующих `createdAt`/
 * `updatedAt`: так профили без дат сохраняют «возраст» и порядок сортировки
 * в админке, а не выглядят созданными в день обновления.
 */
export function normalizeStoredUser(
  uid: string,
  raw: Record<string, unknown>,
  fallbackIso: string,
): ParsedUserRecord {
  const user = { ...raw } as StoredUser;
  const rawVersion =
    typeof user.schemaVersion === 'number' ? user.schemaVersion : 0;

  /*
    Нормализуем только текущую версию. Старый профиль не переписываем и не
    дотягиваем до шаблона: это работа скрипта обновления. Более новый профиль
    тоже не трогаем — его поля могут быть неизвестны этому инстансу.
  */
  if (rawVersion !== USER_SCHEMA_VERSION) {
    return {
      user,
      missing: [],
      changed: false,
      versionState: rawVersion > USER_SCHEMA_VERSION ? 'newer' : 'older',
    };
  }

  const missing: string[] = [];
  const before = JSON.stringify(user);

  if (user.uid !== uid) {
    missing.push('uid');
    user.uid = uid;
  }

  // Логин — только `username`; legacy-поле `email` логином не считается.
  const login = normalizeLogin(String(user.username ?? ''));
  if (!login) {
    missing.push('username');
  } else if (user.username !== login) {
    missing.push('username');
    user.username = login;
  }

  if (typeof user.displayName !== 'string' || !user.displayName.trim()) {
    missing.push('displayName');
    user.displayName = defaultDisplayName(login || uid);
  }

  if (typeof user.passwordHash !== 'string' || !user.passwordHash) {
    // Хеш не восстанавливаем: пусть аккаунт чинит администратор.
    missing.push('passwordHash');
  }

  if (!isUserRole(user.role)) {
    missing.push('role');
    user.role = 'user';
  }

  if (typeof user.isBlocked !== 'boolean') {
    missing.push('isBlocked');
    user.isBlocked = false;
  }

  if (!user.createdAt) {
    missing.push('createdAt');
    user.createdAt = fallbackIso;
  }

  if (!user.updatedAt) {
    missing.push('updatedAt');
    user.updatedAt = user.createdAt;
  }

  /*
    Язык не «дозаполняем»: отсутствие поля означает «выбор не сделан», и
    первый кадр должен слушать cookie/`Accept-Language`, а не записывать всем
    старым аккаунтам `en`. Невалидное значение (ручная правка, чужая локаль)
    снимаем, чтобы клиент не упал на неизвестном языке.
  */
  if (user.characterOrder !== undefined) {
    const order = normalizeCharacterOrder(user.characterOrder);
    if (order) user.characterOrder = order;
    else {
      missing.push('characterOrder');
      delete user.characterOrder;
    }
  }

  if (user.language !== undefined) {
    const language = parseLanguage(user.language);
    if (language) user.language = language;
    else {
      missing.push('language');
      delete user.language;
    }
  }

  // Контакт для писем: адрес хранится отдельно от логина и из него не
  // выводится — удалённый пользователем контакт не должен «находиться» снова.
  if (user.contactEmail !== undefined) {
    const normalized = normalizeEmail(user.contactEmail);
    if (normalized) {
      if (normalized !== user.contactEmail) {
        missing.push('contactEmail');
        user.contactEmail = normalized;
      }
    } else {
      missing.push('contactEmail');
      delete user.contactEmail;
    }
  }

  if (user.contactEmailSource !== undefined) {
    if (!isContactEmailSource(user.contactEmailSource) || !user.contactEmail) {
      missing.push('contactEmailSource');
      delete user.contactEmailSource;
    }
  }

  if (user.contactEmailStatus !== undefined) {
    if (!isContactEmailStatus(user.contactEmailStatus) || !user.contactEmail) {
      missing.push('contactEmailStatus');
      delete user.contactEmailStatus;
    }
  }

  if (user.contactEmailVerifiedAt !== undefined) {
    if (!user.contactEmail || !isTimestamp(user.contactEmailVerifiedAt)) {
      missing.push('contactEmailVerifiedAt');
      delete user.contactEmailVerifiedAt;
    }
  }

  if (user.pendingContactEmail !== undefined) {
    const normalized = normalizeEmail(user.pendingContactEmail);
    if (normalized) {
      if (normalized !== user.pendingContactEmail) {
        missing.push('pendingContactEmail');
        user.pendingContactEmail = normalized;
      }
    } else {
      missing.push('pendingContactEmail');
      delete user.pendingContactEmail;
    }
  }

  if (user.pendingContactEmailRequestedAt !== undefined) {
    if (
      !user.pendingContactEmail ||
      !isTimestamp(user.pendingContactEmailRequestedAt)
    ) {
      missing.push('pendingContactEmailRequestedAt');
      delete user.pendingContactEmailRequestedAt;
    }
  }

  /*
    Второй фактор по почте. Отсутствие флага означает «выключено»: это не
    выбор пользователя, а состояние без поля, и придумывать включённый второй
    фактор нельзя. Флаг не снимаем, даже если контакт позже пропал: вход в
    таком состоянии закрывается на проверке условий, а тихое выключение
    второго фактора было бы ослаблением защиты без ведома владельца.
  */
  if (typeof user.emailOtpEnabled !== 'boolean') {
    missing.push('emailOtpEnabled');
    user.emailOtpEnabled = false;
  }
  if (user.emailOtpEnabled) {
    if (!isTimestamp(user.emailOtpEnabledAt)) {
      missing.push('emailOtpEnabledAt');
      delete user.emailOtpEnabledAt;
    }
  } else if (user.emailOtpEnabledAt !== undefined) {
    missing.push('emailOtpEnabledAt');
    delete user.emailOtpEnabledAt;
  }

  return {
    user,
    missing,
    changed: JSON.stringify(user) !== before,
    versionState: 'current',
  };
}

/**
 * Прочитать профиль с диска и нормализовать его в памяти.
 * `uid` обязан быть UUID: значение приходит из URL/сессии, а попадает в путь.
 */
export async function readStoredUser(uid: string): Promise<StoredUser | null> {
  if (!isUid(uid)) return null;
  return readThroughCache<StoredUser>(getUserFile(uid), (raw, stat) => {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return normalizeStoredUser(
      uid,
      parsed as Record<string, unknown>,
      new Date(stat.mtimeMs).toISOString(),
    ).user;
  });
}

/** Атомарно записать профиль (каталог создаётся при необходимости). */
export async function writeStoredUser(
  uid: string,
  data: StoredUser,
): Promise<void> {
  await fs.mkdir(getUserDir(uid), { recursive: true });
  // Профиль — источник истины для входа и ролей: предыдущая версия остаётся
  // в `user.json.bak` (одна копия, заменяется следующей записью).
  await writeJsonAtomic(getUserFile(uid), data, { backup: true });
}

export interface ScanUserRecordsResult {
  records: (ParsedUserRecord & { uid: string })[];
  /** Битые/непригодные каталоги и файлы, которые были пропущены. */
  issues: string[];
}

/**
 * Пройти по `users/*` и разобрать все профили. Не бросает: один битый
 * каталог не должен мешать остальным (ни входу, ни админке).
 */
export async function scanUserRecords(): Promise<ScanUserRecordsResult> {
  const records: (ParsedUserRecord & { uid: string })[] = [];
  const issues: string[] = [];

  let entries: Dirent[];
  try {
    entries = await fs.readdir(getUsersDir(), { withFileTypes: true });
  } catch {
    return { records, issues };
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!isUid(entry.name)) {
      issues.push(`users/${entry.name}: имя каталога не является UUID`);
      continue;
    }

    const file = getUserFile(entry.name);
    let raw: string;
    let mtimeIso: string;
    try {
      mtimeIso = (await fs.stat(file)).mtime.toISOString();
      raw = await fs.readFile(file, 'utf8');
    } catch {
      issues.push(`users/${entry.name}: нет user.json`);
      continue;
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        issues.push(`users/${entry.name}: user.json не объект`);
        continue;
      }
      const normalized = normalizeStoredUser(
        entry.name,
        parsed as Record<string, unknown>,
        mtimeIso,
      );
      records.push({ uid: entry.name, ...normalized });
    } catch (error) {
      issues.push(
        `users/${entry.name}: user.json не читается (${error instanceof Error ? error.message : 'unknown'})`,
      );
    }
  }

  return { records, issues };
}

/** Только валидные профили — для админки и поиска активных админов. */
export async function listStoredUsers(): Promise<StoredUser[]> {
  return (await scanUserRecords()).records.map((record) => record.user);
}

export interface NormalizeProfilesReport {
  total: number;
  updated: number;
  issues: string[];
}

function unsupportedProfileIssue(
  record: ParsedUserRecord & { uid: string },
): string {
  const version = record.user.schemaVersion;
  const actual =
    typeof version === 'number' ? `версии ${version}` : 'без версии схемы';
  if (record.versionState === 'newer') {
    return `users/${record.uid}: профиль ${actual} новее поддерживаемой ${USER_SCHEMA_VERSION} — файл не изменён`;
  }
  return `users/${record.uid}: профиль ${actual} не поддерживается (нужна ${USER_SCHEMA_VERSION}) — файл не изменён`;
}

/**
 * Startup-проверка шаблона профилей: недостающие поля профилей текущей
 * версии дописываются значениями по умолчанию. Профили другой версии не
 * нормализуются и не переписываются — о них сообщается в `issues`.
 * Вызывается из `src/instrumentation.ts` при каждом старте/перезапуске
 * сервера.
 */
export async function normalizeUserProfiles(): Promise<NormalizeProfilesReport> {
  const { records, issues } = await scanUserRecords();
  let updated = 0;

  for (const record of records) {
    if (record.versionState !== 'current') {
      issues.push(unsupportedProfileIssue(record));
      continue;
    }
    if (record.missing.includes('passwordHash')) {
      issues.push(
        `users/${record.uid}: отсутствует passwordHash — вход по паролю невозможен`,
      );
    }
    if (!record.changed) continue;

    try {
      // Под локом: нормализация может идти параллельно с записью профиля
      // из другого процесса (несколько инстансов на одном data-dir).
      await withDataLock(() => writeStoredUser(record.uid, record.user));
      updated += 1;
    } catch (error) {
      issues.push(
        `users/${record.uid}: не удалось обновить профиль (${error instanceof Error ? error.message : 'unknown'})`,
      );
    }
  }

  return { total: records.length, updated, issues };
}
