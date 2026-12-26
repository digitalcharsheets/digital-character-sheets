import { randomCrockfordBody } from '@/lib/storage/shared';

import { SCENE_LIMITS } from './limits';
import type { SceneRecord } from './model';
import {
  instantiateTemplateContent,
  parseTemplateContent,
  SceneTemplateError,
  templateToken,
  type SceneTemplateContent,
  type SceneTemplatePayload,
} from './templates';

/**
 * ─── LANDMARK: USER SCENE TEMPLATES ───────────────────────────────────────
 * Пользовательские шаблоны сцены (G5.3): мастер сохраняет текущую сцену как
 * шаблон и переиспользует её при создании следующих сцен. Хранилище —
 * **только localStorage устройства**, ключ по столу:
 * `dcs:scene-templates:<partyId>`. Сервер о шаблонах не знает: API, схемы и
 * `party.json` не меняются, на другое устройство/браузер шаблоны не
 * переезжают, при очистке данных сайта исчезают. Это осознанное ограничение:
 * общие шаблоны — отдельный трек с хранилищем и приватностью.
 *
 * Конверт `{ v: 1, templates: [...] }`; лимит — 20 шаблонов на стол.
 * Чтение никогда не бросает: битый JSON, чужая/будущая версия, недоступный
 * storage и невалидные записи дают пустой список или пропуск записи, а
 * содержимое каждого шаблона проверяется тем же строгим `parseSceneValue`
 * через `parseTemplateContent`, что и встроенные пресеты. Ссылки
 * `memberId`/`characterId` и группы токенов в шаблон не попадают (и снимаются
 * при чтении): шаблон — переносимый контент, а не привязка к листам.
 */

/** Версия конверта localStorage; v1 без режимов читается и поднимается. */
export const SCENE_USER_TEMPLATE_VERSION = 2;
/** Старый конверт v1: содержимое ещё без `wallMode`. */
export const SCENE_USER_TEMPLATE_LEGACY_VERSION = 1;
/** Сколько пользовательских шаблонов держим на один стол. */
export const SCENE_USER_TEMPLATES_LIMIT = 20;
/** Длина названия шаблона — как у имени сцены. */
export const SCENE_USER_TEMPLATE_NAME_MAX = SCENE_LIMITS.nameChars;
/** Длина описания шаблона (подсказка в списке). */
export const SCENE_USER_TEMPLATE_DESCRIPTION_MAX = 160;
/** Префикс ключа localStorage: `dcs:scene-templates:<partyId>`. */
export const SCENE_USER_TEMPLATES_KEY_PREFIX = 'dcs:scene-templates:';

/** Минимальная форма Storage: тесты подменяют её in-memory объектом. */
export type UserTemplateStorage = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem'
>;

/** Сохранённый пользовательский шаблон (без id сцены, порталов и инициативы). */
export interface SceneUserTemplate {
  /** `tpl_` + 10 Crockford base32; уникален в пределах стола. */
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  content: SceneTemplateContent;
}

interface UserTemplatesEnvelope {
  v: typeof SCENE_USER_TEMPLATE_VERSION;
  templates: SceneUserTemplate[];
}

/** Результат операции над списком; при ошибке `templates` — текущее состояние. */
export type UserTemplateMutationReason =
  'limit' | 'invalid' | 'storage' | 'not-found';

export interface UserTemplateMutationResult {
  ok: boolean;
  reason?: UserTemplateMutationReason;
  templates: SceneUserTemplate[];
}

const USER_TEMPLATE_ID_RE = /^tpl_[0-9A-HJKMNP-TV-Z]{10}$/;

/** Сгенерировать id пользовательского шаблона (`tpl_` + 10 Crockford). */
export function newUserTemplateId(): string {
  return `tpl_${randomCrockfordBody(10)}`;
}

export function isUserTemplateId(value: unknown): value is string {
  return typeof value === 'string' && USER_TEMPLATE_ID_RE.test(value);
}

/** Ключ localStorage для шаблонов стола. */
export function userTemplatesKey(partyId: string): string {
  return `${SCENE_USER_TEMPLATES_KEY_PREFIX}${partyId}`;
}

