import { describe, expect, it } from 'vitest';

import { createSandboxDefaults } from '../../defaults';
import { totalScore } from '../../rules';
import { sandboxCharacterSchema } from '../../schema';

/**
 * ─── LANDMARK: SANDBOX CREATION TESTS ─────────────────────────────────────
 * Форма создания проверяется там, где у неё есть поведение без DOM: фабрика
 * берёт имя/происхождение/роль, считает итог теми же формулами и отдаёт
 * черновик, который проходит схему. Ошибки ввода и фокус — визуальный
 * сценарий этапа 7: React-тестов в наборе нет.
 */
describe('sandbox: создание персонажа', () => {
  it('переносит поля формы в черновик', () => {
    const draft = createSandboxDefaults({
      name: 'Jax',
      origin: 'Frontier world',
      role: 'Scout',
    });
    expect(draft).toMatchObject({
      name: 'Jax',
      origin: 'Frontier world',
      role: 'Scout',
    });
    expect(draft.total).toBe(totalScore(10, 10, 0));
  });

  it('черновик с одним именем проходит схему', () => {
    const draft = createSandboxDefaults({ name: 'Jax' });
    const parsed = sandboxCharacterSchema.safeParse({
      ...draft,
      id: 'new-sheet',
    });
    expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(
      true,
    );
  });

  it('пустые необязательные поля остаются пустыми, а не выдумываются', () => {
    const draft = createSandboxDefaults({ name: 'Jax' });
    expect(draft.origin).toBe('');
    expect(draft.role).toBe('');
    expect(draft.items).toEqual([]);
    expect(draft.purchases).toEqual([]);
    expect(draft.conditions).toEqual([]);
  });
});
