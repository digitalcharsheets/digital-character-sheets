import { describe, expect, it } from 'vitest';

import { createSandboxDefaults } from '../../defaults';
import sandboxEn from '../../i18n/en.json';
import sandboxRu from '../../i18n/ru.json';
import { SANDBOX_SECTION_IDS } from '../../sections/ids';
import { sandboxCompactNav } from '../../slots';
import type { SandboxCharacter } from '../../types';

/**
 * ─── LANDMARK: SANDBOX SECTION CONTRACT ───────────────────────────────────
 * Мобильный рейл прокручивает страницу к элементу с `id`, который вернул
 * слот. Если список и разметка разошлись, это видно только в браузере, а на
 * телефоне выглядит как «кнопка ничего не делает». Тест держит одну
 * константу `SANDBOX_SECTION_IDS` между листом и слотом.
 *
 * Подписи проверяются здесь же: `labelKey` — полный ключ словаря, и он
 * обязан быть в обеих локалях, иначе рейл покажет сырой ключ.
 */
const dictionaries: Record<string, Record<string, string>> = {
  en: sandboxEn,
  ru: sandboxRu,
};

describe('sandbox: секции и рейл', () => {
  const character = createSandboxDefaults() as SandboxCharacter;

  it('ведёт только на объявленные секции и без дублей', () => {
    const declared: string[] = Object.values(SANDBOX_SECTION_IDS);
    const items = sandboxCompactNav(character);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    for (const item of items) {
      expect(declared, item.id).toContain(item.id);
    }
  });

  it('каждая подпись рейла есть в обоих словарях', () => {
    for (const item of sandboxCompactNav(character)) {
      for (const [locale, dictionary] of Object.entries(dictionaries)) {
        expect(
          dictionary[item.labelKey],
          `${locale}: ${item.labelKey}`,
        ).toBeTruthy();
      }
    }
  });

  it('у каждого пункта рейла есть иконка', () => {
    for (const item of sandboxCompactNav(character)) {
      expect(item.icon, item.id).toBeTruthy();
    }
  });
});
