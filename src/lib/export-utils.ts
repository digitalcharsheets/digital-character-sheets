// src/lib/export-utils.ts

'use client';

import {
  getCharacterModule,
  resolveCharacterSystemId,
} from '@/games/character-system';
import { getGameDefinition } from '@/games/games';
import type {
  ExcelCell,
  ExportTranslate,
  GameExportConfig,
} from '@/games/types';

import { isNonPortableField, toPortableCharacter } from './character-portable';
import { normalizeCharacterRecord } from './character-version';
import {
  buildBackupEnvelope,
  buildTableEnvelope,
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  LEGACY_EXPORT_APP_NAMES,
  type BackupExport,
  type ExportData,
  type ExportKind,
  type ExportMetadata,
  type TableExport,
} from './export-shared';
import { translations } from './i18n';
import { parsePortableTable, type PortableTable } from './portable-table';
import { Character } from './types';

/** Конфиг секций экспорта; тип живёт в контракте модулей. */
export type ExportConfig = GameExportConfig;

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  includeBasicInfo: true,
  includeStats: true,
  includeCombat: true,
  includeEquipment: true,
  includeInventory: true,
  includeSpells: true,
  includeNarrative: true,
  includeProgression: true,
  includeCompanions: true,
  includeQuestLog: true,
  includeCustomHouseRules: true,
};

/**
 * ─── LANDMARK: EXPORT FORMAT ────────────────────────────────────────────────
 * Единый конверт для одиночного листа, одиночного стола и полного бэкапа:
 *
 *   {
 *     "metadata": {
 *       "appName": "Digital Character Sheets",
 *       "format": "dcs-export",
 *       "version": "4.0",              // версия ФОРМАТА, не приложения
 *       "kind": "character" | "table" | "backup",
 *       "exportDate": "2026-11-08T…Z",
 *       "characterCount": 1,
 *       "tableCount": 1,               // только для table/backup
 *       "account": "petya",            // только для backup
 *       "config": { … }                // только для character (секции)
 *     },
 *     "character": { … }               // kind=character
 *     "table": { … }                   // kind=table
 *     "characters": [ … ]              // kind=backup
 *     "tables": [ … ]                  // kind=backup (в 3.0 поля нет)
 *   }
 *
 * Экспорт пишет 4.0: в персонаже `systemId` (id плагина) и `schemaVersion: 2`.
 * Импорт принимает 4.0 и 3.0 нативно, а 2.0/2.1 — с миграцией листа по
 * правилам v2. Старые файлы (просто массив листов, голый лист, конверт v1
 * без format/kind) импорт намеренно не принимает — при попытке будет понятная
 * ошибка «переэкспортируйте файл».
 */
export {
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  LEGACY_EXPORT_APP_NAMES,
} from './export-shared';
export type {
  BackupExport,
  ExportData,
  ExportKind,
  ExportMetadata,
  TableExport,
} from './export-shared';
const EXPORT_FORMAT_MAJOR = 4;
/**
 * Версии, которые импорт читает без изменений (3.0) или с миграцией листа
 * (2.0/2.1). Столы появились в 4.0.
 */
const LEGACY_EXPORT_MAJORS = [2, 3];

export const sanitizeData = (data: any): any => {
  if (Array.isArray(data)) {
    return data.map(sanitizeData);
  }
  if (data !== null && typeof data === 'object') {
    const sanitizedObj: any = {};
    for (const [key, value] of Object.entries(data)) {
      const cleanKey = key.trim();
      // userId, провенанс миграции, старые Firestore-поля и служебные
      // маркеры записи не переносятся (см. character-portable.ts).
      if (isNonPortableField(cleanKey)) continue;
      sanitizedObj[cleanKey] = sanitizeData(value);
    }
    return sanitizedObj;
  }
  if (typeof data === 'string') {
    return data.trim();
  }
  return data;
};

