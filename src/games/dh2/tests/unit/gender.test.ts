import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { DH2E_BACKGROUNDS } from '@/games/dh2/dh2e-data';
import { genderLabel as dh2GenderLabel } from '@/games/dh2/gender';
import { dh2History } from '@/games/dh2/history';
import { normalizeDh2 } from '@/games/dh2/normalize';
import { dh2CharacterSchema } from '@/games/dh2/schema';
import { DH2_SCHEMA_VERSION } from '@/games/dh2/schema-version';
import { getGameModule } from '@/games/registry';
import { formatHistoryValue } from '@/lib/characters/shared';

/**
 * ─── LANDMARK: DH2 GENDER TESTS ───────────────────────────────────────────
 * Пол хранится каноническим кодом: форма создания переводит подписи в код,
 * а нормализация текущего листа значение не переписывает. Подпись для
 * игрока — только через i18n, сырой код наружу не идёт.
 *
 * Проверка живёт рядом с редакцией: свой лист редакция проверяет сама.
 */

function t(key: string): string {
  return key;
}

function dh2Raw(gender: unknown) {
  return { gender };
}

describe('DH2: пол при создании и в нормализации текущего листа', () => {
  it('фабрика создания переводит подписи в код и оставляет код как есть', () => {
    expect(createDh2Defaults({ gender: 'Женский' }).gender).toBe('female');
    expect(createDh2Defaults({ gender: 'Male' }).gender).toBe('male');
    expect(createDh2Defaults({ gender: 'female' }).gender).toBe('female');
    expect(createDh2Defaults({ gender: '' }).gender).toBe('');
  });

  it('нормализация не переписывает пол и notes не трогает', () => {
    const female = normalizeDh2({ ...dh2Raw('female'), schemaVersion: 9 });
    expect(female.character.gender).toBe('female');
    expect(female.character.notes).toBeUndefined();

    const unknown = normalizeDh2({
      ...dh2Raw('male-ish'),
      schemaVersion: 9,
    });
    expect(unknown.character.gender).toBe('male-ish');
    expect(unknown.character.notes).toBeUndefined();
    expect(unknown.warnings ?? []).toEqual([]);
  });

  it('лист без поля получает канонический код при создании', () => {
    expect(createDh2Defaults({}).gender).toBe('');
  });
});

describe('схемы: в данных только код', () => {
  it('dh2 принимает код и отклоняет подпись', () => {
    const draft = createDh2Defaults({ name: 'B', gender: 'male' });
    expect(dh2CharacterSchema.safeParse({ ...draft, id: 'y' }).success).toBe(
      true,
    );
    expect(
      dh2CharacterSchema.safeParse({ ...draft, id: 'y', gender: 'Мужской' })
        .success,
    ).toBe(false);
  });
});

describe('пол в создании 2e: замок бэкграунда', () => {
  it('Адептус Сороритас требует female, остальные бэкграунды пол не задают', () => {
    const sororitas = DH2E_BACKGROUNDS.find(
      (background) => background.id === 'adepta-sororitas',
    );
    expect(sororitas?.genderLock).toBe('female');

    const unconstrained = DH2E_BACKGROUNDS.filter(
      (background) => background.id !== 'adepta-sororitas',
    );
    expect(unconstrained.every((background) => !background.genderLock)).toBe(
      true,
    );
  });
});

describe('версия схемы и отображение', () => {
  it('DH2 — 9, D&D 5e — 4', () => {
    expect(DH2_SCHEMA_VERSION).toBe(9);
    expect(getGameModule('dnd5e')?.schemaVersion).toBe(4);
  });

  it('подпись берётся из i18n, Excel не показывает код', () => {
    expect(dh2GenderLabel('female', t)).toBe('dh2.genderFemale');
  });

  it('история — подпись, неизвестный код не подменяется', () => {
    expect(
      formatHistoryValue(
        { value: 'male' },
        { config: dh2History, path: 'gender', t },
      ),
    ).toBe('dh2.genderMale');
    // Неизвестный код не подменяется: лучше показать данные, чем пустоту.
    expect(
      formatHistoryValue(
        { value: 'other' },
        { config: dh2History, path: 'gender', t },
      ),
    ).toBe('other');
  });
});
