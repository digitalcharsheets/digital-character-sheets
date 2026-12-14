/**
 * ─── LANDMARK: TRANSFER ENTRY ──────────────────────────────────────────────
 * Публичный вход системы переноса: переносимый стол, конверт 5.0 и его
 * сборка/разбор, лимиты импорта, импорт и owner-выгрузка столов. Потребители
 * берут эти символы из `@/lib/transfer`, не завязываясь на раскладку файлов.
 *
 * `portable-table.ts` и `export-*.ts` остаются в `src/lib`: карта систем
 * закрепляет эти пути за transfer, поэтому вход реэкспортирует их, а не
 * переносит. Манифест экспорта и экспорт столов уже лежат внутри системы.
 */

export * from '../portable-table';
export * from '../export-legacy';
export * from '../export-limits';
export * from '../export-parse';
export * from '../export-request';
export * from '../export-shared';
export * from '../export-utils';
export * from './import-service';
export * from './party-export';
export {
  EXPORT_EXCLUSIONS,
  EXPORT_MANIFEST,
  manifestShapes,
} from './export-manifest';
export type {
  ExportExclusion,
  ExportManifestEntry,
  ExportShape,
} from './export-manifest';

// Клиентская часть — отдельным входом (`shared.ts`), чтобы серверные очередь и
// импорт не попадали в браузерный бандл.
export * from './shared';
export * from './import-service';
export * from './party-export';