function validateCharacterPayload(
  character: any,
  index: number,
  options: { allowUnknownSystem?: boolean } = {},
): string[] {
  const label = `Персонаж #${index + 1}`;
  if (!character || typeof character !== 'object' || Array.isArray(character)) {
    return [`${label}: ожидался объект.`];
  }
  const errors: string[] = [];
  if (!options.allowUnknownSystem && !resolveCharacterSystemId(character)) {
    errors.push(
      `${label}: неизвестная игровая система ${JSON.stringify(
        character.systemId ?? character.gameSystem,
      )}.`,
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

function assertExportable(
  characters: any[],
  options: { allowUnknownSystem?: boolean } = {},
): void {
  const errors = characters.flatMap((character, index) =>
    validateCharacterPayload(character, index, options),
  );
  if (errors.length > 0) {
    throw new Error(`Экспорт отменён: ${errors.join(' ')}`);
  }
}

/** Часть имени файла без символов, недопустимых в ФС; пробелы → `_`. */
export function sanitizeFilenamePart(
  value: string,
  fallback = 'character',
): string {
  const cleaned = String(value ?? '')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  const safe = (cleaned || fallback).slice(0, 80).replace(/[._]+$/g, '');
  return safe || fallback;
}

/**
 * Имена файлов:
 *   dcs_character_<имя>_<YYYY-MM-DD>.json
 *   dcs_table_<имя>_<YYYY-MM-DD>.json
 *   dcs_backup_<логин>_<YYYY-MM-DD>.json
 *
 * Имя файла не входит в формат: импорт смотрит только внутрь, поэтому старые
 * `dcs_characters_all_*` открываются как обычно.
 */
export function exportFileName(
  kind: ExportKind,
  options: {
    name?: string;
    login?: string;
    date?: Date;
    extension?: 'json' | 'xlsx';
  } = {},
): string {
  const date = (options.date ?? new Date()).toISOString().slice(0, 10);
  const extension = options.extension ?? 'json';
  if (kind === 'character') {
    return `dcs_character_${sanitizeFilenamePart(options.name || '', 'character')}_${date}.${extension}`;
  }
  if (kind === 'table') {
    return `dcs_table_${sanitizeFilenamePart(options.name || '', 'table')}_${date}.${extension}`;
  }
  return `dcs_backup_${sanitizeFilenamePart(options.login || '', 'account')}_${date}.${extension}`;
}

export function buildCharacterExport(
  character: Character,
  config: ExportConfig,
  now = new Date(),
): ExportData {
  const normalized = normalizeCharacterRecord(
    character as unknown as Record<string, unknown>,
  ).character;
  const portable = toPortableCharacter(
    normalized as unknown as Record<string, unknown>,
  ) as unknown as Character;
  // Плагин может быть удалён из сборки: JSON-экспорт его листа не пропадает.
  assertExportable([portable], { allowUnknownSystem: true });
  return {
    metadata: {
      appName: EXPORT_APP_NAME,
      format: EXPORT_FORMAT,
      version: EXPORT_FORMAT_VERSION,
      kind: 'character',
      exportDate: now.toISOString(),
      characterCount: 1,
      config,
    },
    character: filterCharacterForExport(portable, config),
  };
}

/**
 * Канонизировать столы на выходе: тот же разбор, что и на импорте, поэтому
 * файл не может уехать с полем, которое импорт потом отвергнет.
 */
function assertPortableTables(tables: PortableTable[]): PortableTable[] {
  return tables.map((table, index) => {
    const parsed = parsePortableTable(table, `Стол #${index + 1}`);
    if (!parsed.ok || !parsed.table) {
      throw new Error(`Экспорт отменён: ${parsed.errors.join(' ')}`);
    }
    return parsed.table;
  });
}

export function buildTableExport(
  table: PortableTable,
  now = new Date(),
): TableExport {
  const [portable] = assertPortableTables([table]);
  return buildTableEnvelope(portable, { now });
}

export function buildBackupExport(
  characters: Character[],
  options: {
    account?: string;
    tables?: PortableTable[];
    now?: Date;
  } = {},
): BackupExport {
  const portable = characters.map(
    (character) =>
      toPortableCharacter(
        normalizeCharacterRecord(
          character as unknown as Record<string, unknown>,
        ).character as unknown as Record<string, unknown>,
      ) as unknown as Character,
  );
  assertExportable(portable, { allowUnknownSystem: true });
  return buildBackupEnvelope({
    characters: portable as unknown as Partial<Character>[],
    tables: assertPortableTables(options.tables ?? []),
    account: options.account,
    now: options.now,
  });
}

/**
 * Машинный код ошибки разбора файла. UI переводит его через i18n, а `error`
 * остаётся человекочитаемой диагностикой (тесты и логи).
 */
export type ExportParseErrorReason =
  | 'bad_format'
  | 'no_metadata'
  | 'foreign_format'
  | 'foreign_app'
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

export type ParseExportResult =
  | {
      ok: true;
      kind: ExportKind;
      metadata: ExportMetadata;
      characters: Partial<Character>[];
      tables: PortableTable[];
      warnings: string[];
    }
  | { ok: false; error: string; reason: ExportParseErrorReason };

/**
 * Разобрать и проверить файл экспорта. Принимает 4.0 (character/table/backup),
 * 3.0 (character/backup) и 2.x (с миграцией листа): metadata (format/appName/
 * version/kind) + character | table | characters + tables.
 * Всё остальное — ошибка с подсказкой, без «угадывания» старого формата.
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
      error: `Неизвестный формат${metadata.format ? ` «${metadata.format}»` : ''}: поддерживается только ${EXPORT_FORMAT} v${EXPORT_FORMAT_MAJOR}.`,
    };
  }
  if (
    metadata.appName !== EXPORT_APP_NAME &&
    !LEGACY_EXPORT_APP_NAMES.includes(String(metadata.appName))
  ) {
    return {
      ok: false,
      reason: 'foreign_app',
      error: `Файл создан другим приложением (${metadata.appName || 'неизвестно'}), импорт отменён.`,
    };
  }

  const version = String(metadata.version ?? '');
  const major = Number.parseInt(version.split('.')[0], 10);
  if (!version || !Number.isFinite(major)) {
    return {
      ok: false,
      reason: 'no_version',
      error: 'В metadata не указана версия формата.',
    };
  }
  const supported =
    major === EXPORT_FORMAT_MAJOR || LEGACY_EXPORT_MAJORS.includes(major);
  if (!supported) {
    return {
      ok: false,
      reason: 'unsupported_version',
      error: `Неподдерживаемая версия формата ${version}: поддерживаются 2.0/2.1 (с миграцией листа), 3.0 и ${EXPORT_FORMAT_MAJOR}.x.`,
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
  if (kind === 'table' && major < EXPORT_FORMAT_MAJOR) {
    return {
      ok: false,
      reason: 'unsupported_version',
      error: `Тип table появился в формате ${EXPORT_FORMAT_MAJOR}.0, файл ${version} его не содержит.`,
    };
  }

  const warnings: string[] = [];

  // Столы: одиночный (`table`) или массив у бэкапа 4.0. Конверт 3.0 поля
  // `tables` не знает, поэтому у него оно просто игнорируется.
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
    const parsed = parsePortableTable(obj.table, 'Стол');
    warnings.push(...parsed.warnings);
    if (!parsed.ok || !parsed.table) {
      return {
        ok: false,
        reason: 'invalid_table',
        error: parsed.errors.join(' '),
      };
    }
    tables.push(parsed.table);
  } else if (kind === 'backup' && major >= EXPORT_FORMAT_MAJOR) {
    if (obj.tables !== undefined) {
      if (!Array.isArray(obj.tables)) {
        return {
          ok: false,
          reason: 'invalid_table',
          error: 'В бэкапе поле tables должно быть массивом.',
        };
      }
      for (let index = 0; index < obj.tables.length; index += 1) {
        const parsed = parsePortableTable(
          obj.tables[index],
          `Стол #${index + 1}`,
        );
        warnings.push(...parsed.warnings);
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
  if (rawCharacters.length === 0 && tables.length === 0) {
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
    warnings.push(
      `В metadata указано ${metadata.characterCount} персонажей, в файле ${rawCharacters.length}.`,
    );
  }
  if (
    kind !== 'character' &&
    typeof metadata.tableCount === 'number' &&
    metadata.tableCount !== tables.length
  ) {
    warnings.push(
      `В metadata указано ${metadata.tableCount} столов, в файле ${tables.length}.`,
    );
  }

  const characters: Partial<Character>[] = [];
  for (let index = 0; index < rawCharacters.length; index += 1) {
    const normalized = normalizeCharacterRecord(
      rawCharacters[index] as Record<string, unknown>,
      { applyDefaults: true },
    ).character;
    const errors = validateCharacterPayload(normalized, index);
    if (errors.length > 0) {
      return {
        ok: false,
        reason: 'invalid_character',
        error: errors.join(' '),
      };
    }
    characters.push(normalized as Partial<Character>);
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
        : { tableCount: tables.length }),
      ...(kind === 'backup' &&
      typeof metadata.account === 'string' &&
      metadata.account
        ? { account: metadata.account }
        : {}),
    },
    characters,
    tables,
    warnings,
  };
}

export type ImportResult = {
  success: boolean;
  kind?: ExportKind;
  data?: ExportData;
  batchData?: Partial<Character>[];
  tables?: PortableTable[];
  warnings?: string[];
  error?: string;
  /** Машинный код: UI показывает перевод, `error` остаётся диагностикой. */
  reason?: ExportParseErrorReason;
};

/**
 * ─── LANDMARK: EXPORT FIELD SELECTION ─────────────────────────────────────
 * Состав JSON-полей задаёт адаптер модуля; ядро добавляет только идентичность
 * конверта (`id`, `systemId`, `schemaVersion`, legacy `gameSystem`).
 */
export const filterCharacterForExport = (
  character: Character,
  config: ExportConfig,
): Partial<Character> => {
  const normalized = normalizeCharacterRecord(
    character as unknown as Record<string, unknown>,
  ).character;
  const gameModule = getCharacterModule(normalized);
  if (!gameModule) {
    // Плагин не установлен (удалён из сборки): отдаём переносимые поля
    // как есть, чтобы JSON-экспорт работал. Служебные поля (включая `rev`)
    // отсекает тот же список, что и для установленной редакции.
    return toPortableCharacter(
      normalized as unknown as Record<string, unknown>,
    ) as unknown as Partial<Character>;
  }

  const fields = gameModule.export.toPortableJson(normalized, config);
  return {
    id: normalized.id,
    gameSystem: normalized.gameSystem,
    systemId: normalized.systemId ?? gameModule.id,
    ...(normalized.schemaVersion !== undefined
      ? { schemaVersion: normalized.schemaVersion }
      : {}),
    ...fields,
  } as unknown as Partial<Character>;
};

function downloadJsonFile(data: unknown, filename: string): void {
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Одиночный лист → `dcs_character_<имя>_<дата>.json`.
 * Перед выгрузкой данные проверяются: битый лист не превращается в «тихо
 * сломанный» файл, а возвращает ошибку (UI показывает её).
 */
export const exportCharacterToJSON = (
  character: Character,
  config: ExportConfig,
): { success: boolean; error?: string; filename?: string } => {
  try {
    const payload = buildCharacterExport(character, config);
    const filename = exportFileName('character', { name: character.name });
    downloadJsonFile(payload, filename);
    return { success: true, filename };
  } catch (error) {
    console.error('Character export failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Export failed.',
    };
  }
};

export const importCharacterFromJSON = (file: File): Promise<ImportResult> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsedJson = JSON.parse(String(e.target?.result ?? ''));
        const parsed = parseExportPayload(parsedJson);

        if (!parsed.ok) {
          resolve({
            success: false,
            error: parsed.error,
            reason: parsed.reason,
          });
          return;
        }

        if (parsed.kind === 'table') {
          resolve({
            success: true,
            kind: 'table',
            tables: parsed.tables,
            warnings: parsed.warnings,
          });
          return;
        }

        if (parsed.kind === 'backup') {
          resolve({
            success: true,
            kind: 'backup',
            batchData: parsed.characters,
            tables: parsed.tables,
            warnings: parsed.warnings,
          });
          return;
        }

        resolve({
          success: true,
          kind: 'character',
          data: {
            metadata: parsed.metadata,
            character: parsed.characters[0],
          },
          batchData: parsed.characters,
          warnings: parsed.warnings,
        });
      } catch (err) {
        console.error('Import parse error:', err);
        resolve({
          success: false,
          reason: 'bad_json',
          error: 'Failed to parse JSON file. Ensure it is a valid backup.',
        });
      }
    };
    reader.onerror = () =>
      resolve({ success: false, error: 'Failed to read file.' });
    reader.readAsText(file);
  });
};

