import { describe, expect, it } from 'vitest';

import { formatSpeed, formNumber } from '@/games/dnd5e/form-values';

/**
 * Поля формы RHF отдают строки, а формулы и схема ждут числа. Эти помощники —
 * граница между ними: их ошибки видел пользователь (уровень застревал на 1,
 * максимум хитов игнорировал Телосложение, скорость спутника обрезалась).
 */

describe('dnd5e: значения формы', () => {
  it('приводит строки числовых полей к числу', () => {
    expect(formNumber('6500', 0)).toBe(6500);
    expect(formNumber('16', 10)).toBe(16);
    expect(formNumber('-2', 0)).toBe(-2);
    expect(formNumber(' 13 ', 10)).toBe(13);
  });

  it('сохраняет числа и подставляет fallback для пустых значений', () => {
    expect(formNumber(16, 10)).toBe(16);
    expect(formNumber('', 10)).toBe(10);
    expect(formNumber('   ', 10)).toBe(10);
    expect(formNumber('abc', 10)).toBe(10);
    expect(formNumber(Number.NaN, 10)).toBe(10);
    expect(formNumber(null, 10)).toBe(10);
    expect(formNumber(undefined, 10)).toBe(10);
  });

  it('дописывает футы числу и короткой строке, но не обрезает текст', () => {
    expect(formatSpeed(30)).toBe('30ft');
    expect(formatSpeed(0)).toBe('0ft');
    expect(formatSpeed('30')).toBe('30ft');
    expect(formatSpeed(' 30 ')).toBe('30ft');
    expect(formatSpeed('5 ft, fly 60 ft')).toBe('5 ft, fly 60 ft');
    expect(formatSpeed('30 ft')).toBe('30 ft');
  });
});
