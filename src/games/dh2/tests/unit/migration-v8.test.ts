import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { migrateDh2V7toV8 } from '@/games/dh2/migrations';
import { DH2_SCHEMA_VERSION } from '@/games/dh2/schema-version';
import { getGameModule } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/character-version';

/**
 * ─── LANDMARK: DH2 SKILL TYPE REMOVED ─────────────────────────────────────
 * Миграция v7 → v8: в правилах 2e нет деления умений на basic/advanced.
 * Поле `type` удаляется, чтобы лист, история и Excel не несли признак,
 * которого нет в игре.
 */

type RawRecord = Record<string, unknown>;

function sheetWithSkillType(): RawRecord {
  const base = createDh2Defaults();
  return {
    ...base,
    id: 'dh2-skill-type',
    userId: 'user-test',
    name: 'Acolyte Vex',
    schemaVersion: 7,
    skills: [
      {
        id: 'awareness',
        name: 'Awareness',
        notes: '',
        type: 'basic',
        training: {
          skilled: false,
          plus10: false,
          plus20: false,
          plus30: false,
        },
      },
      {
        id: 'inquiry',
        name: 'Inquiry',
        notes: '',
        type: 'advanced',
        characteristic: 'perception',
        training: {
          skilled: true,
          plus10: false,
          plus20: false,
          plus30: false,
        },
      },
    ],
  } as unknown as RawRecord;
}

describe('DH2 v7 → v8: тип умения', () => {
  it('удаляет type, остальные поля умения сохраняет', () => {
    const next = migrateDh2V7toV8(sheetWithSkillType(), []);
    const skills = next.skills as RawRecord[];

    expect(skills).toHaveLength(2);
    expect(skills[0]).not.toHaveProperty('type');
    expect(skills[1]).not.toHaveProperty('type');
    expect(skills[1]).toMatchObject({
      id: 'inquiry',
      name: 'Inquiry',
      characteristic: 'perception',
      training: {
        skilled: true,
        plus10: false,
        plus20: false,
        plus30: false,
      },
    });
  });

  it('идемпотентна: лист без type не меняется', () => {
    const before = sheetWithSkillType();
    const once = migrateDh2V7toV8(before, []);
    const twice = migrateDh2V7toV8(once, []);

    expect(twice).toEqual(once);
    const clean = { ...before, skills: [] };
    expect(migrateDh2V7toV8(clean, [])).toEqual(clean);
  });

  it('терпит лист без skills', () => {
    const raw = { schemaVersion: 7, name: 'Bare' };
    expect(migrateDh2V7toV8(raw, [])).toEqual(raw);
  });

  it('normalize доводит версию до 8 и убирает type', () => {
    const { character, migrationsApplied } =
      normalizeCharacterRecord(sheetWithSkillType());
    const dh = character as unknown as RawRecord;
    const skills = dh.skills as RawRecord[];

    expect(dh.schemaVersion).toBe(DH2_SCHEMA_VERSION);
    expect(migrationsApplied).toBe(1);
    expect(skills[0]).not.toHaveProperty('type');
    expect(skills[1]).not.toHaveProperty('type');
  });

  it('модуль объявляет версию 8 и шаг 7 → 8', () => {
    const gameModule = getGameModule('dh2');

    expect(gameModule?.schemaVersion).toBe(8);
    expect(
      gameModule?.migrations?.some((step) => step.from === 7 && step.to === 8),
    ).toBe(true);
  });
});
