import { resolveCharacterSystemId } from '@/games/character-system';
import {
  isNonPortableField,
  normalizeCharacterRecord,
} from '@/lib/characters/shared';

import { isLegacyExportField } from './export-legacy';
import {
  DEFAULT_EXPORT_CONFIG,
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  type ExportConfig,
  type ExportKind,
  type ExportMetadata,
} from './export-shared';
import {
  parsePortableTable,
  type PortableTable,
  type PortableTableWarningCode,
} from './portable-table';
import type { Character } from './types';

/**
 * ─── LANDMARK: EXPORT PARSING ──────────────────────────────────────────────
 * Разбор и валидация файла `dcs-export` без браузерных API: модуль нужен и
 * клиентскому диалогу импорта, и серверному `POST /api/import`
 * (`export-utils` помечен `'use client'` из-за скачивания и Excel, поэтому
 * route handler не может вызывать оттуда функции).
 *
 * Здесь только чтение файла: что создавать и как связывать старые id с
 * новыми, решает вызывающий (серверный импорт, см. `app/api/import`).
 */

const EXPORT_FORMAT_MAJOR = 5;
/**
 * Наибольший принимаемый минор major 5. Выводится из текущей версии формата:
 * файл новее текущей сборки не читаем — иначе новые поля молча потерялись бы
 * при импорте. 5.0–5.3 несут сцены v5, 5.4 — v6, 5.5 — v7, 5.6 — v8,
 * 5.7 — v9, 5.8 — v10, 5.9 — v11.
 */
const EXPORT_FORMAT_MAX_MINOR = Number.parseInt(
  EXPORT_FORMAT_VERSION.split('.')[1] ?? '0',
  10,
);
/**
 * Имя приложения в файлах прежних версий. Импорт такие файлы не принимает;
 * имя распознаётся только чтобы объяснить отказ и попросить переэкспортировать
 * данные, а не отклонять их как чужие.
 */
const OLD_EXPORT_APP_NAME = 'DigitalCharsheets-qwen';

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const sanitizeData = (data: any): any => {
  if (Array.isArray(data)) {
    return data.map(sanitizeData);
  }
  if (data !== null && typeof data === 'object') {
    const sanitizedObj: any = {};
    for (const [key, value] of Object.entries(data)) {
      const cleanKey = key.trim();
      // `__proto__`/`constructor`/`prototype` не должны менять прототип
      // разобранного узла: это hardening импорта недоверенного JSON.
      if (UNSAFE_OBJECT_KEYS.has(cleanKey)) continue;
      // userId и маркеры записи не переносятся (см. character-portable.ts);
      // поля данных прежних версий отсекаются отдельно (export-legacy.ts).
      if (isNonPortableField(cleanKey) || isLegacyExportField(cleanKey)) {
        continue;
      }
      sanitizedObj[cleanKey] = sanitizeData(value);
    }
    return sanitizedObj;
  }
  if (typeof data === 'string') {
    return data.trim();
  }
  return data;
};

export function validateCharacterPayload(
  character: any,
  index: number,
  options: { allowUnknownSystem?: boolean; unsupportedSchema?: boolean } = {},
): string[] {
  const label = `Персонаж #${index + 1}`;
  if (!character || typeof character !== 'object' || Array.isArray(character)) {
    return [`${label}: ожидался объект.`];
  }
  const errors: string[] = [];
  if (!options.allowUnknownSystem && !resolveCharacterSystemId(character)) {
    errors.push(
      `${label}: неизвестная игровая система ${JSON.stringify(
        character.systemId ?? null,
      )}.`,
    );
  }
  if (options.unsupportedSchema) {
    errors.push(
      `${label}: лист не на текущей версии схемы (schemaVersion ${JSON.stringify(
        character.schemaVersion ?? null,
      )}). Переэкспортируйте данные текущей версией приложения.`,
    );
  }
  if (typeof character.name !== 'string' || !character.name.trim()) {
    errors.push(`${label}: пустое имя (name).`);
  }
  if (character.id !== undefined && typeof character.id !== 'string') {
    errors.push(`${label}: id должен быть строкой.`);
  }
  return errors;
}

function normalizeExportConfig(raw: unknown): ExportConfig {
  const config = { ...DEFAULT_EXPORT_CONFIG };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return config;
  for (const key of Object.keys(
    DEFAULT_EXPORT_CONFIG,
  ) as (keyof ExportConfig)[]) {
    if (typeof (raw as any)[key] === 'boolean') config[key] = (raw as any)[key];
  }
  return config;
}