/** localStorage браузера или `null` (SSR, приватный режим, запрет storage). */
export function browserUserTemplateStorage(): UserTemplateStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toIso(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  if (!Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

function trimDescription(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length > SCENE_USER_TEMPLATE_DESCRIPTION_MAX) return null;
  return trimmed;
}

/**
 * Проверить и нормализовать одну запись шаблона. `null` — запись битая
 * (неверный id/имя/даты/содержимое): при чтении она пропускается, а не
 * роняет весь список. Содержимое прогоняется строгим разбором v11; ссылки и
 * группы токенов снимаются, чтобы даже отредактированный вручную storage не
 * принёс их в новую сцену.
 */
export function normalizeUserTemplate(
  value: unknown,
  options: { legacyContent?: boolean } = {},
): SceneUserTemplate | null {
  if (!isRecord(value)) return null;
  if (!isUserTemplateId(value.id)) return null;
  if (typeof value.name !== 'string') return null;
  const name = value.name.trim();
  if (name === '' || name.length > SCENE_USER_TEMPLATE_NAME_MAX) return null;
  const description = trimDescription(value.description);
  if (description === null) return null;
  const createdAt = toIso(value.createdAt);
  const updatedAt = toIso(value.updatedAt);
  if (!createdAt || !updatedAt) return null;
  const content = parseTemplateContent(value.content, {
    legacy: options.legacyContent === true,
  });
  if (!content) return null;
  return {
    id: value.id,
    name,
    ...(description === undefined ? {} : { description }),
    createdAt,
    updatedAt,
    content: {
      ...content,
      tokens: content.tokens.map(templateToken),
    },
  };
}

/**
 * Собрать пользовательский шаблон из сцены («Сохранить как шаблон»):
 * переносятся сетка, фон, фактура, примитивы и токены; порталы, инициатива,
 * привязки к листам/участникам, группы токенов и имя главы/локации — нет.
 * `name` по умолчанию — имя сцены, `description` необязателен. Содержимое
 * проверяется строгим разбором v11: legacy-сцену с off-grid геометрией
 * шаблоном не сохранить (иначе PATCH новой сцены её бы отверг).
 */
export function userTemplateFromScene(
  scene: Pick<
    SceneRecord,
    'name' | 'grid' | 'background' | 'texture' | 'primitives' | 'tokens'
  >,
  options: {
    name?: string;
    description?: string;
    id?: string;
    now?: string | Date;
  } = {},
): SceneUserTemplate {
  const name = (options.name ?? scene.name).trim();
  if (name === '') {
    throw new SceneTemplateError('invalid-name', 'template name is empty');
  }
  if (name.length > SCENE_USER_TEMPLATE_NAME_MAX) {
    throw new SceneTemplateError(
      'invalid-name',
      `template name is longer than ${SCENE_USER_TEMPLATE_NAME_MAX} characters`,
    );
  }
  const description = trimDescription(options.description);
  if (description === null) {
    throw new SceneTemplateError(
      'invalid-description',
      `template description is longer than ${SCENE_USER_TEMPLATE_DESCRIPTION_MAX} characters`,
    );
  }
  const id = options.id ?? newUserTemplateId();
  if (!isUserTemplateId(id)) {
    throw new SceneTemplateError('invalid-id', 'template id is invalid');
  }
  const now = options.now === undefined ? new Date() : new Date(options.now);
  if (!Number.isFinite(now.getTime())) {
    throw new SceneTemplateError('invalid-content', 'template date is invalid');
  }
  const iso = now.toISOString();
  const content = parseTemplateContent({
    grid: scene.grid,
    background: scene.background,
    texture: scene.texture,
    primitives: structuredClone(scene.primitives),
    tokens: structuredClone(scene.tokens).map(templateToken),
  });
  if (!content) {
    throw new SceneTemplateError(
      'invalid-content',
      'scene content is not a valid scene template',
    );
  }
  return {
    id,
    name,
    ...(description === undefined ? {} : { description }),
    createdAt: iso,
    updatedAt: iso,
    content,
  };
}

/**
 * Прочитать шаблоны стола. Никогда не бросает: нет ключа, битый JSON,
 * неверная версия конверта, недоступный storage → `[]`; битые записи
 * пропускаются; дубли id сохраняют первую запись; лишние сверх лимита
 * отбрасываются.
 */
export function readUserTemplates(
  storage: UserTemplateStorage | null | undefined,
  partyId: string,
): SceneUserTemplate[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(userTemplatesKey(partyId));
  } catch {
    return [];
  }
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (!isRecord(parsed)) return [];
  const version = parsed.v;
  if (
    version !== SCENE_USER_TEMPLATE_VERSION &&
    version !== SCENE_USER_TEMPLATE_LEGACY_VERSION
  ) {
    return [];
  }
  const legacyContent = version === SCENE_USER_TEMPLATE_LEGACY_VERSION;
  if (!Array.isArray(parsed.templates)) return [];
  const templates: SceneUserTemplate[] = [];
  const seen = new Set<string>();
  for (const entry of parsed.templates) {
    const template = normalizeUserTemplate(entry, { legacyContent });
    if (!template || seen.has(template.id)) continue;
    seen.add(template.id);
    templates.push(template);
    if (templates.length >= SCENE_USER_TEMPLATES_LIMIT) break;
  }
  return templates;
}

