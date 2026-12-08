import { describe, expect, it, vi } from 'vitest';

import {
  emitCharacterSaveResult,
  subscribeCharacterSaveResults,
} from '@/lib/character-save-events';

describe('character save events', () => {
  it('доставляет результат каждому подписчику', () => {
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = subscribeCharacterSaveResults(first);
    const unsubscribeSecond = subscribeCharacterSaveResults(second);

    try {
      emitCharacterSaveResult('sheet-1', true);
      emitCharacterSaveResult('sheet-2', false);

      expect(first.mock.calls).toEqual([
        ['sheet-1', true],
        ['sheet-2', false],
      ]);
      expect(second.mock.calls).toEqual([
        ['sheet-1', true],
        ['sheet-2', false],
      ]);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
    }
  });

  it('после отписки слушателя больше не зовут', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCharacterSaveResults(listener);

    emitCharacterSaveResult('sheet-1', true);
    unsubscribe();
    emitCharacterSaveResult('sheet-1', false);

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
