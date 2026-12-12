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
 * Формат — 4.1 (additive к 4.0 и 3.0): у стола появились сцены,
 * `activeSceneIndex` и все четыре флага видимости; 4.0 без них читается с
 * серверными дефолтами. `kind` вырос до `character | table | backup` ещё в
 * 4.0, конверт 3.0 читается без миграции. Сборку стола см.
 * `portable-table.ts`: он же отвечает за отсутствие uid, участников,
 * `memberId` и invite hash в файле.
 */
export const EXPORT_APP_NAME = 'Digital Character Sheets';
export const EXPORT_FORMAT = 'dcs-export';
export const EXPORT_FORMAT_VERSION = '4.1';

/**
 * Имена, которые писали прошлые версии приложения. Импорт обязан их
 * принимать: иначе свежий билд отказался бы открывать бэкапы, сделанные до
 * переименования, — а имя приложения не является частью версии формата.
 */
export const LEGACY_EXPORT_APP_NAMES = ['DigitalCharsheets-qwen'];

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
