import { describe, expect, it } from 'vitest';

import { createDh1Defaults } from '@/games/dh1/defaults';
import { buildDh1ExcelSections } from '@/games/dh1/excel';
import { buildDh1PortableJson } from '@/games/dh1/export';
import dh1En from '@/games/dh1/i18n/en.json';
import dh1Ru from '@/games/dh1/i18n/ru.json';
import { normalizeDh1 } from '@/games/dh1/normalize';
import { dh1CharacterSchema } from '@/games/dh1/schema';
import type { GameExportConfig } from '@/games/types';

/**
 * ─── LANDMARK: DH1 CONDITIONS TESTS ──────────────────────────────────────
 * Состояния Безумия/Порчи 1e хранятся структурными записями `conditions`.
 * Нормализация сохраняет и валидирует их форму, не дублирует элементы, а
 * JSON/Excel-экспорт показывают подписи, а не коды.
 *
 * Проверки 1e живут рядом с редакцией: dh2 к этой проверке не причастен.
 */

const EXPORT_ALL: GameExportConfig = {
  includeBasicInfo: true,
  includeStats: true,
  includeCombat: true,
  includeEquipment: true,
  includeInventory: true,
  includeSpells: true,
  includeNarrative: true,
  includeProgression: true,
  includeCompanions: true,
  includeQuestLog: true,
  includeCustomHouseRules: true,
};

function baseDh1(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dh1-fixture',
    userId: 'user-test',
    ...createDh1Defaults(overrides),
    name: 'Acolyte Vex',
    characterClass: 'Adept',
    backstory: '',
    notes: '',
    questLog: [],
    worldVariant: '',
    divination: '',
    divinationEffect: '',
    quirk: '',
    height: '',
    weight: '',
    age: '',
    skinColor: '',
    hairColor: '',
    eyeColor: '',
    criticalConditions: [],
    fatigue1st: { current: 0 },
    ...overrides,
  };
}

/** Лист с готовыми структурными состояниями (как их пишет лист 1e). */
function sheetWithConditions(): Record<string, unknown> {
  return baseDh1({
    systemId: 'dh1',
    name: 'Acolyte Vex',
    conditions: [
      {
        id: 'm1',
        kind: 'mutation',
        name: 'Третья рука',
        notes: 'Скрывает',
        source: 'legacy',
      },
      { id: 'm2', kind: 'mutation', name: 'Жабры', source: 'manual' },
      {
        id: 'd1',
        kind: 'disorder',
        name: 'Фобия',
        effect: 'Фобия',
        source: 'legacy',
      },
    ],
  });
}

describe('состояния Безумия/Порчи', () => {
  it('DH1: структурные conditions сохраняются без изменений', () => {
    const { character } = normalizeDh1(sheetWithConditions(), {
      applyDefaults: true,
    });
    const conditions = character.conditions ?? [];

    expect(
      conditions.map((condition) => [condition.kind, condition.name]),
    ).toEqual([
      ['mutation', 'Третья рука'],
      ['mutation', 'Жабры'],
      ['disorder', 'Фобия'],
    ]);
    expect(conditions[0].notes).toBe('Скрывает');
    expect(conditions[0].source).toBe('legacy');
    expect(conditions[2].effect).toBe('Фобия');
  });

  it('DH1: повторная нормализация не дублирует состояния', () => {
    const first = normalizeDh1(sheetWithConditions(), { applyDefaults: true });
    const second = normalizeDh1(
      first.character as unknown as Record<string, unknown>,
      { applyDefaults: true },
    );

    expect(second.character.conditions).toEqual(first.character.conditions);
    expect(second.character.conditions).toHaveLength(3);
  });

  it('DH1: лист без conditions проходит схему и получает пустой массив', () => {
    const { character } = normalizeDh1(
      baseDh1({ systemId: 'dh1', name: 'Без состояний' }),
      { applyDefaults: true },
    );

    expect(character.conditions).toEqual([]);
    expect(dh1CharacterSchema.parse(character).conditions).toEqual([]);
  });

  it('DH1: посторонние значения в conditions отбрасываются', () => {
    const { character } = normalizeDh1(
      baseDh1({
        systemId: 'dh1',
        name: 'Мусор',
        conditions: [
          'не состояние',
          { id: 'm1', kind: 'mutation', name: 'Жабры', source: 'manual' },
        ],
      }),
      { applyDefaults: true },
    );

    expect(character.conditions).toEqual([
      { id: 'm1', kind: 'mutation', name: 'Жабры', source: 'manual' },
    ]);
    expect(() => dh1CharacterSchema.parse(character)).not.toThrow();
  });

  it('DH1: имплант и благословение проходят схему и экспорт', () => {
    const { character } = normalizeDh1(
      baseDh1({
        systemId: 'dh1',
        name: 'Положительные эффекты',
        conditions: [
          {
            id: 'c1',
            kind: 'implant',
            name: 'Кортикальный имплант',
            source: 'manual',
          },
          {
            id: 'c2',
            kind: 'blessing',
            name: 'Благословение Императора',
            source: 'manual',
          },
        ],
      }),
      { applyDefaults: true },
    );

    expect(character.conditions?.map((condition) => condition.kind)).toEqual([
      'implant',
      'blessing',
    ]);
    expect(dh1CharacterSchema.parse(character).conditions).toHaveLength(2);
  });

  it('DH1: незнакомый kind не отбрасывается ни нормализацией, ни схемой', () => {
    const { character } = normalizeDh1(
      baseDh1({
        systemId: 'dh1',
        name: 'Чужой код',
        conditions: [
          {
            id: 'x1',
            kind: 'possession',
            name: 'Одержимость',
            source: 'manual',
          },
        ],
      }),
      { applyDefaults: true },
    );

    expect(character.conditions?.[0].kind).toBe('possession');
    expect(dh1CharacterSchema.parse(character).conditions?.[0].kind).toBe(
      'possession',
    );
  });

  it('DH1: подписи implant/blessing есть в обеих локалях', () => {
    for (const dictionary of [dh1Ru, dh1En] as Record<string, string>[]) {
      expect(dictionary['dh1.conditions.kind.implant']).toBeTruthy();
      expect(dictionary['dh1.conditions.kind.blessing']).toBeTruthy();
    }
  });

  it('DH1: conditions попадают в JSON- и Excel-экспорт', () => {
    const { character } = normalizeDh1(sheetWithConditions(), {
      applyDefaults: true,
    });
    const translate = (key: string) => key;

    const portable = buildDh1PortableJson(character, EXPORT_ALL);
    expect(portable.conditions).toEqual(character.conditions);

    const excel = buildDh1ExcelSections(character, EXPORT_ALL, translate);
    const cells = excel
      .flatMap((section) => section.rows)
      .flat()
      .map((cell) => String(cell ?? '').trim());
    expect(cells).toContain('Третья рука');
    expect(cells).toContain('dh1.conditions.kind.mutation');
    expect(cells).toContain('dh1.conditions.source.legacy');
  });
});