export type ExportParseErrorReason =
  | 'bad_format'
  | 'no_metadata'
  | 'foreign_format'
  | 'foreign_app'
  | 'legacy_app'
  | 'no_version'
  | 'unsupported_version'
  | 'no_kind'
  | 'missing_character'
  | 'missing_characters'
  | 'missing_table'
  | 'invalid_table'
  | 'empty'
  | 'invalid_character'
  | 'bad_json';

/** Reason-код ошибки импорта → i18n-ключ для UI (см. io.importError*). */
export const IMPORT_ERROR_I18N_KEYS: Record<ExportParseErrorReason, string> = {
  bad_format: 'io.importErrorBadFormat',
  no_metadata: 'io.importErrorNoMetadata',
  foreign_format: 'io.importErrorForeignFormat',
  foreign_app: 'io.importErrorForeignApp',
  legacy_app: 'io.importErrorLegacyApp',
  no_version: 'io.importErrorNoVersion',
  unsupported_version: 'io.importErrorUnsupportedVersion',
  no_kind: 'io.importErrorNoKind',
  missing_character: 'io.importErrorMissingCharacter',
  missing_characters: 'io.importErrorMissingCharacters',
  missing_table: 'io.importErrorMissingTable',
  invalid_table: 'io.importErrorInvalidTable',
  empty: 'io.importErrorEmpty',
  invalid_character: 'io.importErrorInvalidCharacter',
  bad_json: 'io.importErrorBadJson',
};

/**
 * Предупреждение импорта: код + параметры, текст берёт UI из словаря. Русские
 * строки здесь были бы невидимы en-интерфейсу и не переводились.
 */
export type ParseWarningCode =
  | PortableTableWarningCode
  | 'character_count_mismatch'
  | 'table_count_mismatch';

export interface ParseWarning {
  code: ParseWarningCode;
  params?: Record<string, string | number>;
}

export type ParseExportResult =
  | {
      ok: true;
      kind: ExportKind;
      metadata: ExportMetadata;
      characters: Partial<Character>[];
      /** Архивные листы из полного бэкапа; импорт восстанавливает их активными. */
      archivedCharacters: Partial<Character>[];
      tables: PortableTable[];
      warnings: ParseWarning[];
    }
  | { ok: false; error: string; reason: ExportParseErrorReason };

/** Предупреждения вложенного стола получают его номер в конверте. */
function withTableNumber(
  warnings: Array<{
    code: PortableTableWarningCode;
    params?: Record<string, string | number>;
  }>,
  table: number,
): ParseWarning[] {
  return warnings.map((warning) => ({
    code: warning.code,
    params: { ...warning.params, table },
  }));
}

/**
 * Разобрать и проверить файл экспорта. Принимает только major 5
 * (character/table/backup): metadata (format/appName/version/kind) +
 * character | table | characters + tables. Внутри major 5 принимаются 5.9
 * (сцены v11: `arc`, `path`-контуры L/C/A, `fillRule`, `groupId` примитивов
 * и токенов, `width` у rect/ellipse/polygon/замкнутой arc, `matrix` и
 * обязательная `texture`), 5.8 (сцены v10), 5.7 (сцены v9), 5.6 (сцены v8),
 * 5.5 (сцены v7), 5.4 (сцены v6: `path` и `groupId`), 5.3 (холст локации),
 * 5.2 (порталы), 5.1 (главы/локации/расстановка) и 5.0 (`folder` сцен
 * превращается в главы; локация без холста получает легаси-холст по bbox).
 * Сцены 5.9 переносятся как есть (с `matrix`, `texture`, группами токенов и
 * `width` новых фигур); 5.9 без `texture` — ошибка формата (`invalid_table`).
 * Сцены 5.8 поднимаются до v11 тождественным `upgradeSceneV10` (с `matrix`,
 * `texture` и группами токенов; `width` у новых фигур в 5.8 не существовал и
 * даёт `invalid_table`), 5.7 — `upgradeSceneV9` (токены без групп), 5.6 —
 * `upgradeSceneV8` с `texture: 'off'`, 5.5 — `upgradeSceneV7`, 5.4 —
 * `upgradeSceneV6`, а содержимое сцен 5.0–5.3 (v5) — цепочкой v5→v11;
 * строгого v11 от старого файла не требуем.
 * Файлы прежних версий, минор новее текущего и старое имя приложения
 * отклоняются с просьбой переэкспортировать данные: конвертера старых
 * форматов нет, а «угадывание» по полям дало бы тихо неполный лист.
 */
