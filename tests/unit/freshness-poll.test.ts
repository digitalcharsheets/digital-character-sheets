/**
 * Расписание опроса: 20 с с разбросом ±20 %, удвоение до 300 с после ошибок.
 */

import { describe, expect, it } from 'vitest';

import { pollDelay } from '@/lib/freshness-poll';

// Контракт интервала и потолка зафиксирован здесь числами: константы — деталь
// модуля, а не публичный API.
const BASE_MS = 20_000;
const MAX_BACKOFF_MS = 300_000;

describe('pollDelay', () => {
  it('без ошибок — базовый интервал с разбросом ±20 %', () => {
    expect(pollDelay(0, 0.5)).toBe(BASE_MS);
    expect(pollDelay(0, 0)).toBe(Math.round(BASE_MS * 0.8));
    expect(pollDelay(0, 1)).toBe(Math.round(BASE_MS * 1.2));
  });

  it('после ошибок удваивает паузу и упирается в 300 с', () => {
    expect(pollDelay(1, 0.5)).toBe(40_000);
    expect(pollDelay(2, 0.5)).toBe(80_000);
    expect(pollDelay(3, 0.5)).toBe(160_000);
    expect(pollDelay(4, 0.5)).toBe(300_000);
    expect(pollDelay(10, 0.5)).toBe(MAX_BACKOFF_MS);
  });

  it('даже самый частый интервал даёт не больше 4 запросов в минуту', () => {
    expect(Math.ceil(60_000 / pollDelay(0, 0))).toBeLessThanOrEqual(4);
  });

  it('отрицательный и мусорный attempt/random не ломают интервал', () => {
    expect(pollDelay(-3, 0.5)).toBe(BASE_MS);
    expect(pollDelay(2, Number.NaN)).toBe(80_000);
    expect(pollDelay(1, -5)).toBe(32_000);
    expect(pollDelay(1, 5)).toBe(48_000);
  });
});
