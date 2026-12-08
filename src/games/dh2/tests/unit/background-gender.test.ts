import { describe, expect, it } from 'vitest';

import { backgroundGenderLock } from '@/games/dh2/dh2e-data';

describe('DH2: пол бэкграунда', () => {
  it('Адепта Сороритас фиксирует female, остальные — без ограничения', () => {
    expect(backgroundGenderLock('adepta-sororitas')).toBe('female');
    expect(backgroundGenderLock('mutant')).toBeUndefined();
    expect(backgroundGenderLock(undefined)).toBeUndefined();
  });
});
