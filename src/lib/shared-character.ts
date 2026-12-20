import { cache } from 'react';

import {
  groupHistorySessions,
  readHistory,
  resolveShareToken,
} from '@/lib/characters';
import {
  type HistoryChange,
  type HistorySession,
  type SharedHistoryPage,
  type StoredValue,
} from '@/lib/characters/shared';

import { getCharacterFromServer } from './characters';
import { logFailure } from './log';
import {
  DEFAULT_SHARE_PERMISSIONS,
  SHARE_PERMISSION_KEYS,
  type SharePermissions,
} from './share-permissions';
import type { Character } from './types';

/**
 * ─── LANDMARK: SHARED CHARACTER ─────────────────────────────────────────────
 * Гостевой лист готовит сервер: токен → запись реестра → лист с диска. В
 * HTML/RSC не должно попасть ничего, кроме данных самого листа и только тех
 * необязательных разделов, которые владелец разрешил: `userId` и служебные
 * `__*` вычищаются рекурсивно, а заметки, предыстория и журнал заданий
 * вырезаются до рендера. История — необязательная часть ссылки; её значения
 * проходят тот же sanitize и тот же фильтр по правам, иначе выключенные
 * заметки утекали бы через старые значения.
 *
 * Функция серверная: `shares.ts` читает data-dir и профиль владельца.
 */
const SHARE_HISTORY_MAX_SESSIONS = 20;
const SHARE_HISTORY_MAX_CHANGES = 500;

/**
 * Поля-заметки внутри листа (не диалог «Заметки»): их закрывает право
 * `sheetNotes`. Кроме вложенных `notes` это специальные поля редакций:
 * `statNotes` (заметки характеристик), `hitPointsNotes` и `hpTracking`
 * (заметки/трекинг HP). Список общий для payload и истории, чтобы сервер и
 * журнал не расходились в том, что считается заметкой на листе.
 */
const INLINE_NOTE_FIELDS = new Set([
  'notes',
  'statNotes',
  'hitPointsNotes',
  'hpTracking',
]);

function permissionsCacheKey(permissions: SharePermissions): string {
  return SHARE_PERMISSION_KEYS.map((key) =>
    permissions[key] ? '1' : '0',
  ).join('');
}

/**
 * Копия значения без uid/служебных полей и без разделов, закрытых ссылкой.
 * `depth === 0` — корень листа: здесь `notes`/`noteTabs` относятся к диалогу
 * заметок, а вложенные `notes` — к элементам листа (предметы, ресурсы).
 */
function copyForShare(
  value: unknown,
  permissions: SharePermissions,
  depth: number,
  insideQuests = false,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) =>
      copyForShare(item, permissions, depth + 1, insideQuests),
    );
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (key === 'userId' || key.startsWith('__')) continue;

      // Заметки внутри `questLog` принадлежат журналу заданий, а не листу:
      // выключение `sheetNotes` не должно вычищать содержимое разрешённых
      // квестов.
      const childInsideQuests = insideQuests || key === 'questLog';

      if (depth === 0 && !permissions.notes) {
        if (key === 'notes' || key === 'noteTabs') continue;
      } else if (
        key === 'notes' &&
        depth > 0 &&
        !permissions.sheetNotes &&
        !insideQuests
      ) {
        // Заметки внутри элементов листа; заметки квеста остаются, пока
        // разрешён журнал заданий.
        continue;
      }
      // Специальные поля-заметки встречаются и в корне, и во вложенных
      // сущностях (например, у спутников D&D): закрываем их на любой глубине.
      if (
        key !== 'notes' &&
        INLINE_NOTE_FIELDS.has(key) &&
        !permissions.sheetNotes
      ) {
        continue;
      }
      if (!permissions.backstory && key === 'backstory') continue;
      if (!permissions.quests && key === 'questLog') continue;

      result[key] = copyForShare(
        child,
        permissions,
        depth + 1,
        childInsideQuests,
      );
    }
    return result;
  }
  return value;
}

/**
 * Кэш очищенных копий: `getCharacterFromServer` возвращает один и тот же
 * объект, пока файл не изменился, поэтому повторные гостевые запросы не
 * копируют большой лист заново. Внешний ключ — объект листа (WeakMap),
 * внутренний — набор прав: у одной и той же версии листа могут быть ссылки
 * с разной видимостью. После сохранения кэш чтения отдаёт новый объект.
 */
const sanitizedForShare = new WeakMap<Character, Map<string, Character>>();

