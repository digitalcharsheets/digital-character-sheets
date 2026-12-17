import { describe, expect, it } from 'vitest';

import { hitDiceForCharacter, hitDieForClass } from '@/games/dnd5e/classes';
import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import {
  abilityModifier,
  deriveDnd5e,
  proficiencyBonusForLevel,
  savingThrowValue,
  skillValue,
  spellAttackBonus,
  spellSaveDc,
} from '@/games/dnd5e/derive';
import { calculateLevelFromExp } from '@/games/dnd5e/experience';

/**
 * ─── LANDMARK: DND5E DERIVE TESTS ─────────────────────────────────────────
 * Формулы 5e в одном месте: модификаторы, бонус мастерства, уровень по опыту,
 * навыки с экспертизой, спасброски и СЛ/атака заклинанием. Лист спутника
 * использует те же функции, поэтому эти тесты сторожат и его значения.
 */

describe('dnd5e: формулы правил', () => {
  it('модификатор характеристики округляет вниз', () => {
    const table: [number, number][] = [
      [1, -5],
      [7, -2],
      [8, -1],
      [9, -1],
      [10, 0],
      [15, 2],
      [20, 5],
      [30, 10],
    ];
    for (const [score, modifier] of table) {
      expect(abilityModifier(score), `score ${score}`).toBe(modifier);
    }
  });

  it('бонус мастерства: +2…+6 и клампы уровня', () => {
    const table: [number, number][] = [
      [1, 2],
      [4, 2],
      [5, 3],
      [8, 3],
      [9, 4],
      [12, 4],
      [13, 5],
      [16, 5],
      [17, 6],
      [20, 6],
    ];
    for (const [level, bonus] of table) {
      expect(proficiencyBonusForLevel(level), `level ${level}`).toBe(bonus);
    }
    expect(proficiencyBonusForLevel(0)).toBe(2);
    expect(proficiencyBonusForLevel(21)).toBe(6);
  });

  it('уровень по опыту на границах PHB', () => {
    expect(calculateLevelFromExp(0)).toBe(1);
    expect(calculateLevelFromExp(299)).toBe(1);
    expect(calculateLevelFromExp(300)).toBe(2);
    expect(calculateLevelFromExp(6500)).toBe(5);
    expect(calculateLevelFromExp(354999)).toBe(19);
    expect(calculateLevelFromExp(355000)).toBe(20);
    expect(calculateLevelFromExp(1_000_000)).toBe(20);
  });

  it('навык: экспертиза даёт ровно 2× мастерства, поправка входит', () => {
    const stats = { dexterity: 13 };
    const base = {
      name: 'stealth',
      proficient: true,
      expertise: false,
    };
    // 1 (мод) + 3 (мастерство) = 4.
    expect(skillValue(base, stats, 3)).toBe(4);
    // 1 + 3 + 3 = 7 (2× мастерства), а не 10 (3×) как было в листе спутника.
    expect(skillValue({ ...base, expertise: true }, stats, 3)).toBe(7);
    expect(skillValue({ ...base, manualModifier: 2 }, stats, 3)).toBe(6);
    // Незнакомое имя навыка не считаем по характеристике.
    expect(
      skillValue(
        {
          name: 'unknown',
          proficient: true,
          expertise: true,
          manualModifier: 1,
        },
        stats,
        3,
      ),
    ).toBe(1);
  });

  it('спасбросок: мастерство и ручная поправка', () => {
    const stats = { wisdom: 12 };
    const save = {
      name: 'wisdom',
      proficient: true,
      manualModifier: 1,
    };
    // 1 (мод) + 3 (мастерство) + 1 (поправка) = 5.
    expect(savingThrowValue(save, stats, 3)).toBe(5);
    expect(savingThrowValue({ ...save, proficient: false }, stats, 3)).toBe(2);
  });

  it('СЛ спасения и бонус атаки заклинанием', () => {
    const stats = { intelligence: 18 };
    expect(spellSaveDc('intelligence', stats, 3)).toBe(15);
    expect(spellAttackBonus('intelligence', stats, 3)).toBe('+7');
    expect(spellSaveDc('none', stats, 3)).toBe(11);
    expect(spellAttackBonus('none', stats, 3)).toBe('+3');
  });

  it('кость хитов по классу, мультиклассу и derive', () => {
    expect(hitDieForClass('Wizard')).toBe(6);
    expect(hitDieForClass('Barbarian')).toBe(12);
    expect(hitDieForClass(undefined)).toBe(8);
    expect(hitDiceForCharacter({ level: 5, characterClass: 'Fighter' })).toBe(
      '5d10',
    );
    expect(
      hitDiceForCharacter({
        level: 7,
        characterClass: 'Fighter',
        isMulticlass: true,
        multiclasses: [
          { class: 'Wizard', level: 2 },
          { class: 'Rogue', level: 1, isDisabled: true },
        ],
      }),
    ).toBe('5d10+2d6');
    // Нетронутый Add (пустой класс) не даёт кости d8 и не отнимает уровень
    // у основного класса.
    expect(
      hitDiceForCharacter({
        level: 5,
        characterClass: 'Fighter',
        isMulticlass: true,
        multiclasses: [
          { class: 'Wizard', level: 1 },
          { class: '', level: 1 },
        ],
      }),
    ).toBe('4d10+1d6');
    const base = {
      ...createDnd5eDefaults({ name: 'Кость' }),
      id: 'derive-hit-dice',
    };
    expect(
      deriveDnd5e({
        ...base,
        level: 5,
        experiencePoints: 6500,
        characterClass: 'Wizard',
      }).hitDice,
    ).toBe('5d6');
    expect(
      deriveDnd5e({
        ...base,
        level: 1,
        experiencePoints: 0,
        characterClass: 'Barbarian',
      }).hitDice,
    ).toBe('1d12');
  });

  it('уровень выводится из опыта, бонус и кости — от него', () => {
    const base = {
      ...createDnd5eDefaults({ name: 'Опыт' }),
      id: 'derive-level',
      characterClass: 'Fighter',
    };
    const low = deriveDnd5e({ ...base, level: 5, experiencePoints: 0 });
    expect(low.level).toBe(1);
    expect(low.proficiencyBonus).toBe(2);
    expect(low.hitDice).toBe('1d10');
    const high = deriveDnd5e({
      ...base,
      level: 5,
      experiencePoints: 355000,
    });
    expect(high.level).toBe(20);
    expect(high.proficiencyBonus).toBe(6);
    expect(high.hitDice).toBe('20d10');
    // Идемпотентность: повторный derive не меняет результат.
    expect(deriveDnd5e(high)).toEqual(high);
  });
});
