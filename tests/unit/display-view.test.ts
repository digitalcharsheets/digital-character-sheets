import { describe, expect, it } from 'vitest';

import {
  hpFromVitals,
  hpRatio,
  hpTone,
  isHealthVital,
  tokenInitials,
} from '@/lib/display/view';
import { parseRetryAfterMs } from '@/lib/live/client';

/**
 * Помощники экрана: инициалы и разбор HP. Подпись «38/52» приходит строкой
 * плагина, поэтому парсер обязан пережить нечисловые и отсутствующие
 * значения, не рисуя полосу по мусору.
 */

describe('tokenInitials', () => {
  it('берёт первые буквы до двух слов', () => {
    expect(tokenInitials('Кай Морн')).toBe('КМ');
    expect(tokenInitials('Гарпия')).toBe('Г');
    expect(tokenInitials('  Серафина   Вэль  ')).toBe('СВ');
    expect(tokenInitials('Гарпия A')).toBe('ГA');
  });

  it('не падает на пустой подписи и эмодзи', () => {
    expect(tokenInitials('')).toBe('?');
    expect(tokenInitials('   ')).toBe('?');
    expect(tokenInitials('ёлка Гарпия')).toBe('ЁГ');
  });
});

describe('hpFromVitals', () => {
  const vitals = (value: string) => [
    { id: 'hp', labelKey: 'dnd.party.hp', value },
  ];

  it('разбирает строку плагина', () => {
    expect(hpFromVitals(vitals('38/52'))).toEqual({ current: 38, max: 52 });
    expect(hpFromVitals(vitals(' 0/26 '))).toEqual({ current: 0, max: 26 });
  });

  it('возвращает null на отсутствии и мусоре', () => {
    expect(hpFromVitals(undefined)).toBeNull();
    expect(hpFromVitals([])).toBeNull();
    expect(hpFromVitals(vitals('38'))).toBeNull();
    expect(hpFromVitals(vitals('a/b'))).toBeNull();
    expect(hpFromVitals(vitals('10/0'))).toBeNull();
  });

  it('не уходит ниже нуля, но сохраняет отрицательный ввод в 0', () => {
    expect(hpFromVitals(vitals('-5/20'))).toEqual({ current: -5, max: 20 });
  });

  it('берёт здоровье по флагу плагина, а не только по id', () => {
    const wounds = [
      {
        id: 'wounds',
        labelKey: 'test.party.wounds',
        value: '14/15',
        isHealth: true,
      },
      { id: 'fate', labelKey: 'test.party.fate', value: '3/3' },
    ];
    expect(hpFromVitals(wounds)).toEqual({ current: 14, max: 15 });
    expect(isHealthVital(wounds[0])).toBe(true);
    expect(isHealthVital(wounds[1])).toBe(false);
  });

  it('помеченное здоровье приоритетнее устаревшего id hp', () => {
    const vitals = [
      { id: 'hp', labelKey: 'legacy.hp', value: '1/1' },
      {
        id: 'wounds',
        labelKey: 'test.party.wounds',
        value: '9/10',
        isHealth: true,
      },
    ];
    expect(hpFromVitals(vitals)).toEqual({ current: 9, max: 10 });
  });
});

describe('parseRetryAfterMs', () => {
  it('читает Retry-After в секундах', () => {
    expect(parseRetryAfterMs('12', 2500)).toBe(12_000);
    expect(parseRetryAfterMs(' 5 ', 2500)).toBe(5_000);
  });

  it('без заголовка и на мусоре — обычный интервал', () => {
    expect(parseRetryAfterMs(null, 2500)).toBe(2500);
    expect(parseRetryAfterMs('soon', 2500)).toBe(2500);
    expect(parseRetryAfterMs('0', 2500)).toBe(2500);
    expect(parseRetryAfterMs('-3', 2500)).toBe(2500);
  });

  it('не ждёт дольше минуты', () => {
    expect(parseRetryAfterMs('3600', 2500)).toBe(60_000);
  });
});

describe('hpRatio и hpTone', () => {
  it('ограничивает долю диапазоном 0…1', () => {
    expect(hpRatio({ current: 60, max: 52 })).toBe(1);
    expect(hpRatio({ current: 0, max: 52 })).toBe(0);
    expect(hpRatio({ current: -5, max: 52 })).toBe(0);
    expect(hpRatio({ current: 26, max: 52 })).toBe(0.5);
  });

  it('порог тревоги — ниже трети, предупреждение — ниже двух третей', () => {
    expect(hpTone({ current: 52, max: 52 })).toBe('high');
    expect(hpTone({ current: 40, max: 52 })).toBe('high');
    expect(hpTone({ current: 34, max: 52 })).toBe('mid');
    expect(hpTone({ current: 17, max: 52 })).toBe('low');
    expect(hpTone({ current: 0, max: 52 })).toBe('low');
    expect(hpTone({ current: -5, max: 52 })).toBe('low');
  });
});
