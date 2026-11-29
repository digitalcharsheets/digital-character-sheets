import { describe, expect, it } from 'vitest';

import { migrateDh1V9toV10 } from '@/games/dh1/migrations';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';

/**
 * ─── LANDMARK: DH1 MIGRATION V10 ──────────────────────────────────────────
 * Отдельное поле веса брони удалено: вес живёт в инвентаре, как и вес оружия.
 * Значение не переносится (свободная строка «6 кг»), поэтому шаг удаляет поле
 * и пишет предупреждение; повторный прогон ничего не делает.
 */
describe('DH1: миграция v9 → v10', () => {
  it('удаляет вес брони и предупреждает', () => {
    const warnings: string[] = [];
    const input = {
      schemaVersion: 9,
      equipment: {
        armor: {},
        weapons: { melee: [], ranged: [] },
        armorWeight: '6 кг',
      },
    };
    const output = migrateDh1V9toV10(input, warnings);
    expect(output.equipment).not.toHaveProperty('armorWeight');
    expect(output.schemaVersion).toBe(9);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('вес брони');
    // Вход не мутирован: миграция копирует вложенный equipment.
    expect((input.equipment as { armorWeight?: string }).armorWeight).toBe(
      '6 кг',
    );
  });

  it('повторный прогон ничего не меняет', () => {
    const warnings: string[] = [];
    const input = {
      schemaVersion: 10,
      equipment: { armor: {}, weapons: { melee: [], ranged: [] } },
    };
    const output = migrateDh1V9toV10(input, warnings);
    expect(output).toEqual(input);
    expect(warnings).toHaveLength(0);
  });

  it('лист без equipment не падает', () => {
    const warnings: string[] = [];
    expect(migrateDh1V9toV10({ schemaVersion: 9 }, warnings)).toEqual({
      schemaVersion: 9,
    });
    expect(warnings).toHaveLength(0);
  });

  it('модульная версия — 10', () => {
    expect(DH1_SCHEMA_VERSION).toBe(10);
  });
});
