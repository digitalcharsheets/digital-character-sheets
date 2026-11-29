import { createSandboxDefaults, type SandboxDraft } from './defaults';
import { carryWeightOf, freeExperience, totalScore } from './rules';
import type {
  SandboxCondition,
  SandboxItem,
  SandboxPurchase,
  SandboxXp,
} from './types';

/**
 * Демо-персонаж: не только имя/ранг, но и коллекция, журнал покупок и
 * состояние — так визуальные тесты и `/demo` показывают паттерны на
 * непустых данных. Спутник с виртуальным id `companion-*` проверяет
 * `findEmbedded`/`updateEmbedded` без ручного создания листа.
 *
 * Числа согласованы: `xp.spent` равен сумме покупок, иначе первый же тест на
 * симметрию журнала поймал бы расхождение в демо, а не в правиле.
 */
export function createSandboxDemo(): SandboxDraft {
  const draft = createSandboxDefaults({
    name: 'Sandbox Hero',
    rank: 'Veteran',
    origin: 'Frontier world',
    role: 'Scout',
  });
  const stats = { might: 35, wits: 30 };
  const manualTotal = 0;
  const items: SandboxItem[] = [
    {
      id: 'rope',
      name: 'Rope (10 m)',
      qty: 1,
      weight: 2,
      status: 'carried',
      notes: '',
    },
    {
      id: 'rations',
      name: 'Rations',
      qty: 3,
      weight: 0.5,
      status: 'carried',
      notes: '',
    },
    {
      id: 'lantern',
      name: 'Lantern',
      qty: 1,
      weight: 1,
      status: 'lost',
      notes: 'Left in the tunnel.',
    },
  ];
  const xp: SandboxXp = { earned: 500, spent: 125 };
  const purchases: SandboxPurchase[] = [
    {
      id: 'purchase-field-craft',
      label: 'Advance: Field craft',
      kind: 'advance',
      cost: 100,
      createdAt: '2026-01-10T12:00:00.000Z',
    },
    {
      id: 'purchase-climbing-kit',
      label: 'Gear: Climbing kit',
      kind: 'gear',
      cost: 25,
      createdAt: '2026-01-11T12:00:00.000Z',
    },
  ];
  const conditions: SandboxCondition[] = [
    {
      id: 'condition-sprained-ankle',
      kind: 'injury',
      name: 'Sprained ankle',
      severity: 'minor',
      effect: 'Slow while marching.',
      source: 'manual',
    },
  ];

  return {
    ...draft,
    stats,
    manualTotal,
    total: totalScore(stats.might, stats.wits, manualTotal),
    items,
    carryWeight: carryWeightOf(items),
    xp,
    xpFree: freeExperience(xp),
    purchases,
    conditions,
    notes: 'Demo character for the plugin contract.',
    companion: {
      id: 'servo-skull',
      name: 'Servo-skull',
      kind: 'familiar',
      notes: 'Floats, beeps, carries the lamp.',
    },
  };
}
