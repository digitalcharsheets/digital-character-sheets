import type { GameExportConfig } from '@/games/types';

import type { PortableTable } from './portable-table';
import type { Character } from './types';

/**
 * ─── LANDMARK: EXPORT ENVELOPE ─────────────────────────────────────────────
 * Конверт резервной копии: только данные, без браузерных API. Живёт отдельно
 * от `export-utils.ts`, потому что тот помечен `'use client'` (там скачивание
 * через `Blob` и `<a>`), а конверт нужен и серверу — например, выгрузке до
 * принятия политики (`/api/auth/pre-consent`). Next не даёт вызывать
 * клиентскую функцию из route handler: именно на этом падал экспорт.
 *
 * Формат — 5.10: конверт `character | table | backup`; у стола сцены
 * (schema v11: `arc`, `path`-контуры L/C/A с `fillRule`, `groupId`
 * примитивов и токенов, `width` у всех фигур, аффинная `matrix` и
 * обязательная `texture` `off|soft|strong` сохраняются как есть),
 * `activeSceneIndex`, главы (`chapters`), локации с расстановкой
 * (`locations`, с 5.3 — холст `cols`/`rows`), переходы сцен (`portals`,
 * 5.2) и все четыре флага видимости, отсутствующие поля настроек получают
 * серверные дефолты. Импорт читает major 5 и принимает
 * 5.0/5.1/5.2/5.3/5.4/5.5/5.6/5.7/5.8/5.9/5.10: `folder` из 5.0 превращается в
 * главы, иерархия 5.1 переносится как есть, у 5.2 восстанавливаются порталы
 * по индексам сцен, у 5.0–5.2 холст локации строится по bbox размещённых
 * сцен; сцены 5.9 — v11 и переносятся как есть (с `matrix`, `texture`,
 * `groupId` токенов и `width` новых фигур); 5.10 добавляет `visibleToPlayers`
 * у локаций; 5.9 без `texture` — ошибка
 * формата; сцены 5.8 (v10) поднимаются до v11 тождественным
 * `upgradeSceneV10` (с `matrix`, `texture` и группами токенов, без `width`
 * у rect/ellipse/polygon/замкнутой arc), 5.7 (v9) — `upgradeSceneV9` (без
 * групп токенов), 5.6 (v8) — `upgradeSceneV8` с `texture: 'off'`, 5.5 (v7)
 * — `upgradeSceneV7`, 5.4 (v6) — `upgradeSceneV6`, а содержимое сцен
 * 5.0–5.3 (v5) — цепочкой v5→v11; старые сцены без поля получают `off`.
 * Старые версии и старое имя приложения отклоняются с просьбой
 * переэкспортировать данные (`export-parse.ts`). Сборку стола см.
 * `portable-table.ts`: он же отвечает за отсутствие uid, участников,
 * `memberId` и invite hash в файле.
 */
export const EXPORT_APP_NAME = 'Digital Character Sheets';
export const EXPORT_FORMAT = 'dcs-export';
export const EXPORT_FORMAT_VERSION = '5.10';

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

export type ExportKind = 'character' | 'table' | 'backup';

export interface ExportMetadata {
  appName: typeof EXPORT_APP_NAME;
  format: typeof EXPORT_FORMAT;
  version: string;
  kind: ExportKind;
  exportDate: string;
  characterCount: number;
  /** Только для `table`/`backup`: сколько столов в файле. */
  tableCount?: number;
  /** Только для `backup`: сколько архивных листов в файле. */
  archivedCharacterCount?: number;
  /** Только для `character`: какие секции листа выгружены. */
  config?: GameExportConfig;
  account?: string;
}

/** Одиночный лист (`kind: character`). */
export interface ExportData {
  metadata: ExportMetadata;
  character: Partial<Character>;
}

/** Одиночный стол (`kind: table`). */
export interface TableExport {
  metadata: ExportMetadata;
  table: PortableTable;
}

/** Полный бэкап (`kind: backup`): листы и owner-столы. */
export interface BackupExport {
  metadata: ExportMetadata;
  characters: Array<Partial<Character>>;
  /** Архивные листы: право на доступ отдаёт и их (D16). */
  archivedCharacters?: Array<Partial<Character>>;
  tables: PortableTable[];
}

export interface BackupEnvelopeInput {
  characters: Array<Partial<Character>>;
  archivedCharacters?: Array<Partial<Character>>;
  tables?: PortableTable[];
  account?: string;
  now?: Date;
}

/** Собрать конверт резервной копии из уже переносимых листов и столов. */
export function buildBackupEnvelope(input: BackupEnvelopeInput): BackupExport {
  const tables = input.tables ?? [];
  const archived = input.archivedCharacters ?? [];
  const now = input.now ?? new Date();
  return {
    metadata: {
      appName: EXPORT_APP_NAME,
      format: EXPORT_FORMAT,
      version: EXPORT_FORMAT_VERSION,
      kind: 'backup',
      exportDate: now.toISOString(),
      characterCount: input.characters.length,
      tableCount: tables.length,
      ...(archived.length > 0
        ? { archivedCharacterCount: archived.length }
        : {}),
      ...(input.account ? { account: input.account } : {}),
    },
    characters: input.characters,
    ...(archived.length > 0 ? { archivedCharacters: archived } : {}),
    tables,
  };
}

/** Собрать конверт одиночного стола из уже переносимого стола. */
export function buildTableEnvelope(
  table: PortableTable,
  options: { now?: Date } = {},
): TableExport {
  const now = options.now ?? new Date();
  return {
    metadata: {
      appName: EXPORT_APP_NAME,
      format: EXPORT_FORMAT,
      version: EXPORT_FORMAT_VERSION,
      kind: 'table',
      exportDate: now.toISOString(),
      characterCount: 0,
      tableCount: 1,
    },
    table,
  };
}
