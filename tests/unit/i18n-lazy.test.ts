import { describe, expect, it } from 'vitest';

import { loadTranslations } from '@/lib/i18n/load';
import { translations } from '@/lib/i18n/translations';

/**
 * Ленивые словари: загрузчик активной локали обязан давать тот же результат,
 * что и легаси-сборка обоих словарей, а per-locale generated-файл — содержать
 * только свою локаль (иначе вторая локаль вернётся в первый кадр).
 */
describe('ленивые словари локалей', () => {
  it.each(['en', 'ru'] as const)(
    '%s: загрузчик совпадает с легаси-сборкой',
    async (locale) => {
      const loaded = await loadTranslations(locale);
      expect(loaded).toEqual(translations[locale]);
      expect(Object.keys(loaded).length).toBeGreaterThan(100);
    },
  );

  it('per-locale generated-файл содержит только свою локаль', async () => {
    const en = await import('@/games/i18n.en.generated');
    const ru = await import('@/games/i18n.ru.generated');
    for (const messages of Object.values(en.generatedI18n)) {
      expect(Object.keys(messages)).toEqual(['en']);
    }
    for (const messages of Object.values(ru.generatedI18n)) {
      expect(Object.keys(messages)).toEqual(['ru']);
    }
  });
});
