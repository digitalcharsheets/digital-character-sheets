import { describe, expect, it } from 'vitest';

import { buyPurchase, purchaseIssues, removePurchase } from '../../progression';
import type { SandboxPurchase, SandboxXp } from '../../types';

/**
 * ─── LANDMARK: SANDBOX PROGRESSION TESTS ──────────────────────────────────
 * Покупка и удаление проверяются как чистая арифметика: строка журнала и
 * `spent` меняются вместе, удаление возвращает ровно стоимость, а мягкая
 * проверка не запрещает покупку без опыта — только сообщает причину.
 */
const xp: SandboxXp = { earned: 300, spent: 100 };

function purchase(overrides: Partial<SandboxPurchase> = {}): SandboxPurchase {
  return {
    id: 'p1',
    label: 'Advance',
    kind: 'advance',
    cost: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('sandbox: прогрессия', () => {
  it('покупка добавляет строку и списывает стоимость', () => {
    const patch = buyPurchase([purchase()], xp, {
      id: 'p2',
      label: ' Gear ',
      kind: 'gear',
      cost: 25,
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    expect(patch.purchases).toHaveLength(2);
    expect(patch.purchases[1]).toMatchObject({
      id: 'p2',
      label: 'Gear',
      kind: 'gear',
      cost: 25,
    });
    expect(patch.xp).toEqual({ earned: 300, spent: 125 });
    expect(patch.xpFree).toBe(175);
  });

  it('стоимость клампится, а spent не уходит в минус', () => {
    const patch = buyPurchase(
      [],
      { earned: 10, spent: 0 },
      {
        id: 'p3',
        label: 'Huge',
        kind: 'gear',
        cost: 1e12,
        createdAt: '2026-01-03T00:00:00.000Z',
      },
    );
    expect(patch.purchases[0].cost).toBe(1_000_000_000);
    // Потраченное ограничено пределом опыта (10 000 000), а не ценой.
    expect(patch.xp.spent).toBe(10_000_000);
  });

  it('удаление возвращает ровно стоимость покупки', () => {
    const purchases = [purchase(), purchase({ id: 'p2', cost: 25 })];
    const patch = removePurchase(purchases, { earned: 300, spent: 75 }, 'p2');
    expect(patch.purchases.map((row) => row.id)).toEqual(['p1']);
    expect(patch.xp).toEqual({ earned: 300, spent: 50 });
    expect(patch.xpFree).toBe(250);
  });

  it('удаление неизвестной строки не меняет опыт', () => {
    const patch = removePurchase([purchase()], xp, 'missing');
    expect(patch.purchases).toHaveLength(1);
    expect(patch.xp).toEqual(xp);
  });

  it('мягкие проверки: пустая подпись и нехватка опыта', () => {
    expect(purchaseIssues('  ', 10, xp)).toEqual(['empty-label']);
    expect(purchaseIssues('Gear', 500, xp)).toEqual(['no-xp']);
    expect(purchaseIssues('Gear', 500, { earned: 100, spent: 0 })).toEqual([
      'no-xp',
    ]);
    expect(purchaseIssues('Gear', 100, { earned: 100, spent: 0 })).toEqual([]);
  });
});
