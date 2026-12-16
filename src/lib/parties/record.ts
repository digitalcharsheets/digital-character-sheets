import { isUid } from '@/lib/ids';
import {
  DEFAULT_SHARE_PERMISSIONS,
  normalizeSharePermissions,
  parseSharePermissions,
  type SharePermissions,
} from '@/lib/share-permissions';
import { isSafeId } from '@/lib/storage';
import {
  isGrantId,
  isMemberId,
  isPartyId,
  isSceneId,
  newMemberId,
  newPartyId,
} from '@/lib/storage/shared';

import {
  isInviteHash,
  isInviteMaxUses,
  isInviteUses,
  isValidIsoDate,
} from './invite-fields';
import {
  normalizeChapter,
  normalizeLocation,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from './layout';
import { PARTY_LIMITS } from './limits';
import { isRecord, isValidDate, toIso, trimmedText } from './record-helpers';
import type {
  PartyGrantKind,
  PartyGrantMode,
  PartyRole,
  PartySettings,
} from './types';

/**
 * ─── LANDMARK: PARTY RECORD ───────────────────────────────────────────────
 * Серверная запись партии (`party.json`). Наружу она не отдаётся: uid
 * владельца и участников остаются здесь, клиент получает `member.id` и
 * отдельные публичные типы (`types.ts`).
 *
 * `normalizePartyRecord` — единственный вход для прочитанного файла: он
 * собирает объект заново по allowlist, поэтому лишние поля из ручной правки
 * не попадут ни в память, ни в следующий ответ. Битые записи участников и
 * грантов отбрасываются по одной: один испорченный грант не должен скрывать
 * всю партию, а невалидный грант не даёт доступа (fail closed).
 *
 * Смысловые инварианты (`active` один на участника, дубль `(party, character)`,
 * лимиты) проверяются на записи в `grants.ts`; чтение лишь чинит дубли
 * детерминированно, чтобы «Мой персонаж» не зависел от порядка файла.
 */

/** Ошибка входных данных создания; код уходит в API как `reason`. */
export type PartyValidationCode =
  | 'invalid_name'
  | 'invalid_description'
  | 'invalid_system'
  | 'invalid_owner'
  | 'invalid_settings';

export class PartyValidationError extends Error {
  readonly code: PartyValidationCode;

  constructor(code: PartyValidationCode) {
    super(`Invalid party input: ${code}`);
    this.name = 'PartyValidationError';
    this.code = code;
  }
}

export interface PartyMemberRecord {
  /** `m_…`; наружу отдаётся вместо uid. */
  id: string;
  /** uid аккаунта; только сервер. */
  uid: string;
  role: PartyRole;
  /** Снимок имени на момент входа; актуальное имя подставляет access-слой. */
  displayName: string;
  joinedAt: string;
}

export interface PartyGrantRecord {
  id: string;
  memberId: string;
  characterId: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
  kind: PartyGrantKind;
  /** Один активный PC-грант на участника: «Мой персонаж» однозначен. */
  active: boolean;
  /** Для NPC: показывать ли визитку игрокам. Для PC всегда `false`. */
  visibleToPlayers: boolean;
  updatedAt: string;
}

export interface PartyInviteRecord {
  /** HMAC-SHA256; сам код на диск не попадает. */
  hash: string;
  createdAt: string;
  expiresAt: string;
  uses: number;
  maxUses: number;
}

/**
 * Дисплейная ссылка стола. Сам токен не хранится: иначе копия `party.json`
 * открывала бы экран игроков без ведома мастера.
 */
export interface PartyDisplayRecord {
  /** SHA-256 токена в hex. */
  hash: string;
  createdAt: string;
  /** `null` — до отзыва. */
  expiresAt: string | null;
}

/** Текущая схема записи стола; другие версии рантайм не принимает. */
export const PARTY_SCHEMA_VERSION = 2;

/**
 * Следующая схема (LOCATIONS): к столу добавляются главы и локации. Рантайм
 * переключается на неё вместе с миграцией; до этого нормализатор v3 живёт
 * рядом с v2 (D21).
 */
export const PARTY_SCHEMA_VERSION_V3 = 3;

export interface PartyRecordV1 {
  v: 2;
  id: string;
  name: string;
  description: string;
  /** Редакция обязательна и не меняется после создания. */
  systemId: string;
  ownerUid: string;
  createdAt: string;
  updatedAt: string;
  /** Версия самой записи (PATCH/If-Match). */
  rev: number;
  /** Отдельная версия грантов: автосохранение заметок её не двигает. */
  grantsRev: number;
  /**
   * Версия сцен. Правка карты не двигает `rev`, иначе чужой `If-Match` на
   * переименование стола ломался бы от каждого перетаскивания токена; экран
   * игроков следит именно за этим счётчиком.
   */
  scenesRev: number;
  /** Активная сцена — одна на стол; `undefined` — ещё ни одна не выбрана. */
  activeSceneId?: string;
  /** Порядок сцен для списка мастера (id в нужном порядке). */
  sceneOrder?: string[];
  /**
   * Read-only ссылка для экрана игроков: на диске только SHA-256 токена.
   * `undefined` — ссылка не выпущена или отозвана.
   */
  display?: PartyDisplayRecord;
  archivedAt?: string;
  /** uid владельца, который архивировал; только сервер. */
  archivedBy?: string;
  members: PartyMemberRecord[];
  grants: PartyGrantRecord[];
  invite: PartyInviteRecord | null;
  settings: PartySettings;
}

const DEFAULT_PARTY_SETTINGS: PartySettings = {
  playersSeeRoster: true,
  // Чужие PC по умолчанию скрыты: игрок видит свои листы и видимых NPC.
  playersSeeOtherCharacters: false,
  playersSeeHandouts: true,
  playersSeeJournal: true,
  defaultGrant: {
    mode: 'sheet',
    permissions: { ...DEFAULT_SHARE_PERMISSIONS },
  },
};

function isPartyRole(value: unknown): value is PartyRole {
  return value === 'gm' || value === 'player';
}

function isGrantMode(value: unknown): value is PartyGrantMode {
  return value === 'sheet' || value === 'summary';
}

function isGrantKind(value: unknown): value is PartyGrantKind {
  return value === 'pc' || value === 'npc';
}

/** Настройки из файла: битое поле чинится, партия остаётся читаемой. */
function normalizeSettings(value: unknown): PartySettings {
  if (!isRecord(value)) {
    return {
      playersSeeRoster: DEFAULT_PARTY_SETTINGS.playersSeeRoster,
      playersSeeOtherCharacters:
        DEFAULT_PARTY_SETTINGS.playersSeeOtherCharacters,
      playersSeeHandouts: DEFAULT_PARTY_SETTINGS.playersSeeHandouts,
      playersSeeJournal: DEFAULT_PARTY_SETTINGS.playersSeeJournal,
      defaultGrant: {
        mode: DEFAULT_PARTY_SETTINGS.defaultGrant.mode,
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
      },
    };
  }

  const rawGrant = isRecord(value.defaultGrant) ? value.defaultGrant : {};
  return {
    playersSeeRoster: value.playersSeeRoster !== false,
    playersSeeOtherCharacters: value.playersSeeOtherCharacters === true,
    playersSeeHandouts: value.playersSeeHandouts !== false,
    playersSeeJournal: value.playersSeeJournal !== false,
    defaultGrant: {
      mode: isGrantMode(rawGrant.mode) ? rawGrant.mode : 'sheet',
      permissions: normalizeSharePermissions(rawGrant.permissions),
    },
  };
}

/** Строгая проверка настроек из тела запроса: опечатка — это 400, не default. */
export function parsePartySettings(value: unknown): PartySettings {
  if (value === undefined) return normalizeSettings(undefined);
  if (!isRecord(value)) throw new PartyValidationError('invalid_settings');

  let defaultGrant: PartySettings['defaultGrant'] = {
    mode: 'sheet',
    permissions: { ...DEFAULT_SHARE_PERMISSIONS },
  };
  if (value.defaultGrant !== undefined) {
    const raw = value.defaultGrant;
    if (!isRecord(raw)) throw new PartyValidationError('invalid_settings');
    const mode = raw.mode === undefined ? 'sheet' : raw.mode;
    if (!isGrantMode(mode)) throw new PartyValidationError('invalid_settings');
    const permissions =
      raw.permissions === undefined
        ? { ...DEFAULT_SHARE_PERMISSIONS }
        : parseSharePermissions(raw.permissions);
    if (!permissions) throw new PartyValidationError('invalid_settings');
    defaultGrant = { mode, permissions };
  }

  const booleanFields = [
    'playersSeeRoster',
    'playersSeeOtherCharacters',
    'playersSeeHandouts',
    'playersSeeJournal',
  ] as const;
  for (const field of booleanFields) {
    if (value[field] !== undefined && typeof value[field] !== 'boolean') {
      throw new PartyValidationError('invalid_settings');
    }
  }

  return {
    playersSeeRoster: value.playersSeeRoster !== false,
    playersSeeOtherCharacters: value.playersSeeOtherCharacters === true,
    playersSeeHandouts: value.playersSeeHandouts !== false,
    playersSeeJournal: value.playersSeeJournal !== false,
    defaultGrant,
  };
}

function normalizeMember(value: unknown): PartyMemberRecord | null {
  if (!isRecord(value)) return null;
  if (!isMemberId(value.id) || !isUid(value.uid)) return null;
  if (!isPartyRole(value.role)) return null;
  const displayName = trimmedText(value.displayName);
  if (!displayName || displayName.length > PARTY_LIMITS.nameChars) return null;
  if (!isValidDate(value.joinedAt)) return null;

  return {
    id: value.id,
    uid: value.uid,
    role: value.role,
    displayName,
    joinedAt: toIso(value.joinedAt),
  };
}

function normalizeGrant(
  value: unknown,
  memberIds: ReadonlySet<string>,
): PartyGrantRecord | null {
  if (!isRecord(value)) return null;
  if (!isGrantId(value.id)) return null;
  if (typeof value.memberId !== 'string' || !memberIds.has(value.memberId)) {
    return null;
  }
  if (!isSafeId(value.characterId)) return null;
  if (!isGrantMode(value.mode) || !isGrantKind(value.kind)) return null;
  if (!isValidDate(value.updatedAt)) return null;

  return {
    id: value.id,
    memberId: value.memberId,
    characterId: value.characterId,
    mode: value.mode,
    permissions: normalizeSharePermissions(value.permissions),
    kind: value.kind,
    active: value.active === true,
    visibleToPlayers: value.visibleToPlayers === true,
    updatedAt: toIso(value.updatedAt),
  };
}

function normalizeInvite(value: unknown): PartyInviteRecord | null {
  if (!isRecord(value)) return null;
  if (!isInviteHash(value.hash)) return null;
  if (!isValidIsoDate(value.createdAt) || !isValidIsoDate(value.expiresAt)) {
    return null;
  }
  if (!isInviteUses(value.uses) || !isInviteMaxUses(value.maxUses)) {
    return null;
  }

  return {
    hash: value.hash,
    createdAt: toIso(value.createdAt),
    expiresAt: toIso(value.expiresAt),
    uses: value.uses,
    maxUses: value.maxUses,
  };
}

const DISPLAY_HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Дисплейная ссылка из файла: битая запись не делает партию нечитаемой —
 * экран игроков просто закрыт (fail closed).
 */
function normalizeDisplay(value: unknown): PartyDisplayRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.hash !== 'string' || !DISPLAY_HASH_RE.test(value.hash)) {
    return null;
  }
  if (!isValidDate(value.createdAt)) return null;
  const expiresAt = value.expiresAt ?? null;
  if (expiresAt !== null && !isValidDate(expiresAt)) return null;
  return {
    hash: value.hash,
    createdAt: toIso(value.createdAt),
    expiresAt: expiresAt === null ? null : toIso(expiresAt),
  };
}

