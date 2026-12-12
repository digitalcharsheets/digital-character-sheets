import type {
  PartySummaryCondition,
  PartySummaryData,
  PartySummaryFact,
} from '@/games/types';

import { HOME_WORLD_KEYS, RANK_KEYS } from './dark-heresy-data';
import type { DH1Character } from './types';

/**
 * Витрина листа Dark Heresy 1e: родной мир и ранг для «кто я», раны, Судьба
 * и Усталость, плюс критические раны. Обычные «Состояния» остаются на листе:
 * их список длинный и в визитку не помещается.
 */
export function dh1PartySummary(character: DH1Character): PartySummaryData {
  const facts: PartySummaryFact[] = [];
  if (character.homeWorld) {
    const key = HOME_WORLD_KEYS[character.homeWorld];
    facts.push(
      key
        ? { labelKey: 'dh1.homeWorld', valueKey: key }
        : { labelKey: 'dh1.homeWorld', value: character.homeWorld },
    );
  }
  if (character.rank) {
    const key = RANK_KEYS[character.rank];
    facts.push(
      key
        ? { labelKey: 'dh1.rank', valueKey: key }
        : { labelKey: 'dh1.rank', value: character.rank },
    );
  }

  const critical = character.criticalConditions ?? [];
  const conditions: PartySummaryCondition[] = critical
    .slice(0, 4)
    .map((condition, index) => ({
      id: `critical-${condition.id || index}`,
      labelKey: 'dh1.party.critical',
      value: condition.name,
      tone: 'destructive' as const,
    }));
  // Скрытые имена не исчезают молча: «Ещё +N» и полный перечень в title.
  const hidden = critical.length - Math.min(critical.length, 4);
  if (hidden > 0) {
    conditions.push({
      id: 'critical-overflow',
      labelKey: 'dh1.party.criticalMore',
      value: `+${hidden}`,
      tone: 'destructive',
      title: critical
        .map((condition) => condition.name)
        .filter((name) => name !== '')
        .join(', '),
    });
  }

  return {
    subtitleParts: facts,
    healthVitalId: 'wounds',
    vitals: [
      {
        id: 'wounds',
        labelKey: 'dh1.party.wounds',
        value: `${character.wounds.current}/${character.wounds.max}`,
      },
      {
        id: 'fate',
        labelKey: 'dh1.party.fate',
        value: `${character.fatePoints.current}/${character.fatePoints.max}`,
      },
      {
        id: 'fatigue',
        labelKey: 'dh1.party.fatigue',
        value: String(character.fatigue1st?.current ?? 0),
      },
    ],
    conditions,
  };
}
