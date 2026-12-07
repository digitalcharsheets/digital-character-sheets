import { describe, expect, it } from 'vitest';

import { SANCTIONING_SIDE_EFFECTS } from '@/games/dh1/dark-heresy-data';
import dh1En from '@/games/dh1/i18n/en.json';
import dh1Ru from '@/games/dh1/i18n/ru.json';

/**
 * Таблица 1-5 (стр. 26): тринадцать диапазонов d100; в подсказке создания
 * показываем только короткую механику, без книжной прозы.
 */
describe('DH1: санкционирование', () => {
  it('таблица 1-5 полная и переведена', () => {
    expect(SANCTIONING_SIDE_EFFECTS).toHaveLength(13);
    const en = dh1En as Record<string, string>;
    const ru = dh1Ru as Record<string, string>;
    for (const effect of SANCTIONING_SIDE_EFFECTS) {
      expect(effect.roll, effect.id).toMatch(/^\d{2}–\d{2}$/);
      expect(en[effect.labelKey], effect.id).toBeTruthy();
      expect(ru[effect.labelKey], effect.id).toBeTruthy();
    }
  });
});