/**
 * ─── LANDMARK: IMPORT MERGE ────────────────────────────────────────────────
 * Ядро только нормализует обе стороны и проверяет, что редакции совпадают;
 * какие поля сливать — решает плагин (`module.merge`). Ядро не знает
 * конкретных редакций.
 */
export const mergeImportedData = (
  targetCharacter: Character,
  importedData: ExportData,
  importConfig: ExportConfig,
): Character => {
  const target = normalizeCharacterRecord(
    targetCharacter as unknown as Record<string, unknown>,
    { applyDefaults: true },
  ).character;
  const source = normalizeCharacterRecord(
    (importedData.character ?? {}) as unknown as Record<string, unknown>,
    { applyDefaults: true },
  ).character;
  const targetSystemId = resolveCharacterSystemId(target);
  const sourceSystemId = resolveCharacterSystemId(source);

  if (sourceSystemId && targetSystemId && sourceSystemId !== targetSystemId) {
    throw new Error(
      'Нельзя слить лист другой редакции в существующий персонаж: создайте нового.',
    );
  }

  const gameModule = getCharacterModule(target);
  if (typeof gameModule?.merge !== 'function') {
    throw new Error(
      `Плагин "${targetSystemId ?? 'неизвестно'}" не умеет сливать импортированные данные.`,
    );
  }

  return gameModule.merge(
    target,
    source as unknown as Record<string, unknown>,
    importConfig,
  ) as Character;
};

