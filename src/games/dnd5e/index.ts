import type { ExportTranslate, GameExportConfig, GameModule } from '../types';
import { createDnd5eDefaults } from './defaults';
import { createDnd5eDemo } from './demo';
import { deriveDnd5e } from './derive';
import { dnd5eFindEmbedded, dnd5eUpdateEmbedded } from './embedded';
import { buildDnd5eExcelSections } from './excel';
import { buildDnd5ePortableJson } from './export';
import { dnd5eHistory } from './history';
import dnd5eEn from './i18n/en.json';
import dnd5eRu from './i18n/ru.json';
import { validateDnd5e } from './invariants';
import {
  dnd5eConvertLegacyImport,
  dnd5eLegacyImportName,
  dnd5eMatchesLegacyImport,
} from './legacy-import';
import { mergeDnd5eData } from './merge';
import { migrateDnd5eV1toV2, migrateDnd5eV2toV3 } from './migrations';
import { normalizeDnd5e } from './normalize';
import { dnd5ePartySummary } from './party-summary';
import { dnd5eCharacterSchema } from './schema';
import { DND5E_SCHEMA_VERSION } from './schema-version';
import type { DnD5eCharacter } from './types';

/**
 * ─── LANDMARK: DND5E ENTRY POINTS ─────────────────────────────────────────
 * Именованные экспорты, на которые ссылается манифест `plugin.json`
 * (`index.ts#createDemo`, `index.ts#toPortableJson`, …). Реестр плагинов
 * генерируется из манифестов, поэтому точка входа должна быть отдельным
 * экспортом, а не только полем объекта модуля; тест сверяет манифест с
 * реальным набором экспортов.
 */
export const createDefaults = createDnd5eDefaults;
export const createDemo = createDnd5eDemo;

/**
 * Точка входа пересчёта производных (`plugin.json#derive`). Отдельный экспорт,
 * а не поле модуля: манифест ссылается на него, и он же становится мостом в
 * рантайм-реестр.
 */
export const deriveCharacter = deriveDnd5e;

export { migrateDnd5eV1toV2, migrateDnd5eV2toV3 } from './migrations';

export function toPortableJson(
  character: DnD5eCharacter,
  config: GameExportConfig,
): Record<string, unknown> {
  return buildDnd5ePortableJson(character, config);
}

export function buildExcelSections(
  character: DnD5eCharacter,
  config: GameExportConfig,
  translate: ExportTranslate,
) {
  return buildDnd5eExcelSections(character, config, translate);
}

/**
 * ─── LANDMARK: DND5E MODULE ────────────────────────────────────────────────
 * Модуль D&D 5e: метаданные для реестра и ленивые точки входа в UI.
 * Лист, форма, секции и данные — собственные файлы модуля.
 */
export const dnd5eModule: GameModule<DnD5eCharacter> = {
  id: 'dnd5e',
  gameId: 'dnd',
  order: 10,
  defaultStatus: 'published',
  nameKey: 'games.dnd5e.name',
  descriptionKey: 'games.dnd5e.description',
  shortCode: 'dnd5e',
  schemaVersion: DND5E_SCHEMA_VERSION,
  schema: dnd5eCharacterSchema,
  i18n: { en: dnd5eEn, ru: dnd5eRu },
  capabilities: { spells: true, companions: true },
  createDefaults,
  createDemo,
  partySummary: dnd5ePartySummary,
  normalize: normalizeDnd5e,
  merge: mergeDnd5eData,
  validate: validateDnd5e,
  findEmbedded: dnd5eFindEmbedded,
  updateEmbedded: dnd5eUpdateEmbedded,
  components: {
    loadCreateForm: () =>
      import('./create-form').then((m) => ({
        default: m.DndCharacterForm,
      })),
    loadSheet: () =>
      import('./sheet').then((m) => ({
        default: m.DndSheet,
      })),
  },
  export: {
    toPortableJson,
    buildExcelSections,
  },
  migrations: [
    { from: 1, to: 2, migrate: migrateDnd5eV1toV2 },
    { from: 2, to: 3, migrate: migrateDnd5eV2toV3 },
  ],
  history: dnd5eHistory,
  matchesLegacyImport: dnd5eMatchesLegacyImport,
  legacyImportName: dnd5eLegacyImportName,
  convertLegacyImport: dnd5eConvertLegacyImport,
};
