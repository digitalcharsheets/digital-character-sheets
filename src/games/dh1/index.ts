import type { ExportTranslate, GameExportConfig, GameModule } from '../types';
import { createDh1Defaults } from './defaults';
import { createDh1Demo } from './demo';
import { deriveDh1 } from './derive';
import { buildDh1ExcelSections } from './excel';
import { buildDh1PortableJson } from './export';
import { dh1History } from './history';
import dh1En from './i18n/en.json';
import dh1Ru from './i18n/ru.json';
import { validateDh1 } from './invariants';
import { mergeDh1Data } from './merge';
import { normalizeDh1 } from './normalize';
import { dh1PartySummary } from './party-summary';
import { dh1CharacterSchema } from './schema';
import { DH1_SCHEMA_VERSION } from './schema-version';
import type { DH1Character } from './types';

/**
 * ─── LANDMARK: DH1 ENTRY POINTS ───────────────────────────────────────────
 * Именованные экспорты для манифеста `plugin.json` (`index.ts#createDemo`,
 * `index.ts#toPortableJson`, …). Реестр плагинов генерируется из
 * манифестов, поэтому точки входа — отдельные экспорты, а не только поля
 * объекта модуля; тест сверяет манифест с реальным набором экспортов.
 */
export const createDefaults = createDh1Defaults;

/**
 * Точка входа пересчёта производных (`plugin.json#derive`): мост в
 * рантайм-реестр, пока GameModule не слился с GamePlugin.
 */
export const deriveCharacter = deriveDh1;

export const createDemo = createDh1Demo;

export function toPortableJson(
  character: DH1Character,
  config: GameExportConfig,
): Record<string, unknown> {
  return buildDh1PortableJson(character, config);
}

export function buildExcelSections(
  character: DH1Character,
  config: GameExportConfig,
  translate: ExportTranslate,
) {
  return buildDh1ExcelSections(character, config, translate);
}

/**
 * ─── LANDMARK: DH1 MODULE ──────────────────────────────────────────────────
 * Модуль Dark Heresy 1-й редакции. Capability-конфиг фиксирует возможности
 * модуля: без `influence`, без колонки `+30`, усталость — `fatigue1st`.
 *
 * Лист, форма, секции и словарь — собственные файлы модуля. Общего
 * DH-кода между редакциями нет: dh1 можно менять независимо.
 */
export const dh1Module: GameModule<DH1Character> = {
  id: 'dh1',
  gameId: 'darkHeresy',
  order: 20,
  defaultStatus: 'published',
  nameKey: 'games.dh1.name',
  descriptionKey: 'games.dh1.description',
  shortCode: 'dh1e',
  schemaVersion: DH1_SCHEMA_VERSION,
  schema: dh1CharacterSchema,
  i18n: { en: dh1En, ru: dh1Ru },
  capabilities: {
    plus30: false,
    fatigueField: 'fatigue1st',
  },
  createDefaults,
  createDemo,
  partySummary: dh1PartySummary,
  validate: validateDh1,
  normalize: normalizeDh1,
  merge: mergeDh1Data,
  components: {
    loadCreateForm: () =>
      import('./create-form').then((m) => ({ default: m.Dh1CharacterForm })),
    loadSheet: () => import('./sheet').then((m) => ({ default: m.Dh1Sheet })),
  },
  export: {
    toPortableJson,
    buildExcelSections,
  },
  history: dh1History,
};
