import { describe, expect, it } from 'vitest';

import { migrateV3toV4 } from '../../migrations';

/**
 * ─── LANDMARK: SANDBOX MIGRATION 3 → 4 ────────────────────────────────────
 * Шаг добавляет коллекции, покупки, состояния, опыт и ручную поправку, не
 * удаляя ни одного поля. Проверяем три вещи, на которых миграции обычно
 * ломаются: потеря старого значения, неидемпотентность и неверный пересчёт
 * производных.
 */
describe('sandbox: миграция 3 → 4', () => {
  const v3 = {
    id: 'old-sheet',
    name: 'Old Sheet',
    rank: 'Adept',
    stats: { might: 20, wits: 15 },
    total: 35,
    notes: 'kept',
  };

  it('добавляет структуры и сохраняет все старые поля', () => {
    const migrated = migrateV3toV4(v3);
    for (const [key, value] of Object.entries(v3)) {
      expect(migrated[key], key).toEqual(value);
    }
    expect(migrated).toMatchObject({
      items: [],
      purchases: [],
      conditions: [],
      xp: { earned: 0, spent: 0 },
      manualTotal: 0,
      total: 35,
      carryWeight: 0,
      xpFree: 0,
      origin: '',
      role: '',
    });
  });

  it('идемпотентна: повторный прогон не меняет документ', () => {
    const once = migrateV3toV4(v3);
    expect(migrateV3toV4(once)).toEqual(once);
  });

  it('пересчитывает производные по новым правилам', () => {
    const migrated = migrateV3toV4({
      ...v3,
      manualTotal: 5,
      items: [
        { id: 'rope', name: 'Rope', qty: 2, weight: 1.5, status: 'carried' },
        { id: 'lamp', name: 'Lamp', qty: 1, weight: 4, status: 'lost' },
      ],
      xp: { earned: 300, spent: 120 },
    });
    expect(migrated.total).toBe(40);
    expect(migrated.carryWeight).toBe(3);
    expect(migrated.xpFree).toBe(180);
  });

  it('сохраняет уже существующие коллекции и покупки', () => {
    const items = [
      { id: 'a', name: 'A', qty: 1, weight: 1, status: 'carried', notes: '' },
    ];
    const purchases = [
      {
        id: 'p1',
        label: 'Advance',
        kind: 'advance',
        cost: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const migrated = migrateV3toV4({ ...v3, items, purchases });
    expect(migrated.items).toEqual(items);
    expect(migrated.purchases).toEqual(purchases);
    expect(migrated.carryWeight).toBe(1);
  });
});
