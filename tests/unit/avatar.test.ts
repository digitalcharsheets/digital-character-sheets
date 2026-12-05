import { describe, expect, it } from 'vitest';

import { avatarColor } from '@/lib/avatar';

/**
 * Контракт идентификационного цвета: он не должен «дрожать» между вызовами,
 * платформами и регистром логина, а палитра обязана оставаться читаемой —
 * белые инициалы на заливке не ниже 4.5:1 (docs/ui-contract.md, «Rules»).
 */

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastWithWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

describe('цвет аватара', () => {
  it('детерминирован: один логин — всегда один цвет', () => {
    expect(avatarColor('anna')).toBe(avatarColor('anna'));
    expect(avatarColor('mikhail')).toBe(avatarColor('mikhail'));
  });

  it('не зависит от регистра, пробелов и формы Unicode', () => {
    expect(avatarColor(' ANNA ')).toBe(avatarColor('anna'));
    expect(avatarColor('ЙОГА')).toBe(avatarColor('йога'));
    // NFC/NFD: «ё» одним символом и «е» + диакритика — один и тот же человек.
    expect(avatarColor('ёж')).toBe(avatarColor('ёж'.normalize('NFD')));
  });

  it('даёт разным логинам разные цвета в пределах палитры', () => {
    const colors = new Set<string>();
    for (const seed of [
      'anna',
      'ivan',
      'mikhail',
      'petr',
      'olga',
      'qa-agent',
    ]) {
      colors.add(avatarColor(seed));
    }
    // Шесть пользователей на восемь оттенков: хотя бы половина — разная.
    expect(colors.size).toBeGreaterThanOrEqual(3);
  });

  it('использует ровно восемь оттенков палитры', () => {
    const colors = new Set<string>();
    for (let index = 0; index < 4000; index += 1) {
      colors.add(avatarColor(`user_${index}`));
    }
    expect(colors.size).toBe(8);
  });

  it('держит контраст с белыми инициалами не ниже 4.5:1', () => {
    const colors = new Set<string>();
    for (let index = 0; index < 4000; index += 1) {
      colors.add(avatarColor(`user_${index}`));
    }
    for (const color of colors) {
      expect(color).toMatch(HEX);
      expect(contrastWithWhite(color)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('не падает на пустом логине и отдаёт цвет палитры', () => {
    expect(avatarColor('')).toMatch(HEX);
    expect(avatarColor('   ')).toBe(avatarColor(''));
  });
});
