import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearCreationReview,
  finishCreationReview,
  startCreationReview,
} from '@/games/shared/creation-review';

import { isCreationFieldLocked, isFieldFilled } from '../../field-policy';
import type { SandboxCharacter } from '../../types';

/**
 * ─── LANDMARK: CREATION LOCKS TESTS ───────────────────────────────────────
 * Таблица истинности политики: пустое поле дозаполняется, заполненное
 * блокируется, а импортированный лист снимает замки до подтверждения.
 * Проверяется без React — сама блокировка живёт в `field-policy`, а не в
 * разметке секции.
 */
function character(
  overrides: Partial<SandboxCharacter> = {},
): SandboxCharacter {
  return {
    id: 'sheet-1',
    name: 'Sheet',
    rank: 'Novice',
    origin: '',
    role: '',
    stats: { might: 10, wits: 10 },
    manualTotal: 0,
    total: 20,
    items: [],
    carryWeight: 0,
    xp: { earned: 0, spent: 0 },
    xpFree: 0,
    purchases: [],
    conditions: [],
    notes: '',
    ...overrides,
  };
}

describe('sandbox: замки создания', () => {
  beforeEach(() => clearCreationReview());

  it('различает пустое и заполненное поле', () => {
    expect(isFieldFilled('')).toBe(false);
    expect(isFieldFilled('   ')).toBe(false);
    expect(isFieldFilled('Frontier')).toBe(true);
  });

  it('заполненное поле блокируется, пустое — нет', () => {
    const sheet = character({ origin: 'Frontier' });
    expect(isCreationFieldLocked(sheet, 'origin')).toBe(true);
    expect(isCreationFieldLocked(sheet, 'role')).toBe(false);
  });

  it('review импорта снимает замки до подтверждения', () => {
    const sheet = character({ origin: 'Frontier', role: 'Scout' });
    startCreationReview(sheet.id);
    expect(isCreationFieldLocked(sheet, 'origin')).toBe(false);
    expect(isCreationFieldLocked(sheet, 'role')).toBe(false);
    finishCreationReview(sheet.id);
    expect(isCreationFieldLocked(sheet, 'origin')).toBe(true);
  });
});
