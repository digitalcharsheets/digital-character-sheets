import { describe, expect, it } from 'vitest';

import { DND_CLASS_NAMES } from '@/games/dnd5e/classes';
import {
  activeMulticlassLevel,
  addMulticlassEntry,
  clampMulticlassLevel,
  describeMulticlassRequirement,
  isChosenMulticlass,
  meetsMulticlassRequirements,
  MULTICLASS_REQUIREMENTS,
  syncMulticlassDisabled,
  toggleMulticlass,
  type MulticlassRequirementLabels,
  type MulticlassStats,
  type ProgressionData,
} from '@/games/dnd5e/progression-rules';
import type { DnDAbility } from '@/games/dnd5e/types';

/**
 * Мультикласс: тумблер, требования по характеристикам и уровни веток.
 * Тумблер не блокируется уровнем или статами, класс не подставляется
 * автоматически, а серверный инвариант принимает включённый флаг без
 * выбранного класса; таблица требований — PHB.
 */

const ALL_13: MulticlassStats = {
  strength: 13,
  dexterity: 13,
  constitution: 13,
  intelligence: 13,
  wisdom: 13,
  charisma: 13,
};

const ALL_12: MulticlassStats = {
  strength: 12,
  dexterity: 12,
  constitution: 12,
  intelligence: 12,
  wisdom: 12,
  charisma: 12,
};

const RU_LABELS: MulticlassRequirementLabels = {
  abilities: {
    strength: 'Сила',
    dexterity: 'Ловкость',
    constitution: 'Телосложение',
    intelligence: 'Интеллект',
    wisdom: 'Мудрость',
    charisma: 'Харизма',
  },
  and: 'и',
  or: 'или',
};

const ABILITIES: readonly DnDAbility[] = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
];

/** Ожидаемая таблица PHB: группы «или», внутри группы — «и». */
const PREREQUISITES: Record<string, readonly (readonly DnDAbility[])[]> = {
  Artificer: [['intelligence']],
  Barbarian: [['strength']],
  Bard: [['charisma']],
  Cleric: [['wisdom']],
  Druid: [['wisdom']],
  Fighter: [['strength'], ['dexterity']],
  Monk: [['dexterity', 'wisdom']],
  Paladin: [['strength', 'charisma']],
  Ranger: [['dexterity', 'wisdom']],
  Rogue: [['dexterity']],
  Sorcerer: [['charisma']],
  Warlock: [['charisma']],
  Wizard: [['intelligence']],
};

const RU_TEXT: Record<string, string> = {
  Artificer: 'Интеллект 13',
  Barbarian: 'Сила 13',
  Bard: 'Харизма 13',
  Cleric: 'Мудрость 13',
  Druid: 'Мудрость 13',
  Fighter: 'Сила 13 или Ловкость 13',
  Monk: 'Ловкость 13 и Мудрость 13',
  Paladin: 'Сила 13 и Харизма 13',
  Ranger: 'Ловкость 13 и Мудрость 13',
  Rogue: 'Ловкость 13',
  Sorcerer: 'Харизма 13',
  Warlock: 'Харизма 13',
  Wizard: 'Интеллект 13',
};

function base(overrides: Partial<ProgressionData> = {}): ProgressionData {
  return {
    characterClass: 'Wizard',
    level: 5,
    experiencePoints: 6500,
    isMulticlass: false,
    multiclasses: [],
    ...overrides,
  };
}

function stats(overrides: Partial<MulticlassStats>): MulticlassStats {
  return { ...ALL_12, ...overrides };
}

