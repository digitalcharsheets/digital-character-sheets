import { describe, expect, it } from 'vitest';

import { requiredGenderForCareer } from '@/games/dh1/dark-heresy-ranks';

describe('DH1: пол карьеры', () => {
  it('Сороритас требует female, остальные — без ограничения', () => {
    expect(requiredGenderForCareer('Adepta Sororitas')).toBe('female');
    expect(requiredGenderForCareer('Adept')).toBeUndefined();
    expect(requiredGenderForCareer(undefined)).toBeUndefined();
  });
});
