import { describe, expect, it } from 'vitest';

import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import { longRestPatch } from '@/games/dnd5e/rest';

/**
 * ─── LANDMARK: DND5E REST TESTS ───────────────────────────────────────────
 * Долгий отдых по PHB: все хиты, половина потраченных костей, все ячейки,
 * истощение −1, временные хиты и спасброски от смерти обнуляются. Без 1 хита
 * отдых не даёт пользы.
 */

describe('dnd5e: долгий отдых', () => {
  function restFor(overrides: Record<string, unknown>) {
    return {
      ...createDnd5eDefaults({ name: 'Кости', characterClass: 'Fighter' }),
      id: 'rest-hit-dice',
      hitPoints: { current: 5, max: 40 },
      ...overrides,
    };
  }

  it('возвращает не больше половины потраченных костей', () => {
    // 8 уровней → можно вернуть 4 кости: сначала первый класс.
    expect(
      longRestPatch(
        restFor({ level: 8, hitDiceUsed: { Fighter: 3, Wizard: 2 } }),
      ).hitDiceUsed,
    ).toEqual({ Fighter: 0, Wizard: 1 });
    expect(
      longRestPatch(restFor({ level: 8, hitDiceUsed: { Fighter: 6 } }))
        .hitDiceUsed,
    ).toEqual({ Fighter: 2 });
    // Нечётный уровень: половина вниз (5 → 2).
    expect(
      longRestPatch(restFor({ level: 5, hitDiceUsed: { Fighter: 5 } }))
        .hitDiceUsed,
    ).toEqual({ Fighter: 3 });
    // Первый уровень: половина от 1 — ноль.
    expect(
      longRestPatch(restFor({ level: 1, hitDiceUsed: { Fighter: 1 } }))
        .hitDiceUsed,
    ).toEqual({ Fighter: 1 });
  });

  it('применяет все эффекты PHB на полном листе', () => {
    const character = {
      ...createDnd5eDefaults({
        name: 'Отдых',
        characterClass: 'Fighter',
        level: 8,
        constitution: 14,
      }),
      id: 'rest-full',
      hitPoints: { current: 5, max: 60 },
      temporaryHitPoints: 7,
      deathSaves: { successes: 2, failures: 1 },
      hitDiceUsed: { Fighter: 6 },
      exhaustion: 2,
      spellSlots: {
        '1': { max: 4, current: 1 },
        '2': { max: 2, current: 0 },
      },
    };
    const patch = longRestPatch(character);
    expect(patch.hitPoints).toEqual({ current: 60, max: 60 });
    expect(patch.temporaryHitPoints).toBe(0);
    expect(patch.deathSaves).toEqual({ successes: 0, failures: 0 });
    expect(patch.hitDiceUsed).toEqual({ Fighter: 2 });
    expect(patch.exhaustion).toBe(1);
    expect(patch.spellSlots).toEqual({
      '1': { max: 4, current: 4 },
      '2': { max: 2, current: 2 },
    });
  });

  it('без хитов отдых не даёт пользы', () => {
    const character = {
      ...createDnd5eDefaults({ name: 'Ноль', characterClass: 'Wizard' }),
      id: 'rest-zero',
      hitPoints: { current: 0, max: 6 },
      exhaustion: 3,
    };
    expect(longRestPatch(character)).toEqual({});
  });

  it('не добавляет spellSlots, если их нет в листе', () => {
    const character = {
      ...createDnd5eDefaults({ name: 'Без ячеек', characterClass: 'Rogue' }),
      id: 'rest-noslots',
      hitPoints: { current: 4, max: 8 },
    };
    const patch = longRestPatch(character);
    expect(patch).not.toHaveProperty('spellSlots');
    expect(patch.hitPoints).toEqual({ current: 8, max: 8 });
  });
});