/** Стол v3: главы и локации в `party.json`; `folder` у сцен уходит. */
export interface PartyRecordV3 extends Omit<PartyRecordV1, 'v'> {
  v: 3;
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
}

/**
 * Собрать запись из прочитанного JSON. `null` — файл не является партией
 * текущей схемы; вызывающий (store) решает, карантинить его или это более
 * новая версия, которую нельзя перезаписывать.
 */
function normalizePartyAtVersion(
  value: unknown,
  version: 2 | 3,
): PartyRecordV1 | PartyRecordV3 | null {
  if (!isRecord(value)) return null;
  if (value.v !== version) return null;
  if (!isPartyId(value.id)) return null;
  if (!isUid(value.ownerUid)) return null;

  const name = trimmedText(value.name);
  if (!name || name.length > PARTY_LIMITS.nameChars) return null;
  const description = value.description === undefined ? '' : value.description;
  if (
    typeof description !== 'string' ||
    description.length > PARTY_LIMITS.descriptionChars
  ) {
    return null;
  }
  const systemId = trimmedText(value.systemId);
  if (!systemId || systemId.length > 64) return null;
  if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
    return null;
  }
  if (
    typeof value.rev !== 'number' ||
    !Number.isInteger(value.rev) ||
    value.rev < 0 ||
    typeof value.grantsRev !== 'number' ||
    !Number.isInteger(value.grantsRev) ||
    value.grantsRev < 0
  ) {
    return null;
  }
  // `scenesRev` необязателен: запись без него читается с нулём, это не порча.
  if (
    value.scenesRev !== undefined &&
    (typeof value.scenesRev !== 'number' ||
      !Number.isInteger(value.scenesRev) ||
      value.scenesRev < 0)
  ) {
    return null;
  }

  if (!Array.isArray(value.members) || value.members.length === 0) return null;
  const members: PartyMemberRecord[] = [];
  const memberIds = new Set<string>();
  const memberUids = new Set<string>();
  for (const raw of value.members) {
    const member = normalizeMember(raw);
    if (!member) continue;
    if (memberIds.has(member.id) || memberUids.has(member.uid)) continue;
    memberIds.add(member.id);
    memberUids.add(member.uid);
    members.push(member);
  }
  // Владелец — обязательный gm: без него роли и доступ не восстановить.
  if (!members.some((m) => m.uid === value.ownerUid && m.role === 'gm')) {
    return null;
  }

  const grants: PartyGrantRecord[] = [];
  const grantIds = new Set<string>();
  const grantPairs = new Set<string>();
  const activeMembers = new Set<string>();
  if (Array.isArray(value.grants)) {
    for (const raw of value.grants) {
      const grant = normalizeGrant(raw, memberIds);
      if (!grant) continue;
      const pair = `${grant.memberId}:${grant.characterId}`;
      if (grantIds.has(grant.id) || grantPairs.has(pair)) continue;
      // Один активный грант на участника: первое вхождение выигрывает.
      if (grant.active && activeMembers.has(grant.memberId)) {
        grant.active = false;
      }
      if (grant.active) activeMembers.add(grant.memberId);
      grantIds.add(grant.id);
      grantPairs.add(pair);
      grants.push(grant);
    }
  }

  const record: PartyRecordV1 = {
    v: PARTY_SCHEMA_VERSION,
    id: value.id,
    name,
    description,
    systemId,
    ownerUid: value.ownerUid,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
    rev: value.rev,
    grantsRev: value.grantsRev,
    scenesRev: typeof value.scenesRev === 'number' ? value.scenesRev : 0,
    members,
    grants,
    invite: normalizeInvite(value.invite),
    settings: normalizeSettings(value.settings),
  };
  if (isSceneId(value.activeSceneId)) {
    record.activeSceneId = value.activeSceneId;
  }
  if (Array.isArray(value.sceneOrder)) {
    const ids = value.sceneOrder.filter((id): id is string => isSceneId(id));
    if (ids.length === value.sceneOrder.length) record.sceneOrder = ids;
  }
  const display = normalizeDisplay(value.display);
  if (display) record.display = display;
  if (isValidDate(value.archivedAt))
    record.archivedAt = toIso(value.archivedAt);
  if (typeof value.archivedBy === 'string' && isUid(value.archivedBy)) {
    record.archivedBy = value.archivedBy;
  }
  if (version === 3) {
    if (!Array.isArray(value.chapters) || !Array.isArray(value.locations)) {
      return null;
    }
    const chapters: PartyChapterRecord[] = [];
    const chapterIds = new Set<string>();
    for (const raw of value.chapters) {
      const chapter = normalizeChapter(raw);
      if (!chapter || chapterIds.has(chapter.id)) continue;
      chapterIds.add(chapter.id);
      chapters.push(chapter);
    }
    const locations: PartyLocationRecord[] = [];
    const locationIds = new Set<string>();
    for (const raw of value.locations) {
      const location = normalizeLocation(raw);
      if (!location || locationIds.has(location.id)) continue;
      locationIds.add(location.id);
      locations.push(location);
    }
    return { ...record, v: 3, chapters, locations };
  }
  return record;
}

