import { describe, expect, it } from 'vitest';

import { clampInt, formatSpeed, formNumber } from '@/games/dnd5e/form-values';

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

  it('ограничивает значения границами схемы', () => {
    expect(clampInt('31', 1, 30, 1)).toBe(30);
    expect(clampInt('0', 1, 30, 1)).toBe(1);
    expect(clampInt(16, 1, 30, 1)).toBe(16);
    expect(clampInt('-3', -100, 100, 0)).toBe(-3);
    expect(clampInt('150', -100, 100, 0)).toBe(100);
    expect(clampInt('', 1, 30, 10)).toBe(10);
    expect(clampInt('abc', 1, 30, 10)).toBe(10);
    expect(clampInt('12.9', 0, 20, 0)).toBe(12);
  });

  it('дописывает футы числу и короткой строке, но не обрезает текст', () => {
    expect(formatSpeed(30)).toBe('30ft');
    expect(formatSpeed(0)).toBe('0ft');
    expect(formatSpeed('30')).toBe('30ft');
    expect(formatSpeed(' 30 ')).toBe('30ft');
    expect(formatSpeed('5 ft, fly 60 ft')).toBe('5 ft, fly 60 ft');
    expect(formatSpeed('30 ft')).toBe('30 ft');
    expect(formatSpeed(30, 'фт')).toBe('30фт');
  });
});