/** Копия листа без uid/служебных полей и без закрытых разделов. */
export function sanitizeCharacterForShare(
  character: Character,
  permissions: SharePermissions = DEFAULT_SHARE_PERMISSIONS,
): Character {
  const cacheKey = permissionsCacheKey(permissions);
  let byPermissions = sanitizedForShare.get(character);
  if (!byPermissions) {
    byPermissions = new Map();
    sanitizedForShare.set(character, byPermissions);
  }
  const cached = byPermissions.get(cacheKey);
  if (cached) return cached;

  const sanitized = copyForShare(character, permissions, 0) as Character;
  byPermissions.set(cacheKey, sanitized);
  return sanitized;
}

/**
 * Заменить значение поля в обрезанном preview: распарсить его нельзя.
 * Кроме примитивов поддерживаем плоские объекты (`statNotes` — карта строка →
 * строка) и режем незакрытый объект до конца preview: лучше потерять хвост
 * превью, чем показать гостю заметку.
 */
function redactPreviewKey(preview: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const valuePattern =
    '("(?:[^"\\\\]|\\\\.)*"|null|true|false|-?\\d+(?:\\.\\d+)?|\\{(?:[^{}]|\\{[^{}]*\\})*\\}|\\[[^\\]]*\\])';
  let result = preview.replace(
    new RegExp(`"${escaped}"\\s*:\\s*${valuePattern}`, 'g'),
    `"${key}":"[redacted]"`,
  );
  result = result.replace(
    new RegExp(`"${escaped}"\\s*:\\s*\\{[\\s\\S]*$`),
    `"${key}":"[redacted]"`,
  );
  return result;
}

function stripPrivatePreview(
  preview: string,
  permissions: SharePermissions,
  inlineNotes: boolean,
): string {
  // preview — это JSON.stringify объекта, обрезанный по лимиту: uid и __* могут
  // оказаться в начале строки. Полноценно распарсить обрезанный JSON нельзя,
  // поэтому вырезаем именно пары служебных полей.
  let result = preview
    .replace(
      /"userId"\s*:\s*("(?:[^"\\]|\\.)*"|null|true|false|-?\d+(?:\.\d+)?)/g,
      '"userId":"[redacted]"',
    )
    .replace(
      /"__[A-Za-z0-9_]*"\s*:\s*("(?:[^"\\]|\\.)*"|null|true|false|-?\d+(?:\.\d+)?)/g,
      '"__redacted":"[redacted]"',
    );

  if (!permissions.notes) result = redactPreviewKey(result, 'noteTabs');
  if (!permissions.backstory) result = redactPreviewKey(result, 'backstory');
  if (!permissions.quests) result = redactPreviewKey(result, 'questLog');
  if (inlineNotes) {
    for (const key of INLINE_NOTE_FIELDS) {
      result = redactPreviewKey(result, key);
    }
  }
  return result;
}

function sanitizeStoredValue(
  value: StoredValue,
  permissions: SharePermissions,
  inlineNotes: boolean,
  insideQuests: boolean,
): StoredValue {
  return {
    ...value,
    ...(value.value !== undefined
      ? { value: copyForShare(value.value, permissions, 1, insideQuests) }
      : {}),
    ...(value.preview !== undefined
      ? {
          preview: stripPrivatePreview(value.preview, permissions, inlineNotes),
        }
      : {}),
  };
}

/** Корень пути изменения; `undefined` у старых/revision-записей без пути. */
function changeRoot(change: HistoryChange): string {
  return (change.path ?? '').split('.')[0] ?? '';
}

/**
 * Изменение касается закрытого раздела. Отдельно различаем верхнеуровневые
 * `notes`/`noteTabs` (право `notes`) и `notes` внутри элементов (право
 * `sheetNotes`): иначе выключение заметок на листе прятало бы и диалог.
 */
function isDeniedChange(
  change: HistoryChange,
  permissions: SharePermissions,
): boolean {
  const root = changeRoot(change);
  const path = change.path ?? '';
  const lastSegment = path.split('.').pop() ?? '';
  const field = change.field ?? '';

  if (root === 'notes' || root === 'noteTabs') return !permissions.notes;
  if (root === 'backstory') return !permissions.backstory;
  // questLog закрывается правом quests целиком; при включённом праве заметки
  // квеста остаются, даже если sheetNotes выключен.
  if (root === 'questLog') return !permissions.quests;
  if (permissions.sheetNotes) return false;

  // Заметки на листе: statNotes/hitPointsNotes/hpTracking на корне или в
  // элементах (поле/последний сегмент пути), плюс вложенные notes.
  if (INLINE_NOTE_FIELDS.has(root)) return true;
  if (INLINE_NOTE_FIELDS.has(field)) return true;
  return path.includes('.') && INLINE_NOTE_FIELDS.has(lastSegment);
}

