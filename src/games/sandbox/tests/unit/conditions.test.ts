import { describe, expect, it } from 'vitest';

import { normalizeSandbox } from '../../normalize';

/**
 * ─── LANDMARK: SANDBOX CONDITIONS TESTS ───────────────────────────────────
 * Состояния приходят из импорта и старых листов, поэтому проверяется не UI,
 * а нормализация: запись без id отбрасывается с предупреждением, неизвестный
 * тип становится `injury`, а структурные поля остаются строками.
 */
describe('sandbox: состояния', () => {
  it('чинит неизвестный тип и сохраняет запись', () => {
    const result = normalizeSandbox({
      name: 'Sheet',
      conditions: [
        {
          id: 'c1',
          kind: 'strange',
          name: 'Bad luck',
          severity: 'minor',
          source: 'session',
        },
      ],
    });
    expect(result.character.conditions).toEqual([
      {
        id: 'c1',
        kind: 'injury',
        name: 'Bad luck',
        severity: 'minor',
        effect: '',
        notes: '',
        source: 'session',
      },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('отбрасывает запись без id и сообщает об этом', () => {
    const result = normalizeSandbox({
      name: 'Sheet',
      conditions: [{ name: 'No id' }, { id: 'c2', kind: 'boon', name: 'Luck' }],
    });
    expect(result.character.conditions).toHaveLength(1);
    expect(result.character.conditions[0].id).toBe('c2');
    expect(result.warnings).toHaveLength(1);
  });
});
