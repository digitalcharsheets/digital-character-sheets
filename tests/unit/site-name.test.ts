import { describe, expect, it } from 'vitest';

import { DEFAULT_SITE_NAME, pickSiteName } from '@/lib/site-name';

/**
 * ─── LANDMARK: SITE NAME ───────────────────────────────────────────────────
 * Порядок источников имени — часть контракта: админка перекрывает конфиг,
 * конфиг перекрывает продукт. Обратный порядок сделал бы поле в админке
 * бесполезным, потому что `publicName` почти всегда задан.
 */
describe('имя инстанса', () => {
  it('переопределение из админки важнее конфига', () => {
    expect(pickSiteName('Наш стол', 'Клуб «Дракон»')).toBe('Наш стол');
  });

  it('без переопределения берётся publicName', () => {
    expect(pickSiteName(undefined, 'Клуб «Дракон»')).toBe('Клуб «Дракон»');
    expect(pickSiteName('   ', 'Клуб «Дракон»')).toBe('Клуб «Дракон»');
  });

  it('без обоих значений остаётся имя продукта', () => {
    expect(pickSiteName(undefined, '')).toBe(DEFAULT_SITE_NAME);
    expect(pickSiteName('  ', '   ')).toBe(DEFAULT_SITE_NAME);
  });

  it('пробелы по краям не попадают в шапку', () => {
    expect(pickSiteName('  Наш стол  ', 'Клуб')).toBe('Наш стол');
    expect(pickSiteName(undefined, '  Клуб  ')).toBe('Клуб');
  });
});