/**
 * Значения истории могут содержать `userId`/`__*` из старых вложенных
 * объектов. Подписи и пути приходят из кода плагина/схемы, их не трогаем.
 * Изменения закрытых разделов удаляются целиком: гостю не нужен даже факт
 * «здесь что-то было».
 */
export function sanitizeHistoryForShare(
  sessions: HistorySession[],
  permissions: SharePermissions = DEFAULT_SHARE_PERMISSIONS,
): HistorySession[] {
  return sessions
    .map((session) => ({
      ...session,
      changes: session.changes
        .filter((change) => !isDeniedChange(change, permissions))
        .map((change): HistoryChange => {
          const root = changeRoot(change);
          const insideQuests = root === 'questLog';
          const inlineNotes =
            !permissions.sheetNotes &&
            root !== 'notes' &&
            root !== 'noteTabs' &&
            !insideQuests;
          return {
            ...change,
            ...(change.before !== undefined
              ? {
                  before: sanitizeStoredValue(
                    change.before,
                    permissions,
                    inlineNotes,
                    insideQuests,
                  ),
                }
              : {}),
            ...(change.after !== undefined
              ? {
                  after: sanitizeStoredValue(
                    change.after,
                    permissions,
                    inlineNotes,
                    insideQuests,
                  ),
                }
              : {}),
            ...(change.values !== undefined
              ? {
                  values: change.values.map((value) =>
                    sanitizeStoredValue(
                      value,
                      permissions,
                      inlineNotes,
                      insideQuests,
                    ),
                  ),
                }
              : {}),
          };
        }),
    }))
    .filter(
      (session) => session.changes.length > 0 || session.markers.length > 0,
    );
}

async function readSharedHistory(
  uid: string,
  characterId: string,
  permissions: SharePermissions,
): Promise<SharedHistoryPage> {
  const stored = await readHistory(uid, characterId);
  const grouped = groupHistorySessions(stored.revisions);
  // Сначала убираем закрытые разделы, потом ограничиваем объём: иначе
  // двадцать последних сессий могли оказаться заметками, которые ссылке
  // запрещены, и гость не увидел бы ни одной разрешённой.
  const allowed = sanitizeHistoryForShare(grouped, permissions);
  const selected: HistorySession[] = [];
  let changeCount = 0;

  for (const session of allowed) {
    if (selected.length >= SHARE_HISTORY_MAX_SESSIONS) break;
    if (
      selected.length > 0 &&
      changeCount + session.changes.length > SHARE_HISTORY_MAX_CHANGES
    ) {
      break;
    }
    selected.push(session);
    changeCount += session.changes.length;
  }

  return {
    sessions: selected,
    totalSessions: grouped.length,
    totalRevisions: stored.revisions.length,
    storage: {
      truncated: stored.truncated,
      oldestAt: stored.oldestAt,
    },
  };
}

export interface ResolvedSharedSheet {
  character: Character;
  history: SharedHistoryPage | null;
  /** Имя владельца для плашки гостевой страницы; uid и логин не отдаём. */
  ownerName: string;
  /** Что именно владелец разрешил показывать по этой ссылке. */
  permissions: SharePermissions;
}

/**
 * Резолв гостевой ссылки: токен → uid/characterId → нормализованный лист,
 * урезанный по правам, и (если владелец включил флаг) история, отфильтрованная
 * теми же правами. `null` — ссылка недействительна или листа больше нет.
 */
export async function resolveSharedSheet(
  token: string,
): Promise<ResolvedSharedSheet | null> {
  const share = await resolveShareToken(token);
  if (!share) return null;

  const character = await getCharacterFromServer(share.uid, share.characterId);
  if (!character) return null;

  let history: SharedHistoryPage | null = null;
  if (share.includeHistory) {
    try {
      history = await readSharedHistory(
        share.uid,
        share.characterId,
        share.permissions,
      );
    } catch (error) {
      // История не должна закрывать доступ к листу: ссылка остаётся рабочей.
      logFailure('share.history_read.failed', error, {
        characterId: share.characterId,
        uid: share.uid,
      });
    }
  }

  return {
    character: sanitizeCharacterForShare(character, share.permissions),
    history,
    ownerName: share.ownerName,
    permissions: share.permissions,
  };
}

/**
 * Резолв ссылки с дедупликацией в пределах запроса: root layout выбирает
 * словарь активного плагина, а страница рендерит тот же лист — второй резолв
 * бесплатный.
 */
export const resolveSharedSheetCached = cache(resolveSharedSheet);

/** Совместимый резолв только листа (метаданные/старые вызовы). */
export async function resolveSharedCharacter(
  token: string,
): Promise<Character | null> {
  return (await resolveSharedSheet(token))?.character ?? null;
}
