/**
 * Лимиты **импорта** файлов обмена данными: один стол — 8 MiB, полный
 * бэкап — 20 MiB. Числа заданы планом обмена и проверяются на теле запроса
 * до разбора; больше — `413 payload_too_large`, без усечения.
 *
 * Экспорт этими лимитами не ограничен: право на доступ к своим данным не
 * зависит от размера (см. docs/export-format.md).
 */

/** Один стол в конверте. */
export const EXPORT_TABLE_IMPORT_MAX_BYTES = 8 * 1024 * 1024;

/** Полный бэкап: листы + owner-столы. */
export const EXPORT_BACKUP_IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** Размер JSON в байтах UTF-8: `TextEncoder` есть и в браузере, и в Node. */
export function exportJsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
