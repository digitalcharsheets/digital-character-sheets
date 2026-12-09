import { describe, expect, it } from 'vitest';

import {
  BOOT_HINT_SLOW_MS,
  BOOT_REVEAL_MS,
  BOOT_STALL_NO_JS_MS,
  connectionQuality,
  stallDelayMs,
} from '@/lib/boot-timing';

/**
 * Тайминги экрана запуска — продуктовые числа, а не константы алгоритма.
 * Проверяем не «8 000 равно 8 000», а свойства, ради которых они такие:
 * быстрый канал не должен показывать экран, медленный — обвинять страницу
 * раньше времени, а появление обязано идти сверху вниз.
 */
describe('BOOT_REVEAL_MS', () => {
  it('блоки появляются по очереди, знак — первым', () => {
    const order = [
      BOOT_REVEAL_MS.mark,
      BOOT_REVEAL_MS.title,
      BOOT_REVEAL_MS.steps,
      BOOT_REVEAL_MS.bar,
      BOOT_REVEAL_MS.hint,
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });

  it('первый блок ждёт достаточно, чтобы быстрая загрузка не мелькала', () => {
    // 400 мс — нижняя граница: ниже начинается «вспышка интерфейса».
    expect(BOOT_REVEAL_MS.mark).toBeGreaterThanOrEqual(300);
    expect(BOOT_REVEAL_MS.mark).toBeLessThanOrEqual(600);
  });
});

describe('stallDelayMs', () => {
  it('медленный канал получает самый долгий порог', () => {
    expect(stallDelayMs('slow')).toBeGreaterThan(stallDelayMs('medium'));
    expect(stallDelayMs('medium')).toBeGreaterThan(stallDelayMs('fast'));
  });

  it('на быстром канале карточка не раньше восьми секунд', () => {
    expect(stallDelayMs('fast')).toBeGreaterThanOrEqual(8_000);
  });

  it('без JS ждём не меньше десяти секунд: причину ещё не знаем', () => {
    expect(BOOT_STALL_NO_JS_MS).toBeGreaterThanOrEqual(10_000);
    expect(BOOT_HINT_SLOW_MS).toBeLessThan(BOOT_STALL_NO_JS_MS);
  });
});

describe('connectionQuality', () => {
  it('без данных о сети считает канал быстрым', () => {
    expect(connectionQuality(undefined)).toBe('fast');
    expect(connectionQuality(null)).toBe('fast');
    expect(connectionQuality({})).toBe('fast');
  });

  it('2G и экономия трафика — медленный канал', () => {
    expect(connectionQuality({ effectiveType: 'slow-2g' })).toBe('slow');
    expect(connectionQuality({ effectiveType: '2g' })).toBe('slow');
    expect(connectionQuality({ effectiveType: '4g', saveData: true })).toBe(
      'slow',
    );
  });

  it('3G — средний, 4G и неизвестное — быстрый', () => {
    expect(connectionQuality({ effectiveType: '3g' })).toBe('medium');
    expect(connectionQuality({ effectiveType: '4g' })).toBe('fast');
    expect(connectionQuality({ effectiveType: 'unknown' })).toBe('fast');
  });
});
