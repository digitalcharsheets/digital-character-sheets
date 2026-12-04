/**
 * Контракт хука `validate`: ядро вызывает его после схемы и отдаёт
 * `invalid_invariant`; модуль без хука работает как раньше.
 */

import { describe, expect, it } from 'vitest';

import { listGameModules } from '@/games/registry';
import { validateCharacterData } from '@/lib/character-payload';

const gameModule = listGameModules()[0];

function sheet(): Record<string, unknown> {
  return {
    ...gameModule.createDefaults({ name: 'Хук' }),
    id: 'hook-sheet',
    systemId: gameModule.id,
  } as Record<string, unknown>;
}

describe('хук validate', () => {
  it('без хука лист проходит структурную проверку', () => {
    const result = validateCharacterData(
      { ...gameModule, validate: undefined } as typeof gameModule,
      sheet(),
    );
    expect(result.ok).toBe(true);
  });

  it('нарушение хука даёт invalid_invariant с путём', () => {
    const strict = {
      ...gameModule,
      validate: () => [{ path: 'notes', message: 'Игровое правило' }],
    } as typeof gameModule;

    const result = validateCharacterData(strict, sheet());

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid_invariant');
    expect(result.issues).toEqual([
      { path: 'notes', message: 'Игровое правило' },
    ]);
  });
});
