import type {
  PartySummaryCondition,
  PartySummaryData,
  PartySummaryFact,
} from '@/games/types';

import { backgroundKey, roleKey } from './dh2e-labels';
import type { DH2Character } from './types';

/**
 * Витрина листа Dark Heresy 2e: бэкграунд и роль для «кто я», раны, Судьба и
 * Усталость, плюс критические раны. Обычные «Состояния» (расстройства,
 * импланты) остаются на листе: их список длинный и в визитку не помещается.
 */
export function dh2PartySummary(character: DH2Character): PartySummaryData {
  const facts: PartySummaryFact[] = [];
  if (character.background) {
    const key = backgroundKey(character.background);
    facts.push(
      key
        ? { labelKey: 'dh2.background', valueKey: key }
        : { labelKey: 'dh2.background', value: character.background },
    );
  }
  if (character.role) {
    const key = roleKey(character.role);
    facts.push(
      key
        ? { labelKey: 'dh2.role', valueKey: key }
        : { labelKey: 'dh2.role', value: character.role },
    );
  }

  const critical = character.criticalConditions ?? [];
  const conditions: PartySummaryCondition[] = critical
    .slice(0, 4)
    .map((condition, index) => ({
      id: `critical-${condition.id || index}`,
      labelKey: 'dh2.party.critical',
      value: condition.name,
      tone: 'destructive' as const,
    }));
  // Скрытые имена не исчезают молча: «Ещё +N» и полный перечень в title.
  const hidden = critical.length - Math.min(critical.length, 4);
  if (hidden > 0) {
    conditions.push({
      id: 'critical-overflow',
      labelKey: 'dh2.party.criticalMore',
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
    conditions,
  };
}