describe('dnd5e: требования мультикласса', () => {
  it('таблица покрывает все классы листа', () => {
    expect(Object.keys(MULTICLASS_REQUIREMENTS).sort()).toEqual(
      [...DND_CLASS_NAMES].sort(),
    );
  });

  it('порог 13: все 13 открывают все классы, все 12 — ни одного', () => {
    for (const className of DND_CLASS_NAMES) {
      expect(meetsMulticlassRequirements(className, ALL_13), className).toBe(
        true,
      );
      expect(meetsMulticlassRequirements(className, ALL_12), className).toBe(
        false,
      );
    }
  });

  it('матрица 13×6: ни одна лишняя характеристика не открывает класс', () => {
    expect(Object.keys(PREREQUISITES).sort()).toEqual(
      [...DND_CLASS_NAMES].sort(),
    );
    for (const className of DND_CLASS_NAMES) {
      const groups = PREREQUISITES[className]!;
      for (const ability of ABILITIES) {
        // Одна характеристика 13: класс открыт, только если она сама
        // составляет целую группу «или» (у Монаха/Паладина/Следопыта — нет).
        const expected = groups.some(
          (group) => group.length === 1 && group[0] === ability,
        );
        expect(
          meetsMulticlassRequirements(className, stats({ [ability]: 13 })),
          `${className}: только ${ability} 13`,
        ).toBe(expected);
      }
      for (const group of groups) {
        const filled: Partial<MulticlassStats> = {};
        for (const ability of group) filled[ability] = 13;
        expect(
          meetsMulticlassRequirements(className, stats(filled)),
          `${className}: ${group.join(' + ')} 13`,
        ).toBe(true);
      }
    }
  });

  it('Воин открывается по Силе ИЛИ Ловкости 13', () => {
    expect(
      meetsMulticlassRequirements('Fighter', stats({ strength: 13 })),
    ).toBe(true);
    expect(
      meetsMulticlassRequirements('Fighter', stats({ dexterity: 13 })),
    ).toBe(true);
    expect(
      meetsMulticlassRequirements(
        'Fighter',
        stats({ strength: 12, dexterity: 12 }),
      ),
    ).toBe(false);
  });

  it('Монах, Паладин и Следопыт требуют обе характеристики 13', () => {
    const twoStatClasses: [string, DnDAbility, DnDAbility][] = [
      ['Monk', 'dexterity', 'wisdom'],
      ['Paladin', 'strength', 'charisma'],
      ['Ranger', 'dexterity', 'wisdom'],
    ];

    for (const [className, first, second] of twoStatClasses) {
      expect(
        meetsMulticlassRequirements(className, stats({ [first]: 13 })),
        `${className}: только ${first}`,
      ).toBe(false);
      expect(
        meetsMulticlassRequirements(className, stats({ [second]: 13 })),
        `${className}: только ${second}`,
      ).toBe(false);
      expect(
        meetsMulticlassRequirements(
          className,
          stats({ [first]: 13, [second]: 13 }),
        ),
        `${className}: обе`,
      ).toBe(true);
    }
  });

  it('неизвестный класс (homebrew/NPC) не ограничивается таблицей', () => {
    expect(meetsMulticlassRequirements('NPC', ALL_12)).toBe(true);
    expect(describeMulticlassRequirement('NPC', RU_LABELS)).toBe('');
  });

  it('текст требований перечисляет все нужные характеристики', () => {
    for (const className of DND_CLASS_NAMES) {
      expect(
        describeMulticlassRequirement(className, RU_LABELS),
        className,
      ).toBe(RU_TEXT[className]);
    }
    expect(
      describeMulticlassRequirement('Paladin', {
        ...RU_LABELS,
        abilities: {
          strength: 'Strength',
          dexterity: 'Dexterity',
          constitution: 'Constitution',
          intelligence: 'Intelligence',
          wisdom: 'Wisdom',
          charisma: 'Charisma',
        },
        and: 'and',
        or: 'or',
      }),
    ).toBe('Strength 13 and Charisma 13');
  });
});

