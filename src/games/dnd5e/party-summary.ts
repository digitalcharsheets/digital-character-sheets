import type { PartySummaryCondition, PartySummaryData } from '@/games/types';

import type { DnD5eCharacter } from './types';

/**
 * Витрина листа D&D 5e для стола: HP, AC, скорость и состояния, которые
 * видно без открытия листа. Инициативы здесь нет: порядок ходов — экран
 * стола (P4), а не карточка состава.
 *
 * Все подписи — ключи словаря плагина; значение витальности уже строка.
 */
export function dnd5ePartySummary(character: DnD5eCharacter): PartySummaryData {
  const conditions: PartySummaryCondition[] = [];
  if (character.temporaryHitPoints > 0) {
    conditions.push({
      id: 'temp-hp',
      labelKey: 'dnd.party.tempHp',
      value: String(character.temporaryHitPoints),
      tone: 'info',
    });
  }
  if ((character.exhaustion ?? 0) > 0) {
    conditions.push({
      id: 'exhaustion',
      labelKey: 'dnd.party.exhaustion',
      value: String(character.exhaustion),
      tone: 'warning',
    });
  }
  if (character.inspiration && character.inspiration !== '0') {
    conditions.push({
      id: 'inspiration',
      labelKey: 'dnd.party.inspiration',
      tone: 'success',
    });
  }
  const deathSaves = character.deathSaves;
  if (deathSaves && (deathSaves.failures > 0 || deathSaves.successes > 0)) {
    conditions.push({
      id: 'death-saves',
      labelKey: 'dnd.party.deathSaves',
      value: `${deathSaves.failures}/${deathSaves.successes}`,
      tone: deathSaves.failures > 0 ? 'destructive' : 'warning',
    });
  }

  return {
    subtitleKey: 'dnd.party.subtitle',
    subtitleValues: {
      race: character.race,
      className: character.characterClass,
      level: character.level,
    },
    healthVitalId: 'hp',
    vitals: [
      {
        id: 'hp',
        labelKey: 'dnd.party.hp',
        value: `${character.hitPoints.current}/${character.hitPoints.max}`,
      },
      {
        id: 'ac',
        labelKey: 'dnd.party.ac',
        value: String(character.armorClass),
      },
      {
        id: 'speed',
        labelKey: 'dnd.party.speed',
        value: String(character.speed),
      },
    ],
    conditions: conditions.slice(0, 5),
  };
}
