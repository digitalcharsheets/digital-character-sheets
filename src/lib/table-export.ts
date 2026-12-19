/**
 * Клиентская часть экспорта стола: имя файла и сборка конверта без реестра
 * игр и словарей. Тяжёлый экспорт листа/бэкапа живёт в `export-utils.ts`,
 * который реэкспортирует эти функции для прежних потребителей.
 */

import {
  buildTableEnvelope,
  type ExportKind,
  type TableExport,
} from './export-shared';
import { parsePortableTable, type PortableTable } from './portable-table';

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

/**
 * Канонизировать столы на выходе: тот же разбор, что и на импорте, поэтому
 * файл не может уехать с полем, которое импорт потом отвергнет.
 */
export function assertPortableTables(tables: PortableTable[]): PortableTable[] {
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
