/**
 * ─── LANDMARK: TRANSFER SHARED ──────────────────────────────────────────────
 * Клиентская часть системы переноса: конверт, портируемые формы, разбор и
 * сборка файла. Без `node:*` и без DOM-зависимостей — эти модули собирают
 * JSON в браузере (диалоги выгрузки/импорта) и на сервере.
 */
export * from '../export-legacy';
export * from '../export-limits';
export * from '../export-parse';
export * from '../export-request';
export * from '../export-shared';
export * from '../export-utils';
export * from '../portable-table';