/**
 * Записать список шаблонов. Невалидные записи отбрасываются, лишние сверх
 * лимита — отсекаются; ошибка storage (квота/приватный режим) возвращает
 * `false`, а не бросает. Пустой список пишется как пустой конверт.
 */
export function writeUserTemplates(
  storage: UserTemplateStorage | null | undefined,
  partyId: string,
  templates: readonly SceneUserTemplate[],
): boolean {
  if (!storage) return false;
  const normalized: SceneUserTemplate[] = [];
  const seen = new Set<string>();
  for (const entry of templates) {
    const template = normalizeUserTemplate(entry);
    if (!template || seen.has(template.id)) continue;
    seen.add(template.id);
    normalized.push(template);
    if (normalized.length >= SCENE_USER_TEMPLATES_LIMIT) break;
  }
  const envelope: UserTemplatesEnvelope = {
    v: SCENE_USER_TEMPLATE_VERSION,
    templates: normalized,
  };
  try {
    storage.setItem(userTemplatesKey(partyId), JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/**
 * Добавить шаблон (новый — в начало списка, как самый свежий) или заменить
 * существующий с тем же id. При заполненном лимите новый шаблон отклоняется
 * (`limit`), а не вытесняет старый. Невалидный шаблон — `invalid`.
 */
export function addUserTemplate(
  storage: UserTemplateStorage | null | undefined,
  partyId: string,
  template: unknown,
): UserTemplateMutationResult {
  const normalized = normalizeUserTemplate(template);
  const current = readUserTemplates(storage, partyId);
  if (!normalized) {
    return { ok: false, reason: 'invalid', templates: current };
  }
  const existingIndex = current.findIndex(
    (entry) => entry.id === normalized.id,
  );
  let next: SceneUserTemplate[];
  if (existingIndex >= 0) {
    next = current.map((entry, index) =>
      index === existingIndex ? normalized : entry,
    );
  } else {
    if (current.length >= SCENE_USER_TEMPLATES_LIMIT) {
      return { ok: false, reason: 'limit', templates: current };
    }
    next = [normalized, ...current];
  }
  if (!writeUserTemplates(storage, partyId, next)) {
    return { ok: false, reason: 'storage', templates: current };
  }
  return { ok: true, templates: next };
}

/** Удалить шаблон по id; отсутствие — `not-found` (не ошибка хранилища). */
export function removeUserTemplate(
  storage: UserTemplateStorage | null | undefined,
  partyId: string,
  id: string,
): UserTemplateMutationResult {
  const current = readUserTemplates(storage, partyId);
  const next = current.filter((entry) => entry.id !== id);
  if (next.length === current.length) {
    return { ok: false, reason: 'not-found', templates: current };
  }
  if (!writeUserTemplates(storage, partyId, next)) {
    return { ok: false, reason: 'storage', templates: current };
  }
  return { ok: true, templates: next };
}

/** Очистить все шаблоны стола (удаляет ключ, а не пишет пустой конверт). */
export function clearUserTemplates(
  storage: UserTemplateStorage | null | undefined,
  partyId: string,
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(userTemplatesKey(partyId));
    return true;
  } catch {
    return false;
  }
}

/**
 * Собрать payload новой сцены из пользовательского шаблона: новые id
 * примитивов/токенов/групп, содержимое перепроверяется строгим разбором.
 * `name` по умолчанию — название шаблона.
 */
export function instantiateUserTemplate(
  template: SceneUserTemplate,
  options: { name?: string } = {},
): SceneTemplatePayload {
  const content = parseTemplateContent(template.content);
  if (!content) {
    throw new SceneTemplateError(
      'invalid-content',
      'user template content is not valid',
    );
  }
  return instantiateTemplateContent(content, {
    name: options.name ?? template.name,
  });
}
