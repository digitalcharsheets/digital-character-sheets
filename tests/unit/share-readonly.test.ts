import { describe, expect, it } from 'vitest';

import {
  isReadOnlySafeButton,
  READONLY_ALLOW_ATTR,
  READONLY_BLOCK_ATTR,
  READONLY_DISABLED_ATTR,
  READONLY_LOCKED_ATTR,
} from '@/lib/share-readonly';

type ReadOnlyButtonState = Parameters<typeof isReadOnlySafeButton>[0];

/**
 * Правило стража read-only листа: читающая кнопка остаётся активной, всё
 * остальное блокируется. Тест фиксирует приоритеты маркеров, чтобы новая
 * кнопка не оказалась случайно активной (редактирующей) или выключенной
 * (читающей).
 */
function state(
  overrides: Partial<ReadOnlyButtonState> = {},
): ReadOnlyButtonState {
  return {
    role: null,
    isExpanded: false,
    hasPopup: false,
    allow: false,
    block: false,
    ...overrides,
  };
}

describe('isReadOnlySafeButton', () => {
  it('по умолчанию блокирует кнопку без читающих маркеров', () => {
    expect(isReadOnlySafeButton(state())).toBe(false);
  });

  it('явный data-readonly-allow открывает читающую кнопку', () => {
    expect(isReadOnlySafeButton(state({ allow: true }))).toBe(true);
  });

  it('data-readonly-block сильнее allow и ARIA-раскрытия', () => {
    expect(
      isReadOnlySafeButton(
        state({
          allow: true,
          block: true,
          isExpanded: true,
          hasPopup: true,
          role: 'tab',
        }),
      ),
    ).toBe(false);
  });

  it('вкладки читаются, но combobox — редактор значения', () => {
    expect(isReadOnlySafeButton(state({ role: 'tab' }))).toBe(true);
    expect(
      isReadOnlySafeButton(state({ role: 'combobox', isExpanded: true })),
    ).toBe(false);
    // Select-триггер с явным block остаётся закрытым, даже если рядом
    // случайно оказался allow.
    expect(
      isReadOnlySafeButton(
        state({ role: 'combobox', isExpanded: true, allow: true, block: true }),
      ),
    ).toBe(false);
  });

  it('ARIA-раскрытие и поповер считаются читающими', () => {
    expect(isReadOnlySafeButton(state({ isExpanded: true }))).toBe(true);
    expect(isReadOnlySafeButton(state({ hasPopup: true }))).toBe(true);
  });

  it('маркеры разметки не пересекаются по именам', () => {
    expect(
      new Set([
        READONLY_ALLOW_ATTR,
        READONLY_BLOCK_ATTR,
        READONLY_DISABLED_ATTR,
        READONLY_LOCKED_ATTR,
      ]).size,
    ).toBe(4);
  });
});
