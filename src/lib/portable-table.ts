// src/lib/portable-table.ts

import { PARTY_LIMITS } from './parties/limits';
import type { PartyRecordV1 } from './parties/record';
import { SCENE_LIMITS } from './parties/scene-limits';
import type {
  SceneBackground,
  SceneGrid,
  SceneInitiative,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from './parties/scene-types';
import {
  PARTY_DOC_TAGS,
  type PartyDocTag,
  type PartyGrantKind,
  type PartyGrantMode,
  type PartyNoteView,
  type PartySessionView,
  type PartySettings,
} from './parties/types';
import {
  DEFAULT_SHARE_PERMISSIONS,
  parseSharePermissions,
  type SharePermissions,
} from './share-permissions';

/**
 * ─── LANDMARK: PORTABLE TABLE ───────────────────────────────────────────────
 * Переносимый стол для `dcs-export` v4: только личные данные владельца.
 *
 * Что попадает в файл: имя, описание, редакция, настройки, гранты владельца,
 * заметки мастера, общие документы, журнал и архивность.
 *
 * Что НЕ попадает никогда: `uid`/`ownerUid`/`archivedBy`, участники и их
 * `m_…`-идентификаторы, чужие гранты, `invite.hash` и display-токены.
 * Поэтому видимость общего документа описывается семантикой
 * `all`/`restricted`, а журнал — фактом участия владельца (`attended`), а не
 * списком member ids: чужая групповая структура — тоже персональные данные.
 *
 * Модуль без `fs`, `crypto` и DOM: сервер отдаёт им `?tableId=`, клиент
 * разбирает вложенный стол при импорте, а серверный import-роут валидирует
 * тот же объект.
 *
 * ─── END PORTABLE TABLE ─────────────────────────────────────────────────────
 */

/** Формат `characterRef`: id листа на сервере экспорта (UUID или base36). */
const CHARACTER_REF_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface PortableTableGrant {
  /** `id` листа на сервере экспорта; при импорте маппится на новый id. */
  characterRef: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
  kind: PartyGrantKind;
  active: boolean;
  visibleToPlayers: boolean;
}

export interface PortableDoc {
  title: string;
  body: string;
  kind?: 'note' | 'handout';
  tag?: PartyDocTag;
  /**
   * `all` — документ видят все участники; `restricted` — исходно был ограничен
   * списком member ids, которые в файл не переносятся. Импорт ставит `all` и
   * предупреждает (D12).
   */
  visibility?: 'all' | 'restricted';
}

export interface PortableSession {
  title: string;
  /** `YYYY-MM-DD`: дата игры, а не момент записи. */
  date: string;
  recap: string;
  gmNotes?: string;
  /** Участвовал ли владелец; attendance чужих участников не экспортируется. */
  attended: boolean;
  xp?: number;
  loot?: string;
}

/**
 * Токен сцены в файле: без `memberId` — иначе перенос уносил бы внутренние
 * id участников, которых в файле нет. `characterId` остаётся и маппится на
 * новый лист при импорте (NPC мастера), либо отбрасывается, если лист не
 * выгружался (PC игроков).
 */
export type PortableSceneToken = Omit<SceneToken, 'memberId'>;

/** Сцена в переносимом столе: id/rev/время выдаёт сервер при импорте. */
export interface PortableScene {
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  primitives: ScenePrimitive[];
  tokens: PortableSceneToken[];
  visibleToPlayers: boolean;
  folder?: string;
  initiative?: SceneInitiative;
}

export interface PortableTableSettings {
  playersSeeRoster: boolean;
  /** Показывать игрокам чужие PC (по умолчанию скрыты). */
  playersSeeOtherCharacters: boolean;
  /** Показывать вкладку раздаток. */
  playersSeeHandouts: boolean;
  /** Показывать вкладку журнала. */
  playersSeeJournal: boolean;
  defaultGrant: {
    mode: PartyGrantMode;
    permissions: SharePermissions;
  };
}

export interface PortableTable {
  name: string;
  description: string;
  systemId: string;
  settings: PortableTableSettings;
  grants: PortableTableGrant[];
  notes?: PortableDoc[];
  shared?: PortableDoc[];
  journal?: PortableSession[];
  scenes?: PortableScene[];
  /** Индекс активной сцены в `scenes`; индексы стабильны при переносе. */
  activeSceneIndex?: number;
  archivedAt?: string;
}

/** Данные, из которых собирается переносимый стол (уже прочитаны сервисом). */
export interface PortableTableSource {
  party: PartyRecordV1;
  /** uid того, кто выгружает: должен быть владельцем-мастером. */
  ownerUid: string;
  notes: PartyNoteView[];
  shared: PartyNoteView[];
  journal: PartySessionView[];
  /** Сцены стола в порядке `listPartyScenes`; `[]` — сцен нет. */
  scenes?: SceneRecord[];
}

export type PortableTableExportErrorCode = 'owner_only';

export class PortableTableExportError extends Error {
  readonly code: PortableTableExportErrorCode;

  constructor(code: PortableTableExportErrorCode) {
    super('Only the table owner can export this table.');
    this.name = 'PortableTableExportError';
    this.code = code;
  }
}

function portableSettings(settings: PartySettings): PortableTableSettings {
  return {
    playersSeeRoster: settings.playersSeeRoster,
    playersSeeOtherCharacters: settings.playersSeeOtherCharacters,
    playersSeeHandouts: settings.playersSeeHandouts,
    playersSeeJournal: settings.playersSeeJournal,
    defaultGrant: {
      mode: settings.defaultGrant.mode,
      permissions: { ...settings.defaultGrant.permissions },
    },
  };
}

function portableDoc(
  doc: PartyNoteView,
  options: { shared: boolean },
): PortableDoc {
  const result: PortableDoc = {
    title: doc.title,
    body: doc.body,
  };
  if (doc.kind) result.kind = doc.kind;
  if (doc.tag) result.tag = doc.tag;
  if (options.shared) {
    result.visibility = doc.visibility === 'all' ? 'all' : 'restricted';
  }
  return result;
}

/** Сцена без id/rev/времени и без `memberId` у токенов. */
function portableScene(scene: SceneRecord): PortableScene {
  const result: PortableScene = {
    name: scene.name,
    grid: { ...scene.grid },
    background: scene.background,
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens: scene.tokens.map((token) => {
      const { memberId: _unused, ...rest } = token;
      return rest;
    }),
    visibleToPlayers: scene.visibleToPlayers,
  };
  if (scene.folder !== undefined) result.folder = scene.folder;
  if (scene.initiative !== undefined) {
    result.initiative = {
      enabled: scene.initiative.enabled,
      round: scene.initiative.round,
      turnTokenId: scene.initiative.turnTokenId,
      entries: scene.initiative.entries.map((entry) => ({ ...entry })),
    };
  }
  return result;
}

/**
 * Собрать переносимый стол. Fail closed: не-владелец получает
 * `owner_only`, а не частичный файл с чужими данными.
 */
export function toPortableTable(source: PortableTableSource): PortableTable {
  const { party, ownerUid } = source;
  if (party.ownerUid !== ownerUid)
    throw new PortableTableExportError('owner_only');
  const owner = party.members.find(
    (member) => member.uid === ownerUid && member.role === 'gm',
  );
  if (!owner) throw new PortableTableExportError('owner_only');

  const table: PortableTable = {
    name: party.name,
    description: party.description,
    systemId: party.systemId,
    settings: portableSettings(party.settings),
    grants: party.grants
      .filter((grant) => grant.memberId === owner.id)
      .map((grant) => ({
        characterRef: grant.characterId,
        mode: grant.mode,
        permissions: { ...grant.permissions },
        kind: grant.kind,
        active: grant.active,
        visibleToPlayers: grant.visibleToPlayers,
      })),
  };

  if (source.notes.length > 0) {
    table.notes = source.notes.map((doc) =>
      portableDoc(doc, { shared: false }),
    );
  }
  if (source.shared.length > 0) {
    table.shared = source.shared.map((doc) =>
      portableDoc(doc, { shared: true }),
    );
  }
  if (source.journal.length > 0) {
    table.journal = source.journal.map((session) => {
      const portable: PortableSession = {
        title: session.title,
        date: session.date,
        recap: session.recap,
        attended: session.attendance.includes(owner.id),
      };
      if (session.gmNotes !== undefined) portable.gmNotes = session.gmNotes;
      if (session.xp !== undefined) portable.xp = session.xp;
      if (session.loot !== undefined) portable.loot = session.loot;
      return portable;
    });
  }
  const scenes = source.scenes ?? [];
  if (scenes.length > 0) {
    table.scenes = scenes.map(portableScene);
    const activeIndex = scenes.findIndex(
      (scene) => scene.id === party.activeSceneId,
    );
    if (activeIndex >= 0) table.activeSceneIndex = activeIndex;
  }
  if (party.archivedAt) table.archivedAt = party.archivedAt;
  return table;
}

/** Машинный код предупреждения: текст подставляет UI через i18n. */
export type PortableTableWarningCode = 'unknown_field' | 'scenes_unsupported';

export interface PortableTableWarning {
  code: PortableTableWarningCode;
  params?: Record<string, string | number>;
}

export interface PortableTableParseResult {
  ok: boolean;
  table?: PortableTable;
  errors: string[];
  warnings: PortableTableWarning[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Строка из файла: обрезается, как и всё, что попадает в словари. */
function readText(
  value: unknown,
  label: string,
  max: number,
  errors: string[],
  options: { required?: boolean } = {},
): string | undefined {
  if (value === undefined) {
    if (options.required) errors.push(`${label}: обязательное поле.`);
    return undefined;
  }
  if (typeof value !== 'string') {
    errors.push(`${label}: ожидалась строка.`);
    return undefined;
  }
  const trimmed = value.trim();
  if (options.required && !trimmed) {
    errors.push(`${label}: пустое значение.`);
    return undefined;
  }
  if (trimmed.length > max) {
    errors.push(`${label}: длиннее ${max} символов.`);
    return undefined;
  }
  return trimmed;
}

function readDateOnly(
  value: unknown,
  label: string,
  errors: string[],
): string | undefined {
  const text = readText(value, label, 10, errors, { required: true });
  if (text === undefined) return undefined;
  if (!DATE_ONLY_RE.test(text) || !Number.isFinite(Date.parse(text))) {
    errors.push(`${label}: ожидалась дата YYYY-MM-DD.`);
    return undefined;
  }
  return text;
}

function readIsoDate(
  value: unknown,
  label: string,
  errors: string[],
): string | undefined {
  const text = readText(value, label, 40, errors);
  if (text === undefined) return undefined;
  if (!Number.isFinite(Date.parse(text))) {
    errors.push(`${label}: некорректная дата.`);
    return undefined;
  }
  return new Date(text).toISOString();
}

function parseGrant(
  raw: unknown,
  label: string,
  errors: string[],
): PortableTableGrant | null {
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return null;
  }
  const started = errors.length;

  const characterRef = raw.characterRef;
  if (
    typeof characterRef !== 'string' ||
    !CHARACTER_REF_RE.test(characterRef)
  ) {
    errors.push(`${label}.characterRef: ожидался id листа.`);
  }
  const mode = raw.mode;
  if (mode !== 'sheet' && mode !== 'summary') {
    errors.push(`${label}.mode: ожидалось sheet | summary.`);
  }
  const kind = raw.kind;
  if (kind !== 'pc' && kind !== 'npc') {
    errors.push(`${label}.kind: ожидалось pc | npc.`);
  }
  const permissions = parseSharePermissions(raw.permissions);
  if (!permissions) {
    errors.push(`${label}.permissions: неизвестный набор разделов.`);
  }
  if (raw.active !== undefined && typeof raw.active !== 'boolean') {
    errors.push(`${label}.active: ожидалось true | false.`);
  }
  if (
    raw.visibleToPlayers !== undefined &&
    typeof raw.visibleToPlayers !== 'boolean'
  ) {
    errors.push(`${label}.visibleToPlayers: ожидалось true | false.`);
  }

  if (errors.length > started) return null;
  return {
    characterRef: characterRef as string,
    mode: mode as PartyGrantMode,
    permissions: permissions as SharePermissions,
    kind: kind as PartyGrantKind,
    active: raw.active === true,
    visibleToPlayers: raw.visibleToPlayers === true,
  };
}

function parseDoc(
  raw: unknown,
  label: string,
  errors: string[],
  options: { shared: boolean },
): PortableDoc | null {
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return null;
  }
  const started = errors.length;

  const title = readText(
    raw.title,
    `${label}.title`,
    PARTY_LIMITS.docTitleChars,
    errors,
    {
      required: true,
    },
  );
  const body =
    readText(raw.body, `${label}.body`, PARTY_LIMITS.docBodyChars, errors) ??
    '';

  let kind: PortableDoc['kind'];
  if (raw.kind !== undefined) {
    if (raw.kind !== 'note' && raw.kind !== 'handout') {
      errors.push(`${label}.kind: ожидалось note | handout.`);
    } else {
      kind = raw.kind;
    }
  } else if (options.shared) {
    errors.push(`${label}.kind: обязательное поле у общего документа.`);
  }

  let tag: PartyDocTag | undefined;
  if (raw.tag !== undefined) {
    if (
      typeof raw.tag !== 'string' ||
      !(PARTY_DOC_TAGS as readonly string[]).includes(raw.tag)
    ) {
      errors.push(`${label}.tag: неизвестный тег.`);
    } else {
      tag = raw.tag as PartyDocTag;
    }
  }

  let visibility: PortableDoc['visibility'];
  if (options.shared) {
    if (raw.visibility === undefined) {
      visibility = 'all';
    } else if (raw.visibility === 'all' || raw.visibility === 'restricted') {
      visibility = raw.visibility;
    } else {
      errors.push(`${label}.visibility: ожидалось all | restricted.`);
    }
  }

  if (errors.length > started) return null;
  const doc: PortableDoc = { title: title as string, body };
  if (kind) doc.kind = kind;
  if (tag) doc.tag = tag;
  if (visibility) doc.visibility = visibility;
  return doc;
}

function parseSession(
  raw: unknown,
  label: string,
  errors: string[],
): PortableSession | null {
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return null;
  }
  const started = errors.length;

  const title = readText(
    raw.title,
    `${label}.title`,
    PARTY_LIMITS.docTitleChars,
    errors,
    {
      required: true,
    },
  );
  const date = readDateOnly(raw.date, `${label}.date`, errors);
  const recap =
    readText(raw.recap, `${label}.recap`, PARTY_LIMITS.docBodyChars, errors) ??
    '';
  let gmNotes: string | undefined;
  if (raw.gmNotes !== undefined) {
    gmNotes = readText(
      raw.gmNotes,
      `${label}.gmNotes`,
      PARTY_LIMITS.docBodyChars,
      errors,
    );
  }
  let attended = false;
  if (raw.attended !== undefined) {
    if (typeof raw.attended !== 'boolean') {
      errors.push(`${label}.attended: ожидалось true | false.`);
    } else {
      attended = raw.attended;
    }
  }
  let xp: number | undefined;
  if (raw.xp !== undefined) {
    if (typeof raw.xp !== 'number' || !Number.isFinite(raw.xp)) {
      errors.push(`${label}.xp: ожидалось число.`);
    } else {
      xp = raw.xp;
    }
  }
  let loot: string | undefined;
  if (raw.loot !== undefined) {
    loot = readText(
      raw.loot,
      `${label}.loot`,
      PARTY_LIMITS.docBodyChars,
      errors,
    );
  }

  if (errors.length > started) return null;
  const session: PortableSession = {
    title: title as string,
    date: date as string,
    recap,
    attended,
  };
  if (gmNotes !== undefined) session.gmNotes = gmNotes;
  if (xp !== undefined) session.xp = xp;
  if (loot !== undefined) session.loot = loot;
  return session;
}

