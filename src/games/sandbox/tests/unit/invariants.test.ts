/**
 * Игровые инварианты песочницы — эталон необязательного хука `validate`:
 * пустые имена/подписи и дубли id строк. Схема их пропускает, хук отклоняет
 * новое нарушение и не запирает старый лист при правке другого поля.
 */

import { describe, expect, it } from 'vitest';

import {
  validateCharacterData,
  validateCharacterPatch,
} from '@/lib/characters';

import { createSandboxDefaults } from '../../defaults';
import { sandboxModule } from '../../index';
import type {
  SandboxCharacter,
  SandboxCondition,
  SandboxItem,
  SandboxPurchase,
} from '../../types';

function sheet(overrides: Partial<SandboxCharacter> = {}): SandboxCharacter {
  return {
    ...createSandboxDefaults({ name: 'Инвариант' }),
    id: 'invariant-sandbox',
    ...overrides,
  } as SandboxCharacter;
}

function item(id = 'item-1', name = 'Rope'): SandboxItem {
  return { id, name, qty: 1, weight: 2, status: 'carried', notes: '' };
}

function purchase(id = 'purchase-1', label = 'Advance'): SandboxPurchase {
  return {
    id,
    label,
    kind: 'advance',
    cost: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function condition(id = 'condition-1'): SandboxCondition {
  return { id, kind: 'injury', name: 'Sprain' };
}

describe('validate Sandbox', () => {
  it('модуль объявляет validate, валидный лист чист', () => {
    expect(sandboxModule.validate).toBeTypeOf('function');
    expect(
      validateCharacterData(
        sandboxModule,
        sheet() as unknown as Record<string, unknown>,
      ).ok,
    ).toBe(true);
    expect(
      sandboxModule.validate?.(
        sheet({
          items: [item()],
          purchases: [purchase()],
          conditions: [condition()],
        }),
      ) ?? [],
    ).toEqual([]);
  });

  it('пустое имя предмета и пустая подпись покупки — issue с путём', () => {
    const issues =
      sandboxModule.validate?.(
        sheet({
          items: [item('item-1', '  ')],
          purchases: [purchase('purchase-1', '   ')],
        }),
      ) ?? [];
    expect(issues).toEqual([
      { path: 'items.0.name', message: 'Item name must not be empty' },
      {
        path: 'purchases.0.label',
        message: 'Purchase label must not be empty',
      },
    ]);
  });

  it('дубли id внутри коллекций — issue на второй строке', () => {
    const issues =
      sandboxModule.validate?.(
        sheet({
          items: [item('dup'), item('dup', 'Lamp')],
          purchases: [purchase('p-dup'), purchase('p-dup', 'Gear')],
          conditions: [condition('c-dup'), condition('c-dup')],
        }),
      ) ?? [];
    expect(issues.map((issue) => issue.path)).toEqual([
      'items.1.id',
      'purchases.1.id',
      'conditions.1.id',
    ]);
  });
});

describe('инварианты Sandbox в серверной валидации', () => {
  it('создание с пустой подписью покупки — invalid_invariant', () => {
    const result = validateCharacterData(
      sandboxModule,
      sheet({
        purchases: [purchase('purchase-1', ' ')],
      }) as unknown as Record<string, unknown>,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid_invariant');
    expect(result.issues[0].path).toBe('purchases.0.label');
  });

  it('патч, добавляющий дубль id, отклоняется', () => {
    const current = sheet({ items: [item('item-1')] });
    const result = validateCharacterPatch(
      sandboxModule,
      current as unknown as Record<string, unknown>,
      { items: [item('item-1'), item('item-1', 'Lamp')] },
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid_invariant');
    expect(result.issues[0].path).toBe('items.1.id');
  });

  it('старый лист с пустым именем можно сохранить при правке другого поля', () => {
    const legacy = sheet({ items: [item('item-1', '')] });
    const result = validateCharacterPatch(
      sandboxModule,
      legacy as unknown as Record<string, unknown>,
      { name: 'Переименован' },
    );

    expect(result.ok).toBe(true);
  });

  it('чистый патч коллекции проходит', () => {
    const current = sheet({ items: [item('item-1')] });
    const result = validateCharacterPatch(
      sandboxModule,
      current as unknown as Record<string, unknown>,
      { items: [item('item-1'), item('item-2', 'Lamp')] },
    );

    expect(result.ok).toBe(true);
  });
});
