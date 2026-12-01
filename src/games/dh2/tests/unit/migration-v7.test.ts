import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { migrateDh2V6toV7 } from '@/games/dh2/migrations';
import { DH2_SCHEMA_VERSION } from '@/games/dh2/schema-version';
import { getGameModule } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/character-version';

/**
 * ─── LANDMARK: DH2 INFLUENCE ADVANCES REMOVED ────────────────────────────
 * Миграция v6 → v7: у Влияния в правилах 2e нет ступеней повышения. Прибавка
 * за уже отмеченные галочки переносится в базовое значение, чтобы итоговое
 * Влияние на листе не изменилось; флаги очищаются, и лист больше не
 * показывает несуществующую прокачку.
 */

type RawRecord = Record<string, unknown>;

function sheetWithInfluenceAdvances(): RawRecord {
  const base = createDh2Defaults();
  return {
    ...base,
    id: 'dh2-influence',
    userId: 'user-test',
    name: 'Acolyte Vex',
    schemaVersion: 6,
    stats: { ...base.stats, influence: 30 },
    statUpgrades: {
      ...base.statUpgrades,
      influence: [true, true, false, false, false],
    },
  } as unknown as RawRecord;
}

describe('DH2 v6 → v7: ступени Влияния', () => {
  it('переносит +5 за каждую галочку в базовое значение и очищает флаги', () => {
    const before = sheetWithInfluenceAdvances();
    const next = migrateDh2V6toV7(before, []);

    expect((next.stats as RawRecord).influence).toBe(40);
    expect((next.statUpgrades as RawRecord).influence).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    // Остальные характеристики и их ступени не трогаем.
    expect((next.stats as RawRecord).weaponSkill).toBe(30);
    expect((next.statUpgrades as RawRecord).perception).toEqual(
      (before.statUpgrades as RawRecord).perception,
    );
  });

  it('идемпотентна: на листе без ступеней ничего не меняет', () => {
    const before = sheetWithInfluenceAdvances();
    const once = migrateDh2V6toV7(before, []);
    const twice = migrateDh2V6toV7(once, []);

    expect(twice).toEqual(once);
    const clean = {
      ...before,
      statUpgrades: {
        ...(before.statUpgrades as RawRecord),
        influence: [false, false, false, false, false],
      },
    };
    expect(migrateDh2V6toV7(clean, [])).toEqual(clean);
  });

  it('терпит лист без statUpgrades и stats', () => {
    const raw = { schemaVersion: 6, name: 'Bare' };
    expect(migrateDh2V6toV7(raw, [])).toEqual(raw);
  });

  it('normalize доводит версию до 8 и сохраняет итоговое Влияние', () => {
    const { character, changed, migrationsApplied } = normalizeCharacterRecord(
      sheetWithInfluenceAdvances(),
    );
    const dh = character as unknown as RawRecord;

    expect(changed).toBe(true);
    expect(migrationsApplied).toBe(2);
    expect(dh.schemaVersion).toBe(DH2_SCHEMA_VERSION);
    expect((dh.stats as RawRecord).influence).toBe(40);
    expect((dh.statUpgrades as RawRecord).influence).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('модуль объявляет версию 8 и шаг 6 → 7', () => {
    const gameModule = getGameModule('dh2');

    expect(gameModule?.schemaVersion).toBe(8);
    expect(
      gameModule?.migrations?.some((step) => step.from === 6 && step.to === 7),
    ).toBe(true);
  });
});