// LANDMARK: EXCEL_LEDGER
/** Английский словарь по умолчанию: тесты и вызовы без контекста языка. */
const defaultExcelTranslate: ExportTranslate = (key) =>
  translations.en[key] ?? key;

/**
 * ─── LANDMARK: EXCEL SHEET ASSEMBLY ───────────────────────────────────────
 * Технический блок + секции из адаптера модуля. Структура человекочитаемой
 * части живёт в `src/games/<id>/excel.ts`, поэтому новая игра не требует
 * правок этого файла.
 */
function buildCharacterSheetRows(
  character: Character,
  translate: ExportTranslate,
  now = new Date(),
): ExcelCell[][] {
  const gameModule = getCharacterModule(character);
  if (!gameModule) {
    throw new Error(
      `Неизвестная редакция персонажа: ${character.systemId ?? character.gameSystem}`,
    );
  }
  const gameDefinition = getGameDefinition(gameModule.gameId);
  const data: ExcelCell[][] = [
    [translate('io.excel.exportTitle').toUpperCase()],
    [translate('io.excel.app'), EXPORT_APP_NAME],
    [translate('io.excel.format'), EXPORT_FORMAT],
    [translate('io.excel.formatVersion'), EXPORT_FORMAT_VERSION],
    [translate('io.excel.kind'), 'character'],
    [translate('io.excel.exportDate'), now.toISOString()],
    [translate('io.excel.characterId'), character.id],
    [translate('io.excel.character'), character.name],
    [
      translate('io.excel.gameSystem'),
      gameDefinition
        ? `${translate(gameDefinition.nameKey)} · ${translate(gameModule.nameKey)}`
        : character.gameSystem,
    ],
    [],
  ];

  const sections = gameModule.export.buildExcelSections(
    character,
    DEFAULT_EXPORT_CONFIG,
    translate,
  );
  for (const section of sections) {
    data.push([section.title.toUpperCase()]);
    data.push([]);
    for (const row of section.rows) data.push([...row]);
    data.push([]);
  }
  return data;
}

