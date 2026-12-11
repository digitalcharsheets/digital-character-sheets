import type { PartySummaryCondition, PartySummaryData } from '@/games/types';

import type { DH2Character } from './types';

/**
 * Витрина листа Dark Heresy 2e: раны, Судьба и Усталость плюс критические
 * раны/усталость. Редакция отдельная: подписи и усталость (`fatigue2nd`)
 * не переиспользуются из dh1.
 */
export function dh2PartySummary(character: DH2Character): PartySummaryData {
  const conditions: PartySummaryCondition[] = character.criticalConditions
    .map((condition, index) => ({
      id: `critical-${condition.id || index}`,
      labelKey: 'dh2.party.critical',
      value: condition.name,
      tone: 'destructive' as const,
    }))
    .slice(0, 4);
  if ((character.fatigue2nd?.current ?? 0) > 0) {
    conditions.push({
      id: 'fatigue',
      labelKey: 'dh2.party.fatigue',
      value: String(character.fatigue2nd.current),
      tone: 'warning',
    });
  }

  return {
    subtitleKey: 'dh2.party.subtitle',
    subtitleValues: { role: character.role },
    vitals: [
      {
        id: 'wounds',
        labelKey: 'dh2.party.wounds',
        value: `${character.wounds.current}/${character.wounds.max}`,
      },
      {
        id: 'fate',
        labelKey: 'dh2.party.fate',
        value: `${character.fatePoints.current}/${character.fatePoints.max}`,
      },
      {
        id: 'fatigue',
        labelKey: 'dh2.party.fatigue',
        value: String(character.fatigue2nd?.current ?? 0),
      },
    ],
    conditions: conditions.slice(0, 5),
  };
}
