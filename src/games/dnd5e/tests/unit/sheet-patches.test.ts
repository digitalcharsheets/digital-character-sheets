/**
 * Минимальные патчи листа D&D: правка одной группы полей не тащит устаревшие
 * соседние поля (уровни ячеек, мультиклассы, боевые параметры), иначе чужие
 * сохранения затирались бы при 409-повторе или «Применить» старых правок.
 */
import { describe, expect, it } from 'vitest';

import {
  combatPatch,
  isUntouchedEntry,
  normalizeAttacks,
  progressionPatch,
  spellsPatch,
  type CombatDraft,
} from '../../sheet-patches';

const SPELLS = {
  spells: [
    { id: 'sp-1', name: 'Shield', level: 1, notes: '', prepared: true },
    { id: 'sp-2', name: 'Fireball', level: 3, notes: '', prepared: false },
  ],
  spellSlots: {
    1: { max: 4, current: 3 },
    2: { max: 3, current: 2 },
    3: { max: 2, current: 2 },
  },
};

const ATTACK = {
  id: 'atk-1',
  name: 'Longsword',
  ability: 'strength' as const,
  useProficiencyBonus: true,
  damageDice: '1d8',
  damageModifier: '+3',
  attackBonus: 0,
  notes: '',
};

const RESOURCE = {
  id: 'res-1',
  description: 'Second Wind',
  current: 1,
  max: 1,
  notes: '',
};

const ENTRY = {
  id: 'cast-1',
  ability: 'intelligence' as const,
  attackBonus: '+7',
  saveDC: 15,
  class: 'Wizard',
  notes: '',
};

function combat(overrides: Partial<CombatDraft> = {}): CombatDraft {
  return {
    combatStats: {
      armorClass: 15,
      speed: 30,
      initiative: 2,
      hitPoints: { current: 38, max: 45 },
      hitPointsNotes: '',
      hpTracking: '',
      temporaryHitPoints: 5,
      deathSaves: { successes: 0, failures: 0 },
    },
    exhaustion: 0,
    hitDiceUsed: { d8: 2 },
    attacks: [ATTACK],
    combatResources: [RESOURCE],
    spellcastingEntries: [ENTRY],
    ...overrides,
  };
}

describe('progressionPatch', () => {
  const source = {
    characterClass: 'Wizard',
    level: 7,
    experiencePoints: 23000,
    isMulticlass: true,
    multiclasses: [
      { class: 'Fighter', level: 2 },
      { class: 'Rogue', level: 1, isDisabled: true },
    ],
  };

  it('правка опыта отправляет только опыт и новый уровень, без мультиклассов', () => {
    expect(
      progressionPatch(source, {
        ...source,
        experiencePoints: 34000,
        level: 8,
      }),
    ).toEqual({ experiencePoints: 34000, level: 8 });
  });

  it('правка мультикласса не тащит неизменённый уровень и опыт', () => {
    const base = {
      ...source,
      multiclasses: [
        { class: 'Fighter', level: 2, isDisabled: false },
        { class: 'Rogue', level: 1, isDisabled: false },
      ],
    };
    const next = {
      ...base,
      multiclasses: [
        { class: 'Fighter', level: 2, isDisabled: false },
        { class: 'Rogue', level: 2, isDisabled: false },
      ],
    };
    expect(progressionPatch(base, next)).toEqual({
      multiclasses: next.multiclasses,
    });
  });

  it('без изменений патч пустой', () => {
    expect(progressionPatch(source, { ...source })).toEqual({});
  });

  it('рост уровня включает ранее отключённые ветки мультикласса в патч', () => {
    // На 2-м уровне бюджет веток — 1 уровень, обе ветки не помещаются и
    // отключены; на 4-м (бюджет 3) Fighter 2 и Rogue 1 снова активны.
    const low = {
      characterClass: 'Wizard',
      level: 2,
      experiencePoints: 900,
      isMulticlass: true,
      multiclasses: [
        { class: 'Fighter', level: 2, isDisabled: true },
        { class: 'Rogue', level: 1, isDisabled: true },
      ],
    };
    const next = { ...low, level: 4, experiencePoints: 6500 };
    const patch = progressionPatch(low, next);
    expect(patch.level).toBe(4);
    expect(patch.experiencePoints).toBe(6500);
    expect(patch.multiclasses).toEqual([
      { class: 'Fighter', level: 2, isDisabled: false },
      { class: 'Rogue', level: 1, isDisabled: false },
    ]);
    expect(patch).not.toHaveProperty('characterClass');
    expect(patch).not.toHaveProperty('isMulticlass');
  });
});

