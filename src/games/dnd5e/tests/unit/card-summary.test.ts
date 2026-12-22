import { describe, expect, it } from 'vitest';

import { dnd5eModule } from '@/games/dnd5e';
import { translations } from '@/lib/i18n/translations';

import dndEn from '../../i18n/en.json';
import dndRu from '../../i18n/ru.json';
import { dnd5eCardSummary } from '../../slots/card-summary';
import type { DnD5eCharacter } from '../../types';

/**
 * ─── LANDMARK: DND5E CARD SUMMARY ──────────────────────────────────────────
 * Подпись карточки на дашборде/в архиве/админке: «Lvl 7 Fighter» и
 * «Ур. 7 Воин» — с пробелом между уровнем и классом, без хвостовых пробелов.
 */

const messages: Record<string, Record<string, string>> = {
  en: { ...translations.en, ...dndEn },
  ru: { ...translations.ru, ...dndRu },
};

// Фиктивный переводчик не называем `t`: сканер `translations.test.ts`
// принимает вызовы с литеральным аргументом за ключи словаря.
const translate = (language: 'en' | 'ru') => (key: string) =>
  messages[language][key] ?? key;

const base = dnd5eModule.createDefaults() as DnD5eCharacter;

function character(overrides: Partial<DnD5eCharacter> = {}): DnD5eCharacter {
  return { ...base, characterClass: 'Fighter', level: 7, ...overrides };
}

describe('dnd5e: подпись карточки (CardSummary)', () => {
  it('EN: «Lvl 7 Fighter» — уровень и класс разделены пробелом', () => {
    expect(dnd5eCardSummary(character(), translate('en')).text).toBe(
      'Lvl 7 Fighter',
    );
  });

  it('RU: «Ур. 7 Воин»', () => {
    expect(dnd5eCardSummary(character(), translate('ru')).text).toBe(
      'Ур. 7 Воин',
    );
  });

  it('без класса — только уровень, без хвостового пробела', () => {
    expect(
      dnd5eCardSummary(character({ characterClass: '' }), translate('en')).text,
    ).toBe('Lvl 7');
    expect(
      dnd5eCardSummary(character({ characterClass: '' }), translate('ru')).text,
    ).toBe('Ур. 7');
  });

  it('неизвестный класс показывается как есть', () => {
    expect(
      dnd5eCardSummary(character({ characterClass: 'NPC' }), translate('en'))
        .text,
    ).toBe('Lvl 7 NPC');
  });

  it('нулевой уровень не теряется', () => {
    expect(
      dnd5eCardSummary(character({ level: 0 }), translate('en')).text,
    ).toBe('Lvl 0 Fighter');
  });
});