/** Имя листа Excel: без `[]:*?/\\`, не длиннее 31 символа. */
function excelSheetName(character: Character): string {
  const cleaned = String(character.name || '')
    .replace(/[\[\]:*?\/\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Character').slice(0, 31);
}

const EXCEL_COLUMNS = [
  { wch: 35 }, // Column A: Labels
  { wch: 40 }, // Column B: Values / Description
  { wch: 40 }, // Column C: Notes / Additional
  { wch: 15 }, // Column D: Additional
  { wch: 15 }, // Column E: Additional
  { wch: 15 }, // Column F: Additional
  { wch: 20 }, // Column G: Additional
  { wch: 20 }, // Column H: Additional
  { wch: 30 }, // Column I: Notes/Description
];

/**
 * Собрать книгу в Web Worker. `null` — воркер недоступен/упал: вызывающий
 * откатывается на прежний синхронный путь в главном потоке.
 */
async function buildWorkbookInWorker(
  rows: ExcelCell[][],
  sheetName: string,
  columns: { wch: number }[],
): Promise<ArrayBuffer | null> {
  if (typeof Worker === 'undefined') return null;
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./excel-export.worker.js', import.meta.url));
    } catch {
      resolve(null);
      return;
    }
    const timer = setTimeout(() => {
      worker.terminate();
      resolve(null);
    }, 30_000);
    worker.onmessage = (
      event: MessageEvent<{ ok: boolean; buffer?: ArrayBuffer }>,
    ) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(event.data?.ok && event.data.buffer ? event.data.buffer : null);
    };
    worker.onerror = () => {
      clearTimeout(timer);
      worker.terminate();
      resolve(null);
    };
    worker.postMessage({ rows, sheetName, columns });
  });
}

