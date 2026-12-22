import type { BulkEditorTab, BulkEditorTable } from '@/games/types';

import { PSY_RATING_MAX } from './psy';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 BULK EDITOR ─────────────────────────────────────────────
 * Таблицы массового редактора `/stats-editor` для 2-й редакции: девять
 * характеристик и influence, а также жизненные показатели. Это данные
 * плагина (слот `BulkEditor`): ядро рисует таблицу и не знает названий
 * характеристик.
 */

const STAT_COLUMNS = [
  { key: 'weaponSkill', labelKey: 'dh2.weaponSkill' },
  { key: 'ballisticSkill', labelKey: 'dh2.ballisticSkill' },
  { key: 'strength', labelKey: 'dh2.strength' },
  { key: 'toughness', labelKey: 'dh2.toughness' },
  { key: 'agility', labelKey: 'dh2.agility' },
  { key: 'intelligence', labelKey: 'dh2.intelligence' },
  { key: 'perception', labelKey: 'dh2.perception' },
  { key: 'willpower', labelKey: 'dh2.willpower' },
  { key: 'fellowship', labelKey: 'dh2.fellowship' },
  { key: 'influence', labelKey: 'dh2.influence' },
] as const;

const STATS_TAB: BulkEditorTab = {
  id: 'stats',
  labelKey: 'common.statsTab',
  order: 10,
  saveAllLabelKey: 'common.saveAllStats',
  saveAllDoneKey: 'common.allStatsSaved',
};

const VITALS_TAB: BulkEditorTab = {
  id: 'dh-vitals',
  labelKey: 'dh2.bulkVitals',
  order: 20,
  showCount: true,
  saveAllLabelKey: 'dh2.bulkSaveVitals',
  saveAllDoneKey: 'dh2.bulkVitalsSaved',
  emptyKey: 'dh2.bulkNoCharacters',
};

export const dh2BulkEditor: readonly BulkEditorTable<DH2Character>[] = [
  {
    id: 'dh2-stats',
    order: 10,
    tab: STATS_TAB,
    titleKey: 'dh2.bulkStats',
    descriptionKey: 'dh2.bulkStatsDesc',
    editionNameKey: 'games.dh2.name',
    minWidth: 900,
    gap: 1,
    saveOneKey: 'common.savedStatsFor',
    columns: STAT_COLUMNS.map((stat) => ({
      key: stat.key,
      labelKey: stat.labelKey,
      type: 'number' as const,
      min: 0,
      max: 100,
      value: (character) =>
        Number(
          (character.stats as Record<string, number> | undefined)?.[stat.key] ??
            0,
        ) || 30,
    })),
    apply: (_character, values) => ({
      stats: values as DH2Character['stats'],
    }),
  },
  {
    id: 'dh2-vitals',
    order: 10,
    tab: VITALS_TAB,
    titleKey: 'dh2.bulkVitals',
    descriptionKey: 'dh2.bulkVitalsDesc',
    // Редакции делят вкладку `dh-vitals`: без названия редакции две карточки
    // назывались бы одинаково и игрок не понял бы, какую правит.
    editionNameKey: 'games.dh2.name',
    minWidth: 900,
    gap: 2,
    saveOneKey: 'common.savedVitalsFor',
    columns: [
      {
        key: 'woundsMax',
        labelKey: 'common.woundsMax',
        min: 0,
        value: (character) => character.wounds?.max ?? 0,
      },
      {
        key: 'fateMax',
        labelKey: 'common.fateMax',
        min: 0,
        value: (character) => character.fatePoints?.max ?? 0,
      },
      {
        key: 'insanity',
        labelKey: 'dh2.insanity',
        min: 0,
        value: (character) => character.insanityPoints?.total ?? 0,
      },
      {
        key: 'corruption',
        labelKey: 'dh2.corruption',
        min: 0,
        value: (character) => character.corruptionPoints?.total ?? 0,
      },
      {
        key: 'psyRating',
        labelKey: 'dh2.psyRating',
        min: 0,
        max: PSY_RATING_MAX,
        value: (character) => character.psy?.rating ?? 0,
      },
      {
        key: 'experience',
        labelKey: 'dh2.experience',
        min: 0,
        value: (character) => character.experience ?? 0,
      },
    ],
    // Аптитюды и элитные — не скалярные значения: выбор аптитюды зависит от
    // мира/бэкграунда/роли, а элитное меняет журнал опыта. Правим их на листе,
    // чтобы таблица не притворялась, что умеет проверять пререквизиты.
    apply: (character, values) => ({
      wounds: { ...character.wounds, max: Number(values.woundsMax) || 0 },
      fatePoints: { ...character.fatePoints, max: Number(values.fateMax) || 0 },
      insanityPoints: {
        ...character.insanityPoints,
        total: Number(values.insanity) || 0,
      },
      corruptionPoints: {
        ...character.corruptionPoints,
        total: Number(values.corruption) || 0,
      },
      psy: {
        ...character.psy,
        rating: Math.min(
          PSY_RATING_MAX,
          Math.max(0, Number(values.psyRating) || 0),
        ),
      },
      experience: Number(values.experience) || 0,
    }),
  },
];
