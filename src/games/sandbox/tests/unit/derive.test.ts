import { describe, expect, it } from 'vitest';

import { createSandboxDemo } from '../../demo';
import { deriveSandbox } from '../../derive';
import type { SandboxCharacter } from '../../types';

/**
 * ─── LANDMARK: SANDBOX DERIVE TESTS ───────────────────────────────────────
 * Проверяем не только арифметику, но и контракт `derive`: вход не меняется,
 * повторный вызов ничего не сдвигает, состав ключей сохраняется, а частичный
 * документ не роняет сохранение. Эти же инварианты проверяет общий TCK для
 * всех плагинов; здесь они зафиксированы на понятных числах демо.
 */
describe('sandbox: производные значения', () => {
  it('считает итог, вес переносимого и свободный опыт', () => {
    const derived = deriveSandbox(createSandboxDemo() as SandboxCharacter);
    expect(derived.total).toBe(65);
    expect(derived.carryWeight).toBe(3.5);
    expect(derived.xpFree).toBe(375);
  });

  it('не мутирует вход и идемпотентен', () => {
    const input = createSandboxDemo() as SandboxCharacter;
    const snapshot = structuredClone(input);
    const once = deriveSandbox(input);
    expect(input).toEqual(snapshot);
    expect(deriveSandbox(once)).toEqual(once);
  });

  it('не меняет состав ключей верхнего уровня', () => {
    const input = createSandboxDemo() as SandboxCharacter;
    expect(Object.keys(deriveSandbox(input)).sort()).toEqual(
      Object.keys(input).sort(),
    );
  });

  it('терпит частичный документ', () => {
    const partial = {
      id: 'partial',
      name: 'Partial',
      rank: 'Novice',
      origin: '',
      role: '',
      stats: { might: 12, wits: 8 },
      manualTotal: 5,
      notes: '',
    } as unknown as SandboxCharacter;

    const derived = deriveSandbox(partial);
    expect(derived.total).toBe(25);
    expect(derived.carryWeight).toBe(0);
    expect(derived.xpFree).toBe(0);
  });

  it('включает ручную поправку в итог, в том числе отрицательную', () => {
    const character = {
      ...createSandboxDemo(),
      stats: { might: 10, wits: 10 },
      manualTotal: -3,
    } as SandboxCharacter;
    expect(deriveSandbox(character).total).toBe(17);
  });

  it('вес считает только переносимые предметы и количество', () => {
    const character = {
      ...createSandboxDemo(),
      items: [
        {
          id: 'a',
          name: 'A',
          qty: 3,
          weight: 0.5,
          status: 'carried',
          notes: '',
        },
        { id: 'b', name: 'B', qty: 2, weight: 4, status: 'lost', notes: '' },
      ],
    } as SandboxCharacter;
    expect(deriveSandbox(character).carryWeight).toBe(1.5);
  });
});
