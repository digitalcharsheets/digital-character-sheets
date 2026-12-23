import { describe, expect, it } from 'vitest';

import { clampResourcePoints, clampWoundPoints } from '@/games/dh1/points';

/** Вунды DH: нижний предел `-max`; ресурсы не опускаются ниже нуля. */
describe('clampWoundPoints', () => {
  it('опускает до -max и не ниже', () => {
    expect(clampWoundPoints(0, 15)).toBe(0);
    expect(clampWoundPoints(-15, 15)).toBe(-15);
    expect(clampWoundPoints(-16, 15)).toBe(-15);
    expect(clampWoundPoints(16, 15)).toBe(15);
  });

  it('при max = 0 не уходит в минус', () => {
    expect(clampWoundPoints(-5, 0)).toBe(0);
  });

  it('защищает от NaN и дробей', () => {
    expect(clampWoundPoints(Number.NaN, 10)).toBe(0);
    expect(clampWoundPoints(2.9, 10)).toBe(2);
  });
});

describe('clampResourcePoints', () => {
  it('не опускается ниже нуля', () => {
    expect(clampResourcePoints(-1, 10)).toBe(0);
    expect(clampResourcePoints(11, 10)).toBe(10);
  });
});
