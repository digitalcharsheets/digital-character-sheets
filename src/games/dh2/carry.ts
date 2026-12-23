import { parseWeightKg } from '../shared/weight';
import { statBonus, statTotal } from './dh-stats';
import { inventoryTotals } from './inventory';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 CARRY ───────────────────────────────────────────────────
 * Грузоподъёмность 2e — таблица по сумме бонусов Силы и Выносливости.
 * Колонка «Перенос» совпадает с 1e, подъём и толкание — точное `2×`/`4×` без
 * округления вверх. Формулы нет: строки неровные (112 → 225), поэтому
 * значения зашиты целиком.
 *
 * Фактический вес — сумма инвентаря, надетой брони и экипированного оружия.
 * Вес оружия и брони хранится свободной строкой, поэтому перед сложением
 * приводится к килограммам; пустое поле считается нулём.
 *
 * Для шкалы нагрузки нужна разбивка по источникам (броня / оружие / инвентарь):
 * `carriedWeightBreakdown` отдаёт её и общий итог, а `carriedWeight` остаётся
 * его суммой для derive/Excel.
 */

interface DH2CarryLimits {
  carry: number;
  lift: number;
  push: number;
  capped: boolean;
}

const CARRY_TABLE: readonly (readonly [number, number, number])[] = [
  [0.9, 2.25, 4.5],
  [2.25, 4.5, 9],
  [4.5, 9, 18],
  [9, 18, 36],
  [18, 36, 72],
  [27, 54, 108],
  [36, 72, 144],
  [45, 90, 180],
  [56, 112, 224],
  [67, 134, 268],
  [78, 156, 312],
  [90, 180, 360],
  [112, 224, 448],
  [225, 450, 900],
  [337, 674, 1348],
  [450, 900, 1800],
  [675, 1350, 2700],
  [900, 1800, 3600],
  [1350, 2700, 5400],
  [1800, 3600, 7200],
  [2250, 4500, 9000],
];

/** Лимиты по сумме бонусов; выше 20 таблица строк не даёт — cap 20. */
export function carryLimits(sbPlusTb: number): DH2CarryLimits {
  const index = Number.isFinite(sbPlusTb) ? Math.trunc(sbPlusTb) : 0;
  const clamped = Math.min(Math.max(index, 0), CARRY_TABLE.length - 1);
  const [carry, lift, push] = CARRY_TABLE[clamped];
  return { carry, lift, push, capped: index > CARRY_TABLE.length - 1 };
}

/**
 * Разбивка фактического веса по источникам. Броня — все заполненные слоты
 * (у неё нет флага «надето»), оружие — только экипированное, инвентарь —
 * строки «в наличии» с учётом количества. `total` — тот же фактический вес, что считает внутренний `carriedWeight` (derive/Excel).
 */
export function carriedWeightBreakdown(
  character: Pick<DH2Character, 'inventory'> & {
    equipment?: DH2Character['equipment'];
  },
): { armor: number; weapons: number; inventory: number; total: number } {
  const equipment = character.equipment;
  let armor = 0;
  let weapons = 0;
  if (equipment) {
    for (const piece of Object.values(equipment.armor ?? {})) {
      if (piece) armor += parseWeightKg(piece.weight) ?? 0;
    }
    for (const weapon of [
      ...(equipment.weapons?.melee ?? []),
      ...(equipment.weapons?.ranged ?? []),
    ]) {
      if (weapon.equipped) weapons += parseWeightKg(weapon.weight) ?? 0;
    }
  }
  const inventory = inventoryTotals(character.inventory ?? []).weight;
  return { armor, weapons, inventory, total: armor + weapons + inventory };
}

/** Фактический вес: инвентарь, экипированное оружие и броня. */
function carriedWeight(
  character: Pick<DH2Character, 'inventory'> & {
    equipment?: DH2Character['equipment'];
  },
): number {
  return carriedWeightBreakdown(character).total;
}

/** Перегруз — строго больше лимита переноса. */
export function isEncumbered(total: number, carry: number): boolean {
  return total > carry;
}

/** Килограммы без лишних нулей: 0.9, 2.25, 450. */
export function formatKg(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/** Значения `carry` для документа; заметки не трогает. */
export function carryFromCharacter(
  character: Pick<DH2Character, 'stats' | 'statUpgrades' | 'inventory'> & {
    equipment?: DH2Character['equipment'];
  },
): {
  totalCarriedWeight: string;
  carry: string;
  lift: string;
  push: string;
} {
  const strength = statBonus(
    statTotal(character.stats?.strength, character.statUpgrades?.strength),
  );
  const toughness = statBonus(
    statTotal(character.stats?.toughness, character.statUpgrades?.toughness),
  );
  const limits = carryLimits(strength + toughness);
  return {
    totalCarriedWeight: formatKg(carriedWeight(character)),
    carry: formatKg(limits.carry),
    lift: formatKg(limits.lift),
    push: formatKg(limits.push),
  };
}
