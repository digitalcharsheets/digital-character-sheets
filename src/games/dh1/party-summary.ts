import type { PartySummaryCondition, PartySummaryData } from '@/games/types';

import type { DH1Character } from './types';

/**
 * Витрина листа Dark Heresy 1e: раны, Судьба и Усталость плюс критические
 * раны/усталость. Инициативы нет — она не часть контракта стола.
 */
export function dh1PartySummary(character: DH1Character): PartySummaryData {
  const conditions: PartySummaryCondition[] = character.criticalConditions
    .map((condition, index) => ({
      id: `critical-${condition.id || index}`,
      labelKey: 'dh1.party.critical',
      value: condition.name,
      tone: 'destructive' as const,
    }))
    .slice(0, 4);
  if ((character.fatigue1st?.current ?? 0) > 0) {
    conditions.push({
      id: 'fatigue',
      labelKey: 'dh1.party.fatigue',
      value: String(character.fatigue1st.current),
      tone: 'warning',
    });
  }

  return {
    subtitleKey: 'dh1.party.subtitle',
    subtitleValues: { rank: character.rank },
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
    conditions: conditions.slice(0, 5),
  };
}
