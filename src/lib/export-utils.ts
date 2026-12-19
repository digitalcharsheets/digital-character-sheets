// src/lib/export-utils.ts

'use client';

import {
  getCharacterModule,
  resolveCharacterSystemId,
} from '@/games/character-system';
import { getGameDefinition } from '@/games/games';
import type { ExcelCell, ExportTranslate } from '@/games/types';
import {
  normalizeCharacterRecord,
  toPortableCharacter,
} from '@/lib/characters/shared';

import { stripLegacyExportFields } from './export-legacy';
import { validateCharacterPayload } from './export-parse';
import {
  buildBackupEnvelope,
  buildTableEnvelope,
  DEFAULT_EXPORT_CONFIG,
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  type BackupExport,
  type ExportConfig,
  type ExportData,
  type ExportKind,
  type TableExport,
} from './export-shared';
import { translations } from './i18n/translations';
import { parsePortableTable, type PortableTable } from './portable-table';
import { Character } from './types';

export { DEFAULT_EXPORT_CONFIG } from './export-shared';
export type { ExportConfig } from './export-shared';
export {
  IMPORT_ERROR_I18N_KEYS,
  parseExportPayload,
  sanitizeData,
} from './export-parse';
export type { ExportParseErrorReason, ParseExportResult } from './export-parse';

/**
 * ─── LANDMARK: EXPORT FORMAT ────────────────────────────────────────────────
 * Единый конверт для одиночного листа, одиночного стола и полного бэкапа:
 *
 *   {
 *     "metadata": {
 *       "appName": "Digital Character Sheets",
 *       "format": "dcs-export",
 *       "version": "5.9",              // версия ФОРМАТА, не приложения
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
 *     "tables": [ … ]                  // kind=backup
 *   }
 *
 * Экспорт пишет 5.9: в персонаже `systemId` (id плагина) и текущий
 * `schemaVersion`, в столе — главы, локации с холстом `cols`/`rows`,
 * расстановку и сцены schema v11 (`arc`, `path`-контуры L/C/A с `fillRule`,
 * `groupId` примитивов и токенов, `width` у всех фигур, аффинная `matrix` и
 * обязательная `texture` сохраняются); поля прежних версий (`gameSystem`,
 * `advancedPath`/`alternatePath`, `migratedFrom*`, `originalFirebaseId`,
 * `Document ID`, `_key`, `email`) в файл не попадают. Импорт принимает
 * major 5.0–5.9: `folder` 5.0 превращается в главы, локация без холста из
 * 5.0–5.2 получает легаси-холст по bbox, сцены 5.8 поднимаются до v11
 * тождественным `upgradeSceneV10` (с группами токенов), 5.7 — до v11
 * `upgradeSceneV9`, 5.6 — `upgradeSceneV8` (`texture: 'off'`), 5.5 —
 * `upgradeSceneV7`, 5.4 — `upgradeSceneV6`, а 5.0–5.3 — цепочкой v5→v11;
 * 5.9 переносится как есть (включая группы токенов и `width` новых фигур),
 * а 5.9 без `texture` — ошибка формата; в 5.0–5.8 `width` у
 * rect/ellipse/polygon/замкнутой arc не существовал и даёт `invalid_table`.
 * Файлы 2.0–4.1, минор новее текущего и старое имя приложения отклоняются
 * понятной ошибкой «переэкспортируйте данные»; конвертера старых форматов
 * нет.
 */
export {
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
} from './export-shared';
export type {
  BackupExport,
  ExportData,
  ExportKind,
  ExportMetadata,
  TableExport,
} from './export-shared';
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
  const portable = stripLegacyExportFields(
    toPortableCharacter(normalized as unknown as Record<string, unknown>),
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
    archivedCharacters?: Character[];
    tables?: PortableTable[];
    now?: Date;
  } = {},
): BackupExport {
  const portable = characters.map(
    (character) =>
      stripLegacyExportFields(
        toPortableCharacter(
          normalizeCharacterRecord(
            character as unknown as Record<string, unknown>,
          ).character as unknown as Record<string, unknown>,
        ),
      ) as unknown as Character,
  );
  assertExportable(portable, { allowUnknownSystem: true });
  const archived = (options.archivedCharacters ?? []).map(
    (character) =>
      stripLegacyExportFields(
        toPortableCharacter(
          normalizeCharacterRecord(
            character as unknown as Record<string, unknown>,
          ).character as unknown as Record<string, unknown>,
        ),
      ) as unknown as Partial<Character>,
  );
  return buildBackupEnvelope({
    characters: portable as unknown as Partial<Character>[],
    archivedCharacters: archived,
    tables: assertPortableTables(options.tables ?? []),
    account: options.account,
    now: options.now,
  });
}

/**
 * ─── LANDMARK: EXPORT FIELD SELECTION ─────────────────────────────────────
 * Состав JSON-полей задаёт адаптер модуля; ядро добавляет только идентичность
 * конверта (`id`, `systemId`, `schemaVersion`). Поля данных прежних версий
 * вырезаются и у адаптера, и у fallback удалённого плагина: файл 5.9 не
 * должен нести legacy даже из непереэкспортированного листа.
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
    // как есть, чтобы JSON-экспорт работал. Служебные и legacy-поля
    // отсекаются на выходе, как и для установленной редакции.
    return stripLegacyExportFields(
      toPortableCharacter(normalized as unknown as Record<string, unknown>),
    ) as unknown as Partial<Character>;
  }

  const fields = stripLegacyExportFields(
    gameModule.export.toPortableJson(normalized, config),
  );
  return {
    id: normalized.id,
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
      `Неизвестная редакция персонажа: ${character.systemId ?? 'unknown'}`,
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
      // Название берём из реестра; если определения игры нет, в файле остаётся
      // id редакции, а не поле листа: ядро не угадывает игру по данным.
      gameDefinition
        ? `${translate(gameDefinition.nameKey)} · ${translate(gameModule.nameKey)}`
        : (character.systemId ?? gameModule.id),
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
    // Адаптер получает лист без legacy-полей: даже если он ещё умеет их
    // печатать, в xlsx они не попадут.
    const clean = stripLegacyExportFields(
      normalized as unknown as Record<string, unknown>,
    ) as unknown as Character;
    const errors = validateCharacterPayload(clean, 0);
    if (errors.length > 0) {
      return { success: false, error: `Экспорт отменён: ${errors.join(' ')}` };
    }

    const rows = buildCharacterSheetRows(clean, translate, now);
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

    // Воркер недоступен: в production второй копии SheetJS нет — только
    // vendor-бандл, поэтому честно сообщаем об ошибке.
    if (process.env.NODE_ENV === 'test') {
      const { exportWorkbookOnMainThread } =
        await import('./excel-export-test-fallback');
      return exportWorkbookOnMainThread(
        rows,
        sheetName,
        filename,
        EXCEL_COLUMNS,
      );
    }
    return {
      success: false,
      error: 'Excel export requires a browser worker.',
    };
  } catch (error) {
    console.error('Excel export failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Export failed.',
    };
  }
};
