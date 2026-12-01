import { describe, expect, it } from 'vitest';

import {
  carryFromCharacter,
  carryLimits,
  formatKg,
  isEncumbered,
} from '@/games/dh1/carry';
import { createDh1Defaults } from '@/games/dh1/defaults';
import { deriveDh1 } from '@/games/dh1/derive';
import type { DH1Character } from '@/games/dh1/types';

/**
 * ─── LANDMARK: DH1 CARRY TESTS ────────────────────────────────────────────
 * Таблица 7-31 (p. 215): колонка «Перенос» и округлённые вверх подъём и
 * толкание. Проверяем через публичный `carryFromCharacter`: сумма бонусов
 * задаётся характеристиками, поэтому тест не дублирует внутреннюю таблицу
 * как единственный источник.
 */

const DH1_TABLE: readonly (readonly [number, number, number])[] = [
  [0.9, 2.25, 4.5],
  [2.25, 4.5, 9],
  [4.5, 9, 18],
  [9, 18, 36],
  [18, 36, 72],
  [27, 54, 108],
  [36, 72, 144],
  [45, 90, 180],
  [56, 112, 225],
  [67, 135, 270],
  [78, 157, 315],
  [90, 180, 360],
  [112, 225, 450],
  [225, 450, 900],
  [337, 675, 1350],
  [450, 900, 1800],
  [675, 1350, 2700],
  [900, 1800, 3600],
  [1350, 2700, 5400],
  [1800, 3600, 7200],
  [2250, 4500, 9000],
];

function format(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function sheet(overrides: Record<string, unknown> = {}): DH1Character {
  return {
    ...createDh1Defaults(overrides),
    id: 'dh1-carry-fixture',
    userId: 'user-test',
    ...overrides,
  } as unknown as DH1Character;
}

/** Сумма бонусов 0–20: первая десятка — Сила, вторая — Выносливость. */
function sheetWithSum(index: number): DH1Character {
  return sheet({
    strength: Math.min(index, 10) * 10,
    toughness: Math.max(0, index - 10) * 10,
  });
}

describe('DH1: грузоподъёмность по таблице 7-31', () => {
  it('все 21 строка совпадают с книгой', () => {
    DH1_TABLE.forEach(([carry, lift, push], index) => {
      expect(carryFromCharacter(sheetWithSum(index))).toMatchObject({
        carry: format(carry),
        lift: format(lift),
        push: format(push),
      });
    });
  });

  it('фактический вес берётся из инвентаря с количеством', () => {
    const character = sheetWithSum(6);
    character.inventory = [
      {
        id: 'a',
        name: 'A',
        status: 'default',
        quantity: 2,
        weight: 3.5,
      },
      { id: 'b', name: 'B', status: 'lost', quantity: 1, weight: 10 },
    ];
    expect(carryFromCharacter(character).totalCarriedWeight).toBe('7');
  });

  it('вес экипированного оружия и надетой брони входит в общий вес', () => {
    const character = sheetWithSum(6);
    character.equipment.armor.Head = {
      ap: 4,
      type: 'Flak',
      mods: '',
      quality: 'Common',
      weight: '2 кг',
    };
    character.equipment.weapons.melee = [
      {
        id: 'm1',
        name: 'Sword',
        type: 'Melee',
        range: '—',
        penetration: '0',
        damage: '1d10',
        traits: '',
        weight: '1,5',
        equipped: true,
      },
    ];
    character.equipment.weapons.ranged = [
      {
        id: 'r1',
        name: 'Lasgun',
        type: 'Basic',
        range: '100 m',
        rof: 'S/3/—',
        damage: '1d10+3 E',
        clip: 60,
        clipSize: 60,
        reload: 'Full',
        traits: '',
        weight: '4',
        equipped: false,
      },
    ];
    expect(carryFromCharacter(character).totalCarriedWeight).toBe('3.5');
  });

  it('derive пишет carry и сохраняет заметку', () => {
    const character = sheetWithSum(6);
    character.carry = { notes: 'Unnatural Strength' };
    const derived = deriveDh1(character);
    expect(derived.carry).toEqual({
      notes: 'Unnatural Strength',
      totalCarriedWeight: '0',
      carry: '36',
      lift: '72',
      push: '144',
    });
  });

  describe('DH1: крайние случаи груза', () => {
    it('выше 20 — cap строки 20 с пометкой', () => {
      expect(carryLimits(21)).toEqual({
        carry: 2250,
        lift: 4500,
        push: 9000,
        capped: true,
      });
      expect(carryLimits(99).capped).toBe(true);
    });

    it('отрицательная сумма читается как ноль', () => {
      expect(carryLimits(-1)).toEqual({
        carry: 0.9,
        lift: 2.25,
        push: 4.5,
        capped: false,
      });
    });

    it('перегруз — строго больше переноса', () => {
      expect(isEncumbered(30, 27)).toBe(true);
      expect(isEncumbered(27, 27)).toBe(false);
    });

    it('formatKg не теряет 2.25 и 0.9', () => {
      expect(formatKg(2.25)).toBe('2.25');
      expect(formatKg(0.9)).toBe('0.9');
      expect(formatKg(4500)).toBe('4500');
    });
  });
});