function parseSettings(
  raw: unknown,
  label: string,
  errors: string[],
): PortableTableSettings {
  // Дефолты совпадают с `createPartyRecord`: 4.0 не нёс три флага, поэтому
  // для старых файлов берём серверные значения по умолчанию.
  const defaults: PortableTableSettings = {
    playersSeeRoster: true,
    playersSeeOtherCharacters: false,
    playersSeeHandouts: true,
    playersSeeJournal: true,
    defaultGrant: {
      mode: 'sheet',
      permissions: { ...DEFAULT_SHARE_PERMISSIONS },
    },
  };
  if (raw === undefined) return defaults;
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return defaults;
  }

  const readFlag = (
    key:
      | 'playersSeeRoster'
      | 'playersSeeOtherCharacters'
      | 'playersSeeHandouts'
      | 'playersSeeJournal',
  ): boolean => {
    const value = raw[key];
    if (value === undefined) return defaults[key];
    if (typeof value !== 'boolean') {
      errors.push(`${label}.${key}: ожидалось true | false.`);
      return defaults[key];
    }
    return value;
  };
  const playersSeeRoster = readFlag('playersSeeRoster');
  const playersSeeOtherCharacters = readFlag('playersSeeOtherCharacters');
  const playersSeeHandouts = readFlag('playersSeeHandouts');
  const playersSeeJournal = readFlag('playersSeeJournal');

  let mode = defaults.defaultGrant.mode;
  let permissions = defaults.defaultGrant.permissions;
  if (raw.defaultGrant !== undefined) {
    if (!isRecord(raw.defaultGrant)) {
      errors.push(`${label}.defaultGrant: ожидался объект.`);
    } else {
      if (raw.defaultGrant.mode !== undefined) {
        if (
          raw.defaultGrant.mode !== 'sheet' &&
          raw.defaultGrant.mode !== 'summary'
        ) {
          errors.push(`${label}.defaultGrant.mode: ожидалось sheet | summary.`);
        } else {
          mode = raw.defaultGrant.mode;
        }
      }
      if (raw.defaultGrant.permissions !== undefined) {
        const parsed = parseSharePermissions(raw.defaultGrant.permissions);
        if (!parsed) {
          errors.push(
            `${label}.defaultGrant.permissions: неизвестный набор разделов.`,
          );
        } else {
          permissions = parsed;
        }
      }
    }
  }

  return {
    playersSeeRoster,
    playersSeeOtherCharacters,
    playersSeeHandouts,
    playersSeeJournal,
    defaultGrant: { mode, permissions },
  };
}