/** Скачать готовый xlsx из ArrayBuffer (браузер). */
function downloadWorkbook(buffer: ArrayBuffer, filename: string): void {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * xlsx-выгрузка одного листа: `dcs_character_<имя>_<YYYY-MM-DD>.xlsx`.
 * Внутри — стандартный технический блок (appName/format/version/kind/дата),
 * затем человекочитаемый лист по секциям. Данные проверяются так же, как при
 * JSON-экспорте: битый лист не превращается в файл.
 */
export const exportCharacterToExcel = async (
  character: Character,
  now = new Date(),
  translate: ExportTranslate = defaultExcelTranslate,
): Promise<{ success: boolean; filename?: string; error?: string }> => {
  try {
    const normalized = normalizeCharacterRecord(
      character as unknown as Record<string, unknown>,
    ).character;
    const errors = validateCharacterPayload(normalized, 0);
    if (errors.length > 0) {
      return { success: false, error: `Экспорт отменён: ${errors.join(' ')}` };
    }

    const rows = buildCharacterSheetRows(normalized, translate, now);
    const sheetName = excelSheetName(character);
    const filename = exportFileName('character', {
      name: character.name,
      date: now,
      extension: 'xlsx',
    });

    const buffer = await buildWorkbookInWorker(rows, sheetName, EXCEL_COLUMNS);
    if (buffer) {
      downloadWorkbook(buffer, filename);
      return { success: true, filename };
    }

    // Воркер недоступен (старый браузер/тестовый Node) — прежний путь.
    const XLSX = await import('xlsx');
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    worksheet['!cols'] = EXCEL_COLUMNS;
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    XLSX.writeFile(workbook, filename);
    return { success: true, filename };
  } catch (error) {
    console.error('Excel export failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Export failed.',
    };
  }
};