/**
 * Собрать запись v2 из прочитанного JSON. `null` — файл не является партией
 * текущей схемы; вызывающий (store) решает, карантинить его или это более
 * новая версия, которую нельзя перезаписывать.
 */
export function normalizePartyRecord(value: unknown): PartyRecordV1 | null {
  return normalizePartyAtVersion(
    value,
    PARTY_SCHEMA_VERSION,
  ) as PartyRecordV1 | null;
}

/** Собрать запись v3 (главы/локации) для будущего переключения рантайма. */
export function normalizePartyRecordV3(value: unknown): PartyRecordV3 | null {
  return normalizePartyAtVersion(
    value,
    PARTY_SCHEMA_VERSION_V3,
  ) as PartyRecordV3 | null;
}

export interface CreatePartyRecordInput {
  name: string;
  description?: string;
  systemId: string;
  ownerUid: string;
  ownerDisplayName: string;
  /** Тело запроса; проверяется строго, в отличие от чтения с диска. */
  settings?: unknown;
  nowMs?: number;
}

/**
 * Новая партия: владелец сразу становится единственным `gm`, грантов ещё нет.
 * `rev`/`grantsRev` начинаются с 1 — клиент получает версию, на которую можно
 * сослаться в `If-Match`, не дожидаясь первой правки.
 */