export function parseExportPayload(
  raw: unknown,
  now = new Date(),
): ParseExportResult {
  const data = sanitizeData(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      ok: false,
      reason: 'bad_format',
      error:
        'Неизвестный формат: ожидался объект экспорта DigitalCharsheets (metadata + character/table/characters).',
    };
  }

  const obj = data as Record<string, any>;
  const metadata = obj.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {
      ok: false,
      reason: 'no_metadata',
      error:
        'Неизвестный формат: нет metadata. Переэкспортируйте файл текущей версией приложения.',
    };
  }
  if (metadata.format !== EXPORT_FORMAT) {
    return {
      ok: false,
      reason: 'foreign_format',
      error: `Неизвестный формат${metadata.format ? ` «${metadata.format}»` : ''}: поддерживается только ${EXPORT_FORMAT} v${EXPORT_FORMAT_MAJOR}.x.`,
    };
  }
  if (metadata.appName !== EXPORT_APP_NAME) {
    if (String(metadata.appName) === OLD_EXPORT_APP_NAME) {
      return {
        ok: false,
        reason: 'legacy_app',
        error: `Файл создан прежней версией приложения (${OLD_EXPORT_APP_NAME}). Переэкспортируйте данные текущей версией приложения.`,
      };
    }
    return {
      ok: false,
      reason: 'foreign_app',
      error: `Файл создан другим приложением (${metadata.appName || 'неизвестно'}), импорт отменён.`,
    };
  }

  const version = String(metadata.version ?? '');
  const [majorPart, minorPart = '0'] = version.split('.');
  const major = Number.parseInt(majorPart, 10);
  const minor = Number.parseInt(minorPart, 10);
  if (!version || !Number.isFinite(major) || !Number.isFinite(minor)) {
    return {
      ok: false,
      reason: 'no_version',
      error: 'В metadata не указана версия формата.',
    };
  }
  if (
    major !== EXPORT_FORMAT_MAJOR ||
    minor < 0 ||
    minor > EXPORT_FORMAT_MAX_MINOR
  ) {
    return {
      ok: false,
      reason: 'unsupported_version',
      error: `Неподдерживаемая версия формата ${version}: импортируются только файлы ${EXPORT_FORMAT_MAJOR}.x (${EXPORT_FORMAT_MAJOR}.0–${EXPORT_FORMAT_VERSION}). Переэкспортируйте данные текущей версией приложения.`,
    };
  }

  const kind = metadata.kind;
  if (kind !== 'character' && kind !== 'table' && kind !== 'backup') {
    return {
      ok: false,
      reason: 'no_kind',
      error:
        'В metadata не указан тип экспорта (kind: character | table | backup).',
    };
  }

  const warnings: ParseWarning[] = [];

  // Столы: одиночный (`table`) или массив у бэкапа.
  const tables: PortableTable[] = [];
  if (kind === 'table') {
    if (
      !obj.table ||
      typeof obj.table !== 'object' ||
      Array.isArray(obj.table)
    ) {
      return {
        ok: false,
        reason: 'missing_table',
        error: 'Экспорт помечен как table, но поля table нет.',
      };
    }
    const parsed = parsePortableTable(obj.table, 'Стол', {
      formatVersion: version,
    });
    warnings.push(...withTableNumber(parsed.warnings, 1));
    if (!parsed.ok || !parsed.table) {
      return {
        ok: false,
        reason: 'invalid_table',
        error: parsed.errors.join(' '),
      };
    }
    tables.push(parsed.table);
  } else if (kind === 'backup') {
    if (obj.tables !== undefined) {
      if (!Array.isArray(obj.tables)) {
        return {
          ok: false,
          reason: 'invalid_table',
          error: 'В бэкапе поле tables должно быть массивом.',
        };
      }
      for (let index = 0; index < obj.tables.length; index += 1) {
        const parsed = parsePortableTable(obj.tables[index], 'Стол', {
          formatVersion: version,
        });
        warnings.push(...withTableNumber(parsed.warnings, index + 1));
        if (!parsed.ok || !parsed.table) {
          return {
            ok: false,
            reason: 'invalid_table',
            error: parsed.errors.join(' '),
          };
        }
        tables.push(parsed.table);
      }
    }
  }

  let rawCharacters: any[];
  if (kind === 'character') {
    if (
      !obj.character ||
      typeof obj.character !== 'object' ||
      Array.isArray(obj.character)
    ) {
      return {
        ok: false,
        reason: 'missing_character',
        error: 'Экспорт помечен как character, но поля character нет.',
      };
    }
    rawCharacters = [obj.character];
  } else if (kind === 'table') {
    rawCharacters = [];
  } else {
    if (!Array.isArray(obj.characters)) {
      return {
        ok: false,
        reason: 'missing_characters',
        error: 'Экспорт помечен как backup, но поля characters нет.',
      };
    }
    rawCharacters = obj.characters;
  }
  const rawArchivedCharacters: any[] =
    kind === 'backup' && Array.isArray(obj.archivedCharacters)
      ? obj.archivedCharacters
      : [];
  if (
    rawCharacters.length === 0 &&
    rawArchivedCharacters.length === 0 &&
    tables.length === 0
  ) {
    return {
      ok: false,
      reason: 'empty',
      error: 'Файл не содержит ни персонажей, ни столов.',
    };
  }

  if (
    kind === 'backup' &&
    typeof metadata.characterCount === 'number' &&
    metadata.characterCount !== rawCharacters.length
  ) {
    warnings.push({
      code: 'character_count_mismatch',
      params: {
        declared: metadata.characterCount,
        actual: rawCharacters.length,
      },
    });
  }
  if (
    kind !== 'character' &&
    typeof metadata.tableCount === 'number' &&
    metadata.tableCount !== tables.length
  ) {
    warnings.push({
      code: 'table_count_mismatch',
      params: { declared: metadata.tableCount, actual: tables.length },
    });
  }

  const characters: Partial<Character>[] = [];
  for (let index = 0; index < rawCharacters.length; index += 1) {
    const record = normalizeCharacterRecord(
      rawCharacters[index] as Record<string, unknown>,
      { applyDefaults: true },
    );
    const normalized = record.character;
    const errors = validateCharacterPayload(normalized, index, {
      // Неизвестный плагин уже даёт ошибку выше; здесь — известная редакция,
      // но лист не на текущей версии схемы: baseline такие не нормализует.
      unsupportedSchema:
        !record.supported && Boolean(resolveCharacterSystemId(normalized)),
    });
    if (errors.length > 0) {
      return {
        ok: false,
        reason: 'invalid_character',
        error: errors.join(' '),
      };
    }
    characters.push(normalized as Partial<Character>);
  }

  const archivedCharacters: Partial<Character>[] = [];
  for (let index = 0; index < rawArchivedCharacters.length; index += 1) {
    const record = normalizeCharacterRecord(
      rawArchivedCharacters[index] as Record<string, unknown>,
      { applyDefaults: true },
    );
    const normalized = record.character;
    const errors = validateCharacterPayload(
      normalized,
      characters.length + index,
      {
        unsupportedSchema:
          !record.supported && Boolean(resolveCharacterSystemId(normalized)),
      },
    );
    if (errors.length > 0) {
      return {
        ok: false,
        reason: 'invalid_character',
        error: errors.join(' '),
      };
    }
    archivedCharacters.push(normalized as Partial<Character>);
  }

  return {
    ok: true,
    kind,
    metadata: {
      appName: EXPORT_APP_NAME,
      format: EXPORT_FORMAT,
      version,
      kind,
      exportDate:
        typeof metadata.exportDate === 'string'
          ? metadata.exportDate
          : now.toISOString(),
      characterCount: kind === 'table' ? 0 : rawCharacters.length,
      ...(kind === 'character'
        ? { config: normalizeExportConfig(metadata.config) }
        : {
            tableCount: tables.length,
            ...(archivedCharacters.length > 0
              ? { archivedCharacterCount: archivedCharacters.length }
              : {}),
          }),
      ...(kind === 'backup' &&
      typeof metadata.account === 'string' &&
      metadata.account
        ? { account: metadata.account }
        : {}),
    },
    characters,
    archivedCharacters,
    tables,
    warnings,
  };
}