describe('spellsPatch', () => {
  it('правка списка заклинаний не отправляет старые уровни ячеек', () => {
    const next = {
      spells: [
        ...SPELLS.spells,
        { id: 'sp-3', name: 'Mage Armor', level: 1, notes: '' },
      ],
      spellSlots: SPELLS.spellSlots,
    };
    const patch = spellsPatch(SPELLS, next);
    expect(Object.keys(patch)).toEqual(['spells']);
    expect(patch.spells).toHaveLength(3);
  });

  it('правка ячеек не отправляет старый список заклинаний', () => {
    const next = {
      spells: SPELLS.spells,
      spellSlots: {
        ...SPELLS.spellSlots,
        2: { max: 3, current: 3 },
      },
    };
    const patch = spellsPatch(SPELLS, next);
    expect(Object.keys(patch)).toEqual(['spellSlots']);
    expect(patch.spellSlots?.[2]).toEqual({ max: 3, current: 3 });
  });

  it('правка и заклинаний, и ячеек отправляет оба поля', () => {
    const next = {
      spells: SPELLS.spells.map((spell) =>
        spell.id === 'sp-1' ? { ...spell, name: 'Shield of Faith' } : spell,
      ),
      spellSlots: {
        ...SPELLS.spellSlots,
        1: { max: 4, current: 4 },
      },
    };
    expect(Object.keys(spellsPatch(SPELLS, next)).sort()).toEqual([
      'spellSlots',
      'spells',
    ]);
  });

  it('пустые имена не сохраняются; одни пустые строки не дают патча', () => {
    const next = {
      spells: [
        ...SPELLS.spells,
        { id: 'sp-empty', name: '   ', level: 1, notes: '' },
      ],
      spellSlots: SPELLS.spellSlots,
    };
    expect(spellsPatch(SPELLS, next)).toEqual({});
  });

  it('без изменений патч пустой', () => {
    expect(
      spellsPatch(SPELLS, {
        spells: SPELLS.spells.map((spell) => ({ ...spell })),
        spellSlots: { ...SPELLS.spellSlots },
      }),
    ).toEqual({});
  });
});

describe('combatPatch', () => {
  it('правка текущих HP отправляет только hitPoints, без AC/атак/ресурсов', () => {
    const source = combat();
    const next = combat({
      combatStats: {
        ...source.combatStats,
        hitPoints: { current: 20, max: 45 },
      },
    });
    expect(combatPatch(source, next)).toEqual({
      hitPoints: { current: 20, max: 45 },
    });
  });

  it('правка AC и скорости отправляет только их', () => {
    const source = combat();
    const next = combat({
      combatStats: {
        ...source.combatStats,
        armorClass: 17,
        speed: 35,
      },
    });
    expect(combatPatch(source, next)).toEqual({ armorClass: 17, speed: 35 });
  });

  it('новая атака отправляет только attacks, не трогая HP и ресурсы', () => {
    const source = combat();
    const next = combat({
      attacks: [
        ...source.attacks,
        { ...ATTACK, id: 'atk-2', name: 'Dagger', damageDice: '1d4' },
      ],
    });
    const patch = combatPatch(source, next);
    expect(Object.keys(patch)).toEqual(['attacks']);
    expect(patch.attacks).toHaveLength(2);
  });

  it('ресурсы, кости хитов и записи заклинателя сравниваются отдельно', () => {
    const source = combat();
    expect(combatPatch(source, combat({ exhaustion: 2 })).exhaustion).toBe(2);
    expect(
      Object.keys(combatPatch(source, combat({ hitDiceUsed: { d8: 4 } }))),
    ).toEqual(['hitDiceUsed']);
    expect(
      Object.keys(
        combatPatch(
          source,
          combat({
            spellcastingEntries: [
              { ...ENTRY, id: 'cast-2', ability: 'wisdom', saveDC: 13 },
            ],
          }),
        ),
      ),
    ).toEqual(['spellcastingEntries']);
  });

  it('без изменений патч пустой', () => {
    expect(
      combatPatch(combat(), {
        ...combat(),
        combatStats: { ...combat().combatStats },
        attacks: [ATTACK],
        combatResources: [RESOURCE],
        spellcastingEntries: [ENTRY],
      }),
    ).toEqual({});
  });

  it('normalizeAttacks заполняет дефолты, чтобы сравнение было стабильным', () => {
    const [normalized] = normalizeAttacks([
      { ...ATTACK, damageDice: '', damageModifier: '' },
    ]);
    expect(normalized?.damageDice).toBe('1d6');
    expect(normalized?.damageModifier).toBe('+0');
  });

  it('нетронутая новая запись заклинателя не считается изменением', () => {
    expect(
      isUntouchedEntry(
        {
          id: 'cast-new',
          ability: 'none',
          attackBonus: '+0',
          saveDC: 10,
        },
        [ENTRY],
      ),
    ).toBe(true);
    expect(
      isUntouchedEntry(
        {
          id: 'cast-new',
          ability: 'intelligence',
          attackBonus: '+0',
          saveDC: 10,
        },
        [ENTRY],
      ),
    ).toBe(false);
  });
});