export function createPartyRecord(
  input: CreatePartyRecordInput,
): PartyRecordV1 {
  const name = trimmedText(input.name);
  if (!name || name.length > PARTY_LIMITS.nameChars) {
    throw new PartyValidationError('invalid_name');
  }

  const description = input.description ?? '';
  if (
    typeof description !== 'string' ||
    description.length > PARTY_LIMITS.descriptionChars
  ) {
    throw new PartyValidationError('invalid_description');
  }

  const systemId = trimmedText(input.systemId);
  if (!systemId || systemId.length > 64) {
    throw new PartyValidationError('invalid_system');
  }

  if (!isUid(input.ownerUid)) throw new PartyValidationError('invalid_owner');
  const ownerDisplayName = trimmedText(input.ownerDisplayName);
  if (!ownerDisplayName || ownerDisplayName.length > PARTY_LIMITS.nameChars) {
    throw new PartyValidationError('invalid_owner');
  }

  const settings = parsePartySettings(input.settings);
  const now = new Date(input.nowMs ?? Date.now()).toISOString();

  return {
    v: PARTY_SCHEMA_VERSION,
    id: newPartyId(),
    name,
    description,
    systemId,
    ownerUid: input.ownerUid,
    createdAt: now,
    updatedAt: now,
    rev: 1,
    grantsRev: 1,
    scenesRev: 0,
    members: [
      {
        id: newMemberId(),
        uid: input.ownerUid,
        role: 'gm',
        displayName: ownerDisplayName,
        joinedAt: now,
      },
    ],
    grants: [],
    invite: null,
    settings,
  };
}
