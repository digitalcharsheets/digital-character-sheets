import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { deriveDh2 } from '@/games/dh2/derive';
import { buildDh2ExcelSections } from '@/games/dh2/excel';
import { buildDh2PortableJson } from '@/games/dh2/export';
import {
  formatMovementValue,
  movementFromAgility,
  movementFromCharacter,
} from '@/games/dh2/movement';
import type { DH2Character } from '@/games/dh2/types';
import type { GameExportConfig } from '@/games/types';

/**
 * ─── LANDMARK: DH2 MOVEMENT TESTS ─────────────────────────────────────────
 * Таблица 7-23: AgB 2 → 2/4/6/12, AgB 0 → ½/1/2/3. Движение считается от
 * эффективной Ловкости и обязано совпадать на листе, в JSON и Excel после
 * покупки ступени, а не оставаться снимком создания.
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

function sheet(overrides: Record<string, unknown> = {}): DH2Character {
  return {
    ...createDh2Defaults(overrides),
    id: 'dh2-movement-fixture',
    userId: 'user-test',
    ...overrides,
  } as unknown as DH2Character;
}

describe('DH2: движение по бонусу Ловкости', () => {
  it('нулевая строка таблицы — половина, а не ноль', () => {
    expect(movementFromAgility(0)).toEqual({
      walkHalf: 0.5,
      walkFull: 1,
      charge: 2,
      run: 3,
    });
    expect(formatMovementValue(0.5)).toBe('½');
  });

  it('AgB 2 совпадает с таблицей 7-23', () => {
    expect(movementFromAgility(2)).toEqual({
      walkHalf: 2,
      walkFull: 4,
      charge: 6,
      run: 12,
    });
  });

  it('AgB 10 — верхняя строка книги', () => {
    expect(movementFromAgility(10)).toEqual({
      walkHalf: 10,
      walkFull: 20,
      charge: 30,
      run: 60,
    });
  });

  it('отрицательный бонус читается как ноль', () => {
    expect(movementFromAgility(-3)).toEqual(movementFromAgility(0));
  });

  it('эффективная Ловкость учитывает ступени', () => {
    const character = sheet({ agility: 35 });
    character.statUpgrades.agility = [true, false, false, false, false];
    expect(movementFromCharacter(character)).toEqual({
      walkHalf: 4,
      walkFull: 8,
      charge: 12,
      run: 24,
    });
  });

  it('derive пересчитывает движение, а не хранит снимок', () => {
    const character = sheet({ agility: 35 });
    character.statUpgrades.agility = [true, false, false, false, false];
    const derived = deriveDh2(character);
    expect(derived.movement).toEqual({
      walkHalf: 4,
      walkFull: 8,
      charge: 12,
      run: 24,
    });
  });

  it('JSON-экспорт считает движение от характеристик', () => {
    const character = sheet({ agility: 35 });
    character.statUpgrades.agility = [true, false, false, false, false];
    // Испорченный снимок не должен попасть в экспорт.
    character.movement = { walkHalf: 2, walkFull: 4, charge: 6, run: 12 };
    const exported = buildDh2PortableJson(character, EXPORT_ALL);
    expect(exported.movement).toEqual({
      walkHalf: 4,
      walkFull: 8,
      charge: 12,
      run: 24,
    });
  });

  it('Excel-экспорт считает движение от характеристик', () => {
    const character = sheet({ agility: 35 });
    character.statUpgrades.agility = [true, false, false, false, false];
    character.movement = { walkHalf: 2, walkFull: 4, charge: 6, run: 12 };
    const translate = (key: string) => key;
    const rows = buildDh2ExcelSections(
      character,
      EXPORT_ALL,
      translate,
    ).flatMap((section) => section.rows);
    const row = rows.find(
      (cells) => String(cells[0] ?? '').trim() === 'dh2.excel.movement',
    );
    expect(String(row?.[1])).toContain('dh2.excel.movementWalkHalf: 4');
    expect(String(row?.[1])).toContain('dh2.excel.movementRun: 24');
  });
});
