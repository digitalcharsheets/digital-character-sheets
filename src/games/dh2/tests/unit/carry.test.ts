import { describe, expect, it } from 'vitest';

import {
  carriedWeightBreakdown,
  carryFromCharacter,
  carryLimits,
  formatKg,
  isEncumbered,
} from '@/games/dh2/carry';
import { createDh2Defaults } from '@/games/dh2/defaults';
import { deriveDh2 } from '@/games/dh2/derive';
import type { DH2Character } from '@/games/dh2/types';

/**
 * ─── LANDMARK: DH2 CARRY TESTS ────────────────────────────────────────────
 * Грузоподъёмность: колонка «Перенос» совпадает с 1e, подъём и толкание —
 * точное `2×`/`4×`. Проверяем через публичный `carryFromCharacter`: сумма
 * бонусов задаётся характеристиками, а не внутренней таблицей.
 */

const DH2_TABLE: readonly (readonly [number, number, number])[] = [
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

function format(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function sheet(overrides: Record<string, unknown> = {}): DH2Character {
  return {
    ...createDh2Defaults(overrides),
    id: 'dh2-carry-fixture',
    userId: 'user-test',
    ...overrides,
  } as unknown as DH2Character;
}

/** Сумма бонусов 0–20: первая десятка — Сила, вторая — Выносливость. */
function sheetWithSum(index: number): DH2Character {
  return sheet({
    strength: Math.min(index, 10) * 10,
    toughness: Math.max(0, index - 10) * 10,
  });
}

describe('DH2: грузоподъёмность по таблице SB+TB', () => {
  it('все 21 строка совпадают с книгой', () => {
    DH2_TABLE.forEach(([carry, lift, push], index) => {
      expect(carryFromCharacter(sheetWithSum(index))).toMatchObject({
        carry: format(carry),
        lift: format(lift),
        push: format(push),
      });
    });
  });

  it('подъём и толкание — точное 2×/4×, без округления 1e', () => {
    expect(carryFromCharacter(sheetWithSum(8))).toMatchObject({
      carry: '56',
      lift: '112',
      push: '224',
    });
    expect(carryFromCharacter(sheetWithSum(14))).toMatchObject({
      carry: '337',
      lift: '674',
      push: '1348',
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

  it('разбивка веса: броня, экипированное оружие и инвентарь отдельно', () => {
    const character = sheetWithSum(7);
    character.equipment.armor.Head = {
      ap: 4,
      type: 'Flak',
      mods: '',
      quality: 'Common',
      weight: '2 кг',
    };
    character.equipment.armor.Body = {
      ap: 5,
      type: 'Flak',
      mods: '',
      quality: 'Common',
      weight: '5,5',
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
        weight: '3',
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
        weight: '2',
        equipped: true,
      },
      {
        id: 'r2',
        name: 'Hunting rifle',
        type: 'Solid projectile',
        range: '150 m',
        rof: 'S/—/—',
        damage: '1d10+3',
        clip: 4,
        clipSize: 5,
        reload: '2 Full',
        traits: '',
        weight: '9',
        equipped: false,
      },
    ];
    character.inventory = [
      {
        id: 'a',
        name: 'Rations',
        status: 'default',
        quantity: 2,
        weight: 10.5,
      },
      { id: 'b', name: 'Lost key', status: 'lost', quantity: 1, weight: 10 },
    ];
    // Броня — все заполненные слоты; оружие — только экипированное; инвентарь
    // — с количеством и без «потеряно». Неэкипированная винтовка (9 кг) и
    // потерянный ключ (10 кг) в разбивку не входят.
    expect(carriedWeightBreakdown(character)).toEqual({
      armor: 7.5,
      weapons: 5,
      inventory: 21,
      total: 33.5,
    });
    expect(carryFromCharacter(character).totalCarriedWeight).toBe('33.5');
  });

  it('derive пишет carry и сохраняет заметку', () => {
    const character = sheetWithSum(6);
    character.carry = { notes: 'Unnatural Toughness' };
    const derived = deriveDh2(character);
    expect(derived.carry).toEqual({
      notes: 'Unnatural Toughness',
      totalCarriedWeight: '0',
      carry: '36',
      lift: '72',
      push: '144',
    });
  });

  describe('DH2: крайние случаи груза', () => {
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
