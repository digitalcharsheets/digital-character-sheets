import type { PartySummaryCondition, PartySummaryData } from '@/games/types';

import type { SandboxCharacter } from './types';

/**
 * Витрина песочницы: сумма характеристик, вес и свободный опыт; состояния
 * берутся из структурного списка (рана/благословление/проклятие).
 */
export function sandboxPartySummary(
  character: SandboxCharacter,
): PartySummaryData {
  const conditions: PartySummaryCondition[] = character.conditions
    .map((condition) => ({
      id: condition.id,
      labelKey: 'sandbox.party.condition',
      value: condition.name,
      tone:
        condition.kind === 'injury'
          ? ('destructive' as const)
          : condition.kind === 'boon'
            ? ('success' as const)
            : ('warning' as const),
    }))
    .slice(0, 5);

  return {
    subtitleKey: 'sandbox.party.subtitle',
    subtitleValues: {
      origin: character.origin,
      role: character.role,
    },
    vitals: [
      {
        id: 'stats',
        labelKey: 'sandbox.party.stats',
        value: String(character.total),
      },
      {
        id: 'carry',
        labelKey: 'sandbox.party.carry',
        value: String(character.carryWeight),
      },
      {
        id: 'xpFree',
        labelKey: 'sandbox.party.xpFree',
        value: String(character.xpFree),
      },
    ],
    conditions,
  };
}
