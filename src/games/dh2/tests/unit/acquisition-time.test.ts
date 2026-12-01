import { describe, expect, it } from 'vitest';

import { acquisitionTime } from '@/games/dh2/acquisition-time';

/**
 * ─── LANDMARK: DH2 ACQUISITION TIME TESTS ─────────────────────────────────
 * Таблица 5-5 книги DH1: время зависит от населения и доступности; качество
 * сдвигает доступность на ступень (Poor быстрее, Good/Best дольше).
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

  it('Poor сдвигает доступность на ступень быстрее', () => {
    expect(acquisitionTime('rare', '100k-plus', 'poor')?.spec).toEqual({
      dice: '1d10',
      unit: 'day',
    });
  });

  it('Good и Best сдвигают доступность на ступень дольше', () => {
    expect(acquisitionTime('rare', '100k-plus', 'good')?.spec).toEqual({
      dice: '1d5',
      unit: 'month',
    });
    expect(acquisitionTime('rare', '100k-plus', 'best')?.spec).toEqual({
      dice: '1d5',
      unit: 'month',
    });
  });

  it('ступени выше Very Rare получают множитель', () => {
    expect(acquisitionTime('very-rare', '100k-plus', 'good')).toMatchObject({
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