const TABLE_KEYS = new Set([
  'name',
  'description',
  'systemId',
  'settings',
  'grants',
  'notes',
  'shared',
  'journal',
  'scenes',
  'activeSceneIndex',
  'archivedAt',
]);

/**
 * Сцена из файла: проверяем конверт и структуру, а содержимое (геометрия,
 * токены, инициатива) окончательно валидирует серверный сервис сцен при
 * импорте. Здесь важно не потерять поля и не пропустить `memberId`.
 */
function parseScene(
  raw: unknown,
  label: string,
  errors: string[],
): PortableScene | null {
  const started = errors.length;
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return null;
  }
  const name = readText(
    raw.name,
    `${label}.name`,
    SCENE_LIMITS.nameChars,
    errors,
    {
      required: true,
    },
  );
  if (!isRecord(raw.grid)) errors.push(`${label}.grid: ожидался объект.`);
  if (typeof raw.background !== 'string') {
    errors.push(`${label}.background: ожидалась строка.`);
  }
  if (!Array.isArray(raw.primitives)) {
    errors.push(`${label}.primitives: ожидался массив.`);
  }
  if (!Array.isArray(raw.tokens)) {
    errors.push(`${label}.tokens: ожидался массив.`);
  }
  if (
    raw.visibleToPlayers !== undefined &&
    typeof raw.visibleToPlayers !== 'boolean'
  ) {
    errors.push(`${label}.visibleToPlayers: ожидалось true | false.`);
  }
  let folder: string | undefined;
  if (raw.folder !== undefined) {
    folder = readText(raw.folder, `${label}.folder`, 40, errors);
  }
  if (errors.length > started) return null;

  const tokens = (raw.tokens as unknown[]).flatMap((token) => {
    if (!isRecord(token)) {
      errors.push(`${label}.tokens: элемент не объект.`);
      return [];
    }
    // `memberId` не переносим: состав стола в файл не входит.
    const { memberId: _unused, ...rest } = token;
    return [rest as PortableSceneToken];
  });

  return {
    name: name as string,
    grid: raw.grid as SceneGrid,
    background: raw.background as SceneBackground,
    primitives: raw.primitives as ScenePrimitive[],
    tokens,
    visibleToPlayers: raw.visibleToPlayers === true,
    ...(folder === undefined ? {} : { folder }),
    ...(raw.initiative === undefined
      ? {}
      : { initiative: raw.initiative as SceneInitiative }),
  };
}

