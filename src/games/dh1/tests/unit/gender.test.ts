import { describe, expect, it } from 'vitest';

import { createDh1Defaults } from '@/games/dh1/defaults';
import { buildDh1ExcelSections } from '@/games/dh1/excel';
import { buildDh1PortableJson } from '@/games/dh1/export';
import { genderLabel as dh1GenderLabel } from '@/games/dh1/gender';
import { dh1History } from '@/games/dh1/history';
import { normalizeDh1 } from '@/games/dh1/normalize';
import { dh1CharacterSchema } from '@/games/dh1/schema';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';
import type { DH1Character } from '@/games/dh1/types';
import { getGameModule } from '@/games/registry';
import type { GameExportConfig } from '@/games/types';
import { formatHistoryValue } from '@/lib/characters/shared';

/**
 * ─── LANDMARK: DH1 GENDER TESTS ───────────────────────────────────────────
 * Пол хранится каноническим кодом: форма создания переводит подписи в код,
 * а нормализация текущего листа значение не переписывает. Подпись для
 * игрока — только через i18n, сырой код наружу не идёт.
 *
 * Проверки dh1 живут рядом с редакцией: паритет с dh2 в тестах редакции
 * не проверяется, свой лист редакция проверяет сама.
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

function t(key: string): string {
  return key;
}

function dh1Raw(gender: unknown) {
  return { identity: { gender } };
}

describe('DH1: пол при создании и в нормализации текущего листа', () => {
  it('фабрика создания переводит подписи RU/EN и сокращения в код', () => {
    const cases: [string, string][] = [
      ['Мужской', 'male'],
      ['Мужчина', 'male'],
      ['М', 'male'],
      ['Male', 'male'],
      ['m', 'male'],
      ['Женский', 'female'],
      ['Женщина', 'female'],
      ['Ж', 'female'],
      ['Female', 'female'],
      ['f', 'female'],
      ['Не указан', 'unspecified'],
      ['Не указано', 'unspecified'],
      ['Не определено', 'unspecified'],
      ['Unspecified', 'unspecified'],
    ];
    for (const [source, expected] of cases) {
      expect(
        createDh1Defaults({ gender: source }).identity?.gender,
        source,
      ).toBe(expected);
    }
  });

  it('нормализация оставляет код как есть и пустое значение пустым', () => {
    expect(normalizeDh1(dh1Raw('female')).character.identity?.gender).toBe(
      'female',
    );
    expect(normalizeDh1(dh1Raw('')).character.identity?.gender).toBe('');
    expect(normalizeDh1({}).character.identity).toBeUndefined();
  });

  it('неизвестный текст нормализация не переписывает и notes не трогает', () => {
    const { character, warnings } = normalizeDh1(dh1Raw('  небинарный  '));
    expect(character.identity?.gender).toBe('  небинарный  ');
    expect(character.notes).toBeUndefined();
    expect(warnings ?? []).toEqual([]);
  });
});

describe('схемы: в данных только код', () => {
  it('dh1 принимает код и отклоняет подпись', () => {
    const draft = createDh1Defaults({ name: 'A', gender: 'female' });
    expect(dh1CharacterSchema.safeParse({ ...draft, id: 'x' }).success).toBe(
      true,
    );
    expect(
      dh1CharacterSchema.safeParse({
        ...draft,
        id: 'x',
        identity: { gender: 'Женский' },
      }).success,
    ).toBe(false);
  });
});

describe('версия схемы и отображение', () => {
  it('DH1 — 11, D&D 5e — 4', () => {
    expect(DH1_SCHEMA_VERSION).toBe(11);
    expect(getGameModule('dnd5e')?.schemaVersion).toBe(4);
  });

  it('подпись берётся из i18n, Excel не показывает код', () => {
    expect(dh1GenderLabel('male', t)).toBe('dh1.genderMale');
    expect(dh1GenderLabel('female', t)).toBe('dh1.genderFemale');
    expect(dh1GenderLabel('unspecified', t)).toBe('dh1.genderUnspecified');
    expect(dh1GenderLabel('', t)).toBe('');

    const character = {
      ...createDh1Defaults({ name: 'A', gender: 'female' }),
      id: 'sheet-1',
    } as unknown as DH1Character;
    const sections = buildDh1ExcelSections(character, EXPORT_ALL, t);
    const genderRow = sections
      .flatMap((section) => section.rows)
      .find((row) => String(row[0]).trim() === 'dh1.gender');
    expect(genderRow?.[1]).toBe('dh1.genderFemale');
  });

  it('портируемый JSON хранит код, история — подпись', () => {
    const character = {
      ...createDh1Defaults({ name: 'A', gender: 'female' }),
      id: 'sheet-1',
    } as unknown as DH1Character;
    const exported = buildDh1PortableJson(character, EXPORT_ALL) as {
      identity?: { gender?: string };
    };
    expect(exported.identity?.gender).toBe('female');

    expect(
      formatHistoryValue(
        { value: 'female' },
        { config: dh1History, path: 'identity.gender', t },
      ),
    ).toBe('dh1.genderFemale');
  });
});
