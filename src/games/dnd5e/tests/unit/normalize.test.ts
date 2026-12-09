import { describe, expect, it } from 'vitest';

import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import { normalizeDnd5e } from '@/games/dnd5e/normalize';

/**
 * ─── LANDMARK: DND5E NORMALIZE TESTS ──────────────────────────────────────
 * Нормализация без `applyDefaults` ничего не добавляет (старт/запись), а с
 * `applyDefaults` — только заполняет отсутствующие структуры. Новые
 * производные поля (`level`, `hitDice`) не подставляются: их считает `derive`.
 */

describe('dnd5e: нормализация листа', () => {
  it('без applyDefaults возвращает лист без изменений', () => {
    const raw = {
      id: 'legacy',
      systemId: 'dnd5e',
      name: 'Старый лист',
      level: 5,
      experiencePoints: 0,
      stats: { strength: 10 },
      savingThrows: [],
      skills: [],
    };
    const result = normalizeDnd5e(raw as Record<string, unknown>);
    expect(result.character).toEqual(raw);
    expect(result.warnings).toEqual([]);
  });

  it('с applyDefaults заполняет структуры, но не производные поля', () => {
    const result = normalizeDnd5e(
      { id: 'empty', systemId: 'dnd5e', name: 'Пустой' },
      { applyDefaults: true },
    );
    const character = result.character as unknown as Record<string, unknown>;
    expect(character.stats).toEqual({
      strength: 10,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    });
    expect(character.savingThrows).toEqual([]);
    expect(character.skills).toEqual([]);
    expect(character.hitPoints).toEqual({ current: 0, max: 0 });
    expect(character.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(character.currency).toEqual({ cp: 0, sp: 0, gp: 0, pp: 0, ep: 0 });
    expect(character.equipment).toEqual([]);
    expect(character.inventory).toEqual([]);
    expect(character.spells).toEqual([]);
    expect(character.spellSlots).toEqual({});
    // Производные появляются только после derive, а не из нормализации.
    expect(character).not.toHaveProperty('level');
    expect(character).not.toHaveProperty('hitDice');
  });

  it('полный лист остаётся валидным после нормализации', () => {
    const draft = createDnd5eDefaults({ name: 'Полный' });
    const result = normalizeDnd5e(
      { ...draft, id: 'full', systemId: 'dnd5e' } as unknown as Record<
        string,
        unknown
      >,
      { applyDefaults: true },
    );
    expect(result.character).toMatchObject({
      id: 'full',
      name: 'Полный',
      level: 1,
      hitDice: '1d8',
    });
  });
});