describe('dnd5e: мультикласс', () => {
  it('выключение очищает список классов, чтобы лист проходил инвариант', () => {
    const withClasses = base({
      isMulticlass: true,
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    const next = toggleMulticlass(withClasses, false);

    expect(next.isMulticlass).toBe(false);
    expect(next.multiclasses).toEqual([]);
  });

  it('включение не выбирает класс автоматически: список остаётся пустым', () => {
    const data = base();
    const next = toggleMulticlass(data, true);

    expect(next.isMulticlass).toBe(true);
    expect(next.multiclasses).toEqual([]);
  });

  it('включение с активными классами оставляет список как есть', () => {
    const withClasses = base({
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    const next = toggleMulticlass(withClasses, true);

    expect(next.multiclasses).toEqual([{ class: 'Rogue', level: 2 }]);
  });

  it('новая ветка добавляется без класса и с первым уровнем', () => {
    const data = base({ isMulticlass: true });
    const next = addMulticlassEntry(data);

    expect(next.multiclasses).toEqual([
      { class: '', level: 1, isDisabled: false },
    ]);
    // Исходный черновик не мутируется: секция живёт на неизменяемых данных.
    expect(data.multiclasses).toEqual([]);
  });

  it('новая ветка дописывается к уже выбранным классам', () => {
    const data = base({
      isMulticlass: true,
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    const next = addMulticlassEntry(data);

    expect(next.multiclasses).toEqual([
      { class: 'Rogue', level: 2 },
      { class: '', level: 1, isDisabled: false },
    ]);
  });

  it('помечает лишние ветки отключёнными по суммарному уровню', () => {
    const next = syncMulticlassDisabled(
      base({
        level: 5,
        isMulticlass: true,
        multiclasses: [
          { class: 'Rogue', level: 2 },
          { class: 'Fighter', level: 3 },
        ],
      }),
    );

    expect(next.multiclasses[0].isDisabled).toBeFalsy();
    expect(next.multiclasses[1].isDisabled).toBe(true);
    expect(activeMulticlassLevel(next)).toBe(2);
  });

  it('приостанавливает все ветки, если опыт опустил уровень', () => {
    const data = base({
      level: 1,
      isMulticlass: true,
      multiclasses: [
        { class: 'Rogue', level: 2 },
        { class: 'Fighter', level: 1 },
      ],
    });

    const next = syncMulticlassDisabled(data);

    expect(next.multiclasses.every((entry) => entry.isDisabled)).toBe(true);
    expect(activeMulticlassLevel(next)).toBe(0);
    // Возврат уровня включает ветки обратно.
    expect(
      syncMulticlassDisabled({ ...next, level: 6 }).multiclasses.map(
        (entry) => entry.isDisabled ?? false,
      ),
    ).toEqual([false, false]);
  });

  it('пустая ветка не занимает уровни и не становится отключённой', () => {
    expect(isChosenMulticlass({ class: '' })).toBe(false);
    expect(isChosenMulticlass({ class: '   ' })).toBe(false);
    expect(isChosenMulticlass({ class: 'Rogue' })).toBe(true);

    const level1 = base({
      level: 1,
      isMulticlass: true,
      multiclasses: [{ class: '', level: 1, isDisabled: false }],
    });
    expect(syncMulticlassDisabled(level1)).toBe(level1);
    expect(activeMulticlassLevel(level1)).toBe(0);

    const mixed = base({
      level: 2,
      isMulticlass: true,
      multiclasses: [
        { class: 'Rogue', level: 1 },
        { class: '', level: 1, isDisabled: false },
      ],
    });
    const synced = syncMulticlassDisabled(mixed);
    expect(synced.multiclasses[0].isDisabled).toBeFalsy();
    expect(synced.multiclasses[1].isDisabled).toBeFalsy();
    expect(activeMulticlassLevel(synced)).toBe(1);
  });

  it('выбранный класс на 1-м уровне становится приостановленным', () => {
    const next = syncMulticlassDisabled(
      base({
        level: 1,
        isMulticlass: true,
        multiclasses: [{ class: 'Rogue', level: 1, isDisabled: false }],
      }),
    );

    expect(next.multiclasses[0].isDisabled).toBe(true);
    expect(activeMulticlassLevel(next)).toBe(0);
  });

  it('не меняет объект, если флаги уже верные', () => {
    const data = base({
      level: 5,
      multiclasses: [{ class: 'Rogue', level: 2, isDisabled: false }],
    });

    expect(syncMulticlassDisabled(data)).toBe(data);
  });

  it('отключённые ветки не занимают бюджет при ограничении уровня', () => {
    const data = base({
      level: 5,
      multiclasses: [
        { class: 'Rogue', level: 2 },
        { class: 'Fighter', level: 3, isDisabled: true },
      ],
    });

    const raised = clampMulticlassLevel(data, 0, 9);
    expect(raised.multiclasses[0].level).toBe(4);

    const kept = clampMulticlassLevel(data, 0, 3);
    expect(kept.multiclasses[0].level).toBe(3);
    expect(kept.multiclasses[1]).toEqual(data.multiclasses[1]);
  });

  it('не опускает уровень ниже первого', () => {
    const data = base({
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    expect(clampMulticlassLevel(data, 0, 0).multiclasses[0].level).toBe(1);
    expect(clampMulticlassLevel(data, 0, -3).multiclasses[0].level).toBe(1);
  });
});
