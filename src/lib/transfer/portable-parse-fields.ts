import {
  PARTY_DOC_TAGS,
  PARTY_LIMITS,
  type PartyDocTag,
  type PartyGrantKind,
  type PartyGrantMode,
} from '@/lib/parties/shared';

import type {
  PortableDoc,
  PortableSession,
  PortableTableGrant,
  PortableTableSettings,
} from '../portable-table';
import {
  DEFAULT_SHARE_PERMISSIONS,
  parseSharePermissions,
  type SharePermissions,
} from '../share-permissions';

/**
 * Чтение и проверка скалярных полей переносимого стола: строки, даты, ссылки,
 * гранты, документы, журнал и настройки. Общие примитивы для `portable-parse`
 * (сцены и стол) и `portable-layout-parse` (главы, локации, расстановка),
 * чтобы оба модуля не дублировали allowlist-подход и сообщения об ошибках.
 */

/** Формат `characterRef`: id листа на сервере экспорта (UUID или base36). */
const CHARACTER_REF_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** `ref` главы/локации: короткий безопасный идентификатор внутри файла. */
const LAYOUT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Строка из файла: обрезается, как и всё, что попадает в словари. */
export function readText(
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

/** Ссылка главы/локации: непустая строка безопасного вида. */
export function readRef(
  value: unknown,
  label: string,
  errors: string[],
): string | undefined {
  const text = readText(value, label, 40, errors, { required: true });
  if (text === undefined) return undefined;
  if (!LAYOUT_REF_RE.test(text)) {
    errors.push(`${label}: ожидался идентификатор вида chapter1/location1.`);
    return undefined;
  }
  return text;
}

export function readInteger(
  value: unknown,
  label: string,
  errors: string[],
  options: { required?: boolean; min?: number; max?: number } = {},
): number | undefined {
  if (value === undefined) {
    if (options.required) errors.push(`${label}: обязательное поле.`);
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    errors.push(`${label}: ожидалось целое число.`);
    return undefined;
  }
  if (options.min !== undefined && value < options.min) {
    errors.push(`${label}: меньше ${options.min}.`);
    return undefined;
  }
  if (options.max !== undefined && value > options.max) {
    errors.push(`${label}: больше ${options.max}.`);
    return undefined;
  }
  return value;
}

export function readDateOnly(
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

export function readIsoDate(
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

export function parseGrant(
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

export function parseDoc(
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

export function parseSession(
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

export function parseSettings(
  raw: unknown,
  label: string,
  errors: string[],
): PortableTableSettings {
  // Дефолты совпадают с `createPartyRecord`: отсутствующие флаги (частичный
  // файл или стол без явных настроек) получают серверные значения по умолчанию.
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
