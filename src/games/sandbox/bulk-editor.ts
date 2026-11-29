import type { BulkEditorTable } from '@/games/types';

import { FIELD_LIMITS } from '../shared/limits';
import { freeExperience, totalScore } from './rules';
import { SANDBOX_STATS, type SandboxCharacter } from './types';

/**
 * ─── LANDMARK: EXAMPLE BULK EDITOR ─────────────────────────────────────────
 * Таблицы массового редактора `/stats-editor`: общая вкладка характеристик
 * и вкладка «Показатели». Обязательный слот `BulkEditor` (SDK v1): без него
 * вкладка характеристик осталась бы пустой, а ядро снова начало бы знать
 * игры по именам.
 *
 * Вкладка `stats` общая для всех плагинов, вкладка `vitals` — своя. `apply`
 * возвращает патч и пересчитывает производные теми же формулами: массовая
 * правка не должна оставлять лист с устаревшим итогом до ответа сервера.
 */

const STATS_TAB = {
  id: 'stats',
  labelKey: 'common.statsTab',
  order: 10,
  saveAllLabelKey: 'common.saveAllStats',
  saveAllDoneKey: 'common.allStatsSaved',
} as const;

const VITALS_TAB = {
  id: 'vitals',
  labelKey: 'sandbox.vitalsTab',
  order: 30,
  showCount: true,
  saveAllLabelKey: 'common.saveAllStats',
  saveAllDoneKey: 'common.allStatsSaved',
} as const;

function numberOr(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

export const sandboxBulkEditor: readonly BulkEditorTable<SandboxCharacter>[] = [
  {
    id: 'sandbox-stats',
    order: 900,
    tab: STATS_TAB,
    titleKey: 'sandbox.bulkStats',
    descriptionKey: 'sandbox.bulkStatsDesc',
    minWidth: 320,
    gap: 1,
    saveOneKey: 'common.savedStatsFor',
    columns: SANDBOX_STATS.map((stat) => ({
      key: stat,
      labelKey: `sandbox.stat.${stat}`,
      type: 'number' as const,
      min: 1,
      max: 99,
      value: (character) => Number(character.stats?.[stat] ?? 0) || 10,
    })),
    apply: (character, values) => {
      const stats = {
        ...character.stats,
        ...(values as Record<string, number>),
      };
      return {
        stats,
        // `total` — производное поле: в патче его пересчитываем, чтобы
        // локальный лист не показывал старую сумму до ответа сервера.
        // Ручная поправка входит в формулу, иначе массовая правка её теряла.
        total: totalScore(stats.might, stats.wits, character.manualTotal),
      };
    },
  },
  {
    id: 'sandbox-vitals',
    order: 20,
    tab: VITALS_TAB,
    titleKey: 'sandbox.bulkVitals',
    descriptionKey: 'sandbox.bulkVitalsDesc',
    minWidth: 560,
    gridTemplate: 'minmax(0, 1fr) repeat(2, minmax(0, 1fr))',
    saveOneKey: 'common.savedStatsFor',
    columns: [
      {
        key: 'manualTotal',
        labelKey: 'sandbox.manualTotal',
        type: 'number',
        min: -999,
        max: 999,
        value: (character) => character.manualTotal,
      },
      {
        key: 'xpEarned',
        labelKey: 'sandbox.xpEarned',
        type: 'number',
        min: 0,
        max: FIELD_LIMITS.experience,
        value: (character) => character.xp.earned,
      },
      {
        key: 'xpSpent',
        labelKey: 'sandbox.xpSpent',
        type: 'number',
        min: 0,
        max: FIELD_LIMITS.experience,
        value: (character) => character.xp.spent,
      },
    ],
    apply: (character, values) => {
      const manualTotal = numberOr(
        values.manualTotal,
        character.manualTotal,
        -999,
        999,
      );
      const xp = {
        earned: numberOr(
          values.xpEarned,
          character.xp.earned,
          0,
          FIELD_LIMITS.experience,
        ),
        spent: numberOr(
          values.xpSpent,
          character.xp.spent,
          0,
          FIELD_LIMITS.experience,
        ),
      };
      return {
        manualTotal,
        xp,
        total: totalScore(
          character.stats.might,
          character.stats.wits,
          manualTotal,
        ),
        xpFree: freeExperience(xp),
      };
    },
  },
];
