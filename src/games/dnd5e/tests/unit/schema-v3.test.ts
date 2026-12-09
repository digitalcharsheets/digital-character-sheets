import { describe, expect, it } from 'vitest';

import { dnd5eModule } from '@/games/dnd5e';
import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import { buildDnd5eExcelSections } from '@/games/dnd5e/excel';
import { buildDnd5ePortableJson } from '@/games/dnd5e/export';
import { migrateDnd5eV2toV3 } from '@/games/dnd5e/migrations';
import { dnd5eCharacterSchema } from '@/games/dnd5e/schema';
import { DND5E_SCHEMA_VERSION } from '@/games/dnd5e/schema-version';
import type { GameExportConfig } from '@/games/types';

/**
 * ─── LANDMARK: DND5E SCHEMA V3 ────────────────────────────────────────────
 * Необязательные поля официального листа 2014: инициатива, `prepared`, бонус
 * атаки и тип урона, сокровища/символ, союзники, класс заклинателя. Схема
 * принимает их и отвергает мусор; старый v2-лист остаётся валидным.
 */

const FULL_CONFIG: GameExportConfig = {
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

function base(overrides: Record<string, unknown> = {}) {
  return {
    ...createDnd5eDefaults({ name: 'Лист v3' }),
    id: 'schema-v3',
    ...overrides,
  };
}

describe('dnd5e: схема v3', () => {
  it('версия схемы поднята до 3, манифест согласован', () => {
    expect(DND5E_SCHEMA_VERSION).toBe(3);
    expect(dnd5eModule.schemaVersion).toBe(3);
  });

  it('принимает новые необязательные поля', () => {
    const parsed = dnd5eCharacterSchema.safeParse(
      base({
        initiative: 5,
        treasure: 'Скипетр дракона',
        symbol: 'Герб дома',
        allies: [{ id: 'ally-1', name: 'Арфисты', notes: 'тайная поддержка' }],
        attacks: [
          {
            id: 'attack-1',
            name: 'Кинжал +1',
            ability: 'dexterity',
            useProficiencyBonus: true,
            damageDice: '1d4',
            damageModifier: '+3',
            attackBonus: 1,
            damageType: 'piercing',
          },
        ],
        spells: [
          { id: 'spell-1', name: 'Щит', level: 1, notes: '', prepared: true },
        ],
        spellcastingEntries: [
          {
            id: 'primary',
            class: 'Wizard',
            ability: 'intelligence',
            attackBonus: '+5',
            saveDC: 13,
          },
        ],
      }),
    );
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });

  it('старый лист без новых полей остаётся валидным', () => {
    const parsed = dnd5eCharacterSchema.safeParse(base());
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).not.toHaveProperty('allies');
  });

  it('отвергает недопустимые значения', () => {
    const bad = [
      { initiative: 101 },
      { allies: [{ id: 'a', name: 'x'.repeat(300) }] },
      { attacks: [{ id: 'a', name: 'Меч', damageType: 'sonic' }] },
      { spells: [{ id: 's', name: 'Щит', prepared: 'да' }] },
    ];
    for (const overrides of bad) {
      const parsed = dnd5eCharacterSchema.safeParse(base(overrides));
      expect(parsed.success, JSON.stringify(overrides)).toBe(false);
    }
  });
});

describe('dnd5e: миграция 2 → 3', () => {
  it('канонизирует True Neutral и идемпотентна', () => {
    const v2 = { ...base(), alignment: 'True Neutral' };
    const once = migrateDnd5eV2toV3(v2);
    expect(once.alignment).toBe('Neutral');
    expect(migrateDnd5eV2toV3(once)).toEqual(once);
  });

  it('не трогает другие значения и остальные поля', () => {
    const v2 = { ...base(), alignment: 'Lawful Good', level: 5 };
    const migrated = migrateDnd5eV2toV3(v2);
    expect(migrated.alignment).toBe('Lawful Good');
    expect(migrated.level).toBe(5);
  });
});

describe('dnd5e: экспорт полей v3', () => {
  const character = {
    ...base({
      initiative: 5,
      treasure: 'Скипетр',
      symbol: 'Герб',
      allies: [{ id: 'ally-1', name: 'Арфисты' }],
      attacks: [
        {
          id: 'attack-1',
          name: 'Кинжал',
          ability: 'dexterity',
          useProficiencyBonus: true,
          damageDice: '1d4',
          damageModifier: '+3',
          attackBonus: 1,
          damageType: 'piercing',
        },
      ],
      spells: [
        { id: 'spell-1', name: 'Щит', level: 1, notes: '', prepared: true },
      ],
      spellcastingEntries: [
        {
          id: 'primary',
          class: 'Wizard',
          ability: 'intelligence',
          attackBonus: '+5',
          saveDC: 13,
        },
      ],
    }),
  };

  it('портативный JSON содержит новые поля', () => {
    const exported = buildDnd5ePortableJson(character, FULL_CONFIG);
    expect(exported).toMatchObject({
      initiative: 5,
      treasure: 'Скипетр',
      symbol: 'Герб',
      allies: [{ id: 'ally-1', name: 'Арфисты' }],
    });
    expect((exported.attacks as any[])[0]).toMatchObject({
      attackBonus: 1,
      damageType: 'piercing',
    });
    expect((exported.spells as any[])[0].prepared).toBe(true);
    expect((exported.spellcastingEntries as any[])[0].class).toBe('Wizard');
  });

  it('Excel содержит строки и колонки новых полей', () => {
    const sections = buildDnd5eExcelSections(character, FULL_CONFIG, (key) =>
      key.startsWith('dnd.damageType') ? key : key,
    );
    const text = JSON.stringify(sections);
    expect(text).toContain('dnd.initiative');
    expect(text).toContain('dnd.damageType');
    expect(text).toContain('dnd.damageTypePiercing');
    expect(text).toContain('dnd.prepared');
    expect(text).toContain('dnd.treasure');
    expect(text).toContain('dnd.symbol');
    expect(text).toContain('dnd.allies');
    expect(text).toContain('Wizard');
  });
});
