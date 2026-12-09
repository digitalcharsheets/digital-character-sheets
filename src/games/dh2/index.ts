import type {
  CharacterInvariantIssue,
  ExportTranslate,
  GameExportConfig,
  GameModule,
} from '../types';
import { createDh2Defaults } from './defaults';
import { createDh2Demo } from './demo';
import { deriveDh2 } from './derive';
import { buildDh2ExcelSections } from './excel';
import { buildDh2PortableJson } from './export';
import { dh2History } from './history';
import dh2En from './i18n/en.json';
import dh2Ru from './i18n/ru.json';
import { mergeDh2Data } from './merge';
import {
  migrateDh2V1toV2,
  migrateDh2V2toV3,
  migrateDh2V3toV4,
  migrateDh2V4toV5,
  migrateDh2V5toV6,
  migrateDh2V6toV7,
  migrateDh2V7toV8,
} from './migrations';
import { normalizeDh2 } from './normalize';
import { dh2PartySummary } from './party-summary';
import { dh2CharacterSchema } from './schema';
import { DH2_SCHEMA_VERSION } from './schema-version';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 ENTRY POINTS ───────────────────────────────────────────
 * Именованные экспорты для манифеста `plugin.json` (`index.ts#createDemo`,
 * `index.ts#toPortableJson`, …). Реестр плагинов генерируется из
 * манифестов, поэтому точки входа — отдельные экспорты, а не только поля
 * объекта модуля; тест сверяет манифест с реальным набором экспортов.
 */
/** Предупреждение при старте: у legacy-листа нет замороженного текста. */
function auditCharacter(character: DH2Character): readonly string[] {
  if (!character.divination) return [];
  const frozen = character.divinationText;
  if (frozen?.en || frozen?.ru) return [];
  return [
    `пророчество ${character.divination} без замороженного текста: в листе будет образец`,
  ];
}

/**
 * Игровые инварианты 2e: один навык не может занимать две строки списка.
 * Схема проверяет типы и отдельные поля, но не перекрёстные повторы; лист с
 * двумя «Awareness» — это уже невозможные данные, а не выбор игрока.
 */
function validateCharacter(
  character: DH2Character,
): readonly CharacterInvariantIssue[] {
  const seen = new Set<string>();
  const issues: CharacterInvariantIssue[] = [];
  character.skills.forEach((skill, index) => {
    const key = skill.name.trim().toLocaleLowerCase('en');
    if (!key) return;
    if (seen.has(key)) {
      issues.push({
        path: `skills.${index}.name`,
        message: `Duplicate skill "${skill.name}"`,
      });
      return;
    }
    seen.add(key);
  });
  return issues;
}

export const createDefaults = createDh2Defaults;

/**
 * Точка входа пересчёта производных (`plugin.json#derive`): мост в
 * рантайм-реестр, пока GameModule не слился с GamePlugin.
 */
export const deriveCharacter = deriveDh2;

export {
  migrateDh2V1toV2,
  migrateDh2V2toV3,
  migrateDh2V3toV4,
  migrateDh2V4toV5,
  migrateDh2V5toV6,
  migrateDh2V6toV7,
  migrateDh2V7toV8,
} from './migrations';
export const createDemo = createDh2Demo;

export function toPortableJson(
  character: DH2Character,
  config: GameExportConfig,
): Record<string, unknown> {
  return buildDh2PortableJson(character, config);
}

export function buildExcelSections(
  character: DH2Character,
  config: GameExportConfig,
  translate: ExportTranslate,
) {
  return buildDh2ExcelSections(character, config, translate);
}

/**
 * ─── LANDMARK: DH2 MODULE ──────────────────────────────────────────────────
 * Модуль Dark Heresy 2-й редакции. Capability-конфиг фиксирует возможности
 * модуля: `influence`, колонка `+30`, усталость — `fatigue2nd`.
 *
 * Лист, форма, секции и словарь — собственные файлы модуля. Общего
 * DH-кода между редакциями нет: dh2 можно менять независимо.
 */
export const dh2Module: GameModule<DH2Character> = {
  id: 'dh2',
  gameId: 'darkHeresy',
  order: 30,
  defaultStatus: 'published',
  nameKey: 'games.dh2.name',
  descriptionKey: 'games.dh2.description',
  shortCode: 'dh2e',
  schemaVersion: DH2_SCHEMA_VERSION,
  schema: dh2CharacterSchema,
  i18n: { en: dh2En, ru: dh2Ru },
  capabilities: {
    influence: true,
    plus30: true,
    fatigueField: 'fatigue2nd',
  },
  createDefaults,
  createDemo,
  partySummary: dh2PartySummary,
  auditCharacter,
  validate: validateCharacter,
  normalize: normalizeDh2,
  merge: mergeDh2Data,
  components: {
    loadCreateForm: () =>
      import('./create-form').then((m) => ({ default: m.Dh2CharacterForm })),
    loadSheet: () => import('./sheet').then((m) => ({ default: m.Dh2Sheet })),
  },
  export: {
    toPortableJson,
    buildExcelSections,
  },
  migrations: [
    { from: 1, to: 2, migrate: migrateDh2V1toV2 },
    { from: 2, to: 3, migrate: migrateDh2V2toV3 },
    { from: 3, to: 4, migrate: migrateDh2V3toV4 },
    { from: 4, to: 5, migrate: migrateDh2V4toV5 },
    { from: 5, to: 6, migrate: migrateDh2V5toV6 },
    { from: 6, to: 7, migrate: migrateDh2V6toV7 },
    { from: 7, to: 8, migrate: migrateDh2V7toV8 },
  ],
  history: dh2History,
};
