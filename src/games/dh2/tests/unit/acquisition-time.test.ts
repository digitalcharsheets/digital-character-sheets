import { describe, expect, it } from 'vitest';

import { acquisitionTime } from '@/games/dh2/acquisition-time';

/**
 * ─── LANDMARK: DH2 ACQUISITION TIME TESTS ─────────────────────────────────
 * Таблица 5-5 книги DH1: время зависит только от населения и доступности;
 * качество в книге на время не влияет.
 */

describe('время поиска DH2', () => {
  it('Very Rare в городе 100 000+ — 1d5 месяцев', () => {
    expect(acquisitionTime('very-rare', '100k-plus')).toMatchObject({
      spec: { dice: '1d5', unit: 'month' },
      multiplier: 1,
    });
  });

  it('по книге меньшее население ищет быстрее', () => {
    const village = acquisitionTime('rare', 'under-1k');
    const city = acquisitionTime('rare', '100k-plus');
    expect(village?.spec).toEqual({ fixed: 1, unit: 'hour' });
    expect(city?.spec).toEqual({ dice: '1d10', unit: 'week' });
  });

  it('ступени выше Very Rare получают множитель', () => {
    expect(acquisitionTime('extremely-rare', '100k-plus')).toMatchObject({
      multiplier: 2,
    });
    expect(acquisitionTime('near-unique', '100k-plus')).toMatchObject({
      multiplier: 4,
    });
  });

  it('незнакомая доступность не считается', () => {
    expect(acquisitionTime('unknown', '100k-plus')).toBeUndefined();
  });
});
