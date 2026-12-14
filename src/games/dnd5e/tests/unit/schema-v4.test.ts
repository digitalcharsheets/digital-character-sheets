import { describe, expect, it } from 'vitest';

import { dnd5eModule } from '@/games/dnd5e';
import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import { buildDnd5eExcelSections } from '@/games/dnd5e/excel';
import { buildDnd5ePortableJson } from '@/games/dnd5e/export';
import { dnd5eCharacterSchema } from '@/games/dnd5e/schema';
import { DND5E_SCHEMA_VERSION } from '@/games/dnd5e/schema-version';
import type { GameExportConfig } from '@/games/types';
import { normalizeCharacterRecord } from '@/lib/characters';

import rawManifest from '../../plugin.json';

/**
 * ─── LANDMARK: DND5E SCHEMA V4 ────────────────────────────────────────────
 * Baseline D&D 5e: версия формата 4, пустая цепочка миграций. Схема принимает
 * необязательные поля официального листа (инициатива, `prepared`, бонус
 * атаки и тип урона, сокровища/символ, союзники, класс заклинателя) и
 * отвергает мусор; `gameSystem` в листе нет — дискриминант `systemId`.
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
    ...createDnd5eDefaults({ name: 'Лист v4' }),
    id: 'schema-v4',
    ...overrides,
  };
}

describe('dnd5e: baseline версии схемы', () => {
  it('версия 4 согласована между модулем, манифестом и константой', () => {
    expect(DND5E_SCHEMA_VERSION).toBe(4);
    expect(dnd5eModule.schemaVersion).toBe(4);
    expect(rawManifest.schemaVersion).toBe(4);
    expect(rawManifest.migrations).toEqual([]);
  });

  it('лист v4 нормализуется идемпотентно, без gameSystem', () => {
    const raw = { ...createDnd5eDefaults({ name: 'Текущий' }), id: 'dnd-4' };
    const first = normalizeCharacterRecord(raw);
    expect(first.supported).toBe(true);
    expect(first.character.schemaVersion).toBe(DND5E_SCHEMA_VERSION);
    expect(first.character).not.toHaveProperty('gameSystem');

    const second = normalizeCharacterRecord(
      first.character as unknown as Record<string, unknown>,
    );
    expect(second.changed).toBe(false);
  });

  it('лист v3 не нормализуется и не переписывается', () => {
    const old = {
      ...createDnd5eDefaults({ name: 'Старый' }),
      id: 'dnd-3',
      schemaVersion: 3,
    };
    const result = normalizeCharacterRecord(old);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной 4');
    expect(
      (result.character as unknown as Record<string, unknown>).schemaVersion,
    ).toBe(3);
  });
});

describe('dnd5e: схема v4', () => {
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

  it('лист без новых полей остаётся валидным', () => {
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

describe('dnd5e: экспорт полей v4', () => {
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
