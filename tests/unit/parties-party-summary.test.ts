import { describe, expect, it } from 'vitest';

import { listGameModules } from '@/games/registry';

import { exampleModule } from '../fixtures/example-plugin';

/**
 * ─── LANDMARK: PARTY SUMMARY CONTRACT ─────────────────────────────────────
 * Витрина стола — необязательный контракт плагина: ядро не знает, где у
 * редакции HP, раны или состояния; плагин сам объявляет здоровье
 * (`healthVitalId`), и по нему экран рисует полосу. Тест идёт по реестру, а
 * не по списку игр: новый плагин с `partySummary` проверяется без правок
 * хоста, а без него карточка стола просто остаётся именем.
 *
 * Инварианты: до трёх витальных значений, до пяти состояний, подписи —
 * ключи словаря плагина, и никакой `initiative` (порядок ходов — P4).
 */
function dictionary(module: {
  i18n: Partial<Record<'en' | 'ru', Record<string, string>>>;
}): Record<string, string> {
  return { ...(module.i18n.en ?? {}), ...(module.i18n.ru ?? {}) };
}

describe('partySummary плагинов', () => {
  it('есть у поставляемых редакций и отсутствует у фикстуры', () => {
    const gameModules = listGameModules();
    const withSummary = gameModules.filter(
      (entry) => typeof entry.partySummary === 'function',
    );
    expect(
      withSummary.length,
      'витрина есть у каждой поставляемой редакции',
    ).toBeGreaterThanOrEqual(4);
    expect(
      exampleModule.partySummary,
      'необязательный контракт: плагин без витрины не падает',
    ).toBeUndefined();
  });

  for (const gameModule of listGameModules()) {
    if (typeof gameModule.partySummary !== 'function') continue;

    it(`${gameModule.id}: форма и ключи подписей`, () => {
      const demo = gameModule.createDemo();
      const summary = gameModule.partySummary!(demo as never);
      const keys = dictionary(gameModule);

      expect(
        summary.vitals.length,
        'витальных не больше трёх',
      ).toBeLessThanOrEqual(3);
      expect(summary.vitals.length).toBeGreaterThan(0);
      expect(
        summary.conditions?.length ?? 0,
        'состояний не больше пяти',
      ).toBeLessThanOrEqual(5);
      expect(Object.keys(summary)).not.toContain('initiative');

      if (summary.subtitleKey) {
        expect(keys[summary.subtitleKey], summary.subtitleKey).toBeTruthy();
      }
      for (const fact of summary.subtitleParts ?? []) {
        if (fact.labelKey)
          expect(keys[fact.labelKey], fact.labelKey).toBeTruthy();
        if (fact.valueKey)
          expect(keys[fact.valueKey], fact.valueKey).toBeTruthy();
        expect(
          fact.valueKey || fact.value,
          'у факта есть значение',
        ).toBeTruthy();
      }
      for (const vital of summary.vitals) {
        expect(keys[vital.labelKey], vital.labelKey).toBeTruthy();
        expect(vital.value).not.toBe('');
      }
      if (summary.healthVitalId) {
        expect(
          summary.vitals.some((vital) => vital.id === summary.healthVitalId),
          'healthVitalId указывает на один из виталиев',
        ).toBe(true);
      }
      for (const condition of summary.conditions ?? []) {
        expect(keys[condition.labelKey], condition.labelKey).toBeTruthy();
      }
    });
  }
});
