import { statBonus, upgradeBonus } from './dh-stats';
import type { DH2Character } from './types';

/**
 * ─── LANDMARK: DH2 MOVEMENT ────────────────────────────────────────────────
 * Четыре темпа движения 2e — производные от бонуса Ловкости: половина,
 * полное, натиск, бег. Формула жила копиями в трёх местах листа, поэтому
 * вынесена сюда: одинаковые числа обязаны попадать в лист, JSON и Excel, а
 * после покупки ступени Ловкости не расходиться.
 *
 * Таблица 7-23 (p. 245) задаёт нулевую строку отдельно: при AgB=0 половина
 * хода — полметра, а не ноль. Поэтому `walkHalf` — дробное число, остальные
 * темпы целые.
 */

interface DH2Movement {
  walkHalf: number;
  walkFull: number;
  charge: number;
  run: number;
}

/** Темпы движения по бонусу Ловкости; отрицательный бонус считается нулём. */
export function movementFromAgility(agBonus: number): DH2Movement {
  const bonus = Number.isFinite(agBonus) ? Math.max(0, Math.trunc(agBonus)) : 0;
  if (bonus === 0) {
    return { walkHalf: 0.5, walkFull: 1, charge: 2, run: 3 };
  }
  return {
    walkHalf: bonus,
    walkFull: bonus * 2,
    charge: bonus * 3,
    run: bonus * 6,
  };
}

/** Темпы движения по эффективной Ловкости: база + 5 за каждую ступень. */
export function movementFromCharacter(
  character: Pick<DH2Character, 'stats' | 'statUpgrades'>,
): DH2Movement {
  const base =
    typeof character.stats?.agility === 'number' ? character.stats.agility : 0;
  return movementFromAgility(
    statBonus(base + upgradeBonus(character.statUpgrades?.agility)),
  );
}

/** Полметра в правилах записаны дробью, а не десятичной записью. */
export function formatMovementValue(value: number): string {
  return value === 0.5 ? '½' : String(value);
}