/**
 * Разобрать и проверить переносимый стол из файла. Возвращает либо
 * канонический объект (лишние поля отброшены), либо список ошибок; молчаливой
 * потери данных нет — сцены до P4 и неизвестные поля дают warning.
 */
export function parsePortableTable(
  raw: unknown,
  label = 'Стол',
): PortableTableParseResult {
  if (!isRecord(raw)) {
    return { ok: false, errors: [`${label}: ожидался объект.`], warnings: [] };
  }

  const errors: string[] = [];
  const warnings: PortableTableWarning[] = [];

  for (const key of Object.keys(raw)) {
    if (TABLE_KEYS.has(key)) continue;
    warnings.push({ code: 'unknown_field', params: { field: key } });
  }

  const name = readText(
    raw.name,
    `${label}.name`,
    PARTY_LIMITS.nameChars,
    errors,
    {
      required: true,
    },
  );
  const description =
    readText(
      raw.description,
      `${label}.description`,
      PARTY_LIMITS.descriptionChars,
      errors,
    ) ?? '';
  const systemId = readText(raw.systemId, `${label}.systemId`, 64, errors, {
    required: true,
  });
  const settings = parseSettings(raw.settings, `${label}.settings`, errors);

  const grants: PortableTableGrant[] = [];
  if (raw.grants !== undefined) {
    if (!Array.isArray(raw.grants)) {
      errors.push(`${label}.grants: ожидался массив.`);
    } else if (raw.grants.length > PARTY_LIMITS.grantsPerParty) {
      errors.push(
        `${label}.grants: больше ${PARTY_LIMITS.grantsPerParty} штук.`,
      );
    } else {
      raw.grants.forEach((grant, index) => {
        const parsed = parseGrant(grant, `${label}.grants[${index}]`, errors);
        if (parsed) grants.push(parsed);
      });
    }
  }

  const parseDocList = (
    value: unknown,
    field: 'notes' | 'shared',
    shared: boolean,
    limit: number,
  ): PortableDoc[] | undefined => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      errors.push(`${label}.${field}: ожидался массив.`);
      return undefined;
    }
    if (value.length > limit) {
      errors.push(`${label}.${field}: больше ${limit} документов.`);
      return undefined;
    }
    const docs: PortableDoc[] = [];
    value.forEach((doc, index) => {
      const parsed = parseDoc(doc, `${label}.${field}[${index}]`, errors, {
        shared,
      });
      if (parsed) docs.push(parsed);
    });
    return docs;
  };

  const notes = parseDocList(
    raw.notes,
    'notes',
    false,
    PARTY_LIMITS.documentsPerFile,
  );
  const shared = parseDocList(
    raw.shared,
    'shared',
    true,
    PARTY_LIMITS.documentsPerFile,
  );

  let journal: PortableSession[] | undefined;
  if (raw.journal !== undefined) {
    if (!Array.isArray(raw.journal)) {
      errors.push(`${label}.journal: ожидался массив.`);
    } else if (raw.journal.length > PARTY_LIMITS.sessionsPerJournal) {
      errors.push(
        `${label}.journal: больше ${PARTY_LIMITS.sessionsPerJournal} сессий.`,
      );
    } else {
      journal = [];
      raw.journal.forEach((session, index) => {
        const parsed = parseSession(
          session,
          `${label}.journal[${index}]`,
          errors,
        );
        if (parsed) journal!.push(parsed);
      });
    }
  }

  let scenes: PortableScene[] | undefined;
  if (raw.scenes !== undefined) {
    if (!Array.isArray(raw.scenes)) {
      errors.push(`${label}.scenes: ожидался массив.`);
    } else if (raw.scenes.length > SCENE_LIMITS.scenesPerParty) {
      errors.push(
        `${label}.scenes: больше ${SCENE_LIMITS.scenesPerParty} штук.`,
      );
    } else {
      scenes = [];
      raw.scenes.forEach((scene, index) => {
        const parsed = parseScene(scene, `${label}.scenes[${index}]`, errors);
        if (parsed) scenes!.push(parsed);
      });
    }
  }

  let activeSceneIndex: number | undefined;
  if (raw.activeSceneIndex !== undefined) {
    if (
      typeof raw.activeSceneIndex !== 'number' ||
      !Number.isInteger(raw.activeSceneIndex) ||
      raw.activeSceneIndex < 0
    ) {
      errors.push(`${label}.activeSceneIndex: ожидался индекс сцены.`);
    } else {
      activeSceneIndex = raw.activeSceneIndex;
    }
  }

  let archivedAt: string | undefined;
  if (raw.archivedAt !== undefined) {
    archivedAt = readIsoDate(raw.archivedAt, `${label}.archivedAt`, errors);
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  const table: PortableTable = {
    name: name as string,
    description,
    systemId: systemId as string,
    settings,
    grants,
  };
  if (notes) table.notes = notes;
  if (shared) table.shared = shared;
  if (journal) table.journal = journal;
  if (scenes) table.scenes = scenes;
  if (activeSceneIndex !== undefined) table.activeSceneIndex = activeSceneIndex;
  if (archivedAt) table.archivedAt = archivedAt;
  return { ok: true, table, errors: [], warnings };
}
