import { describe, expect, it } from 'vitest';

import {
  addItem,
  itemsPatch,
  removeItem,
  reorderItems,
  updateItem,
} from '../../items';
import type { SandboxItem } from '../../types';

/**
 * ─── LANDMARK: SANDBOX COLLECTION TESTS ───────────────────────────────────
 * Коллекция проверяется без React: операции чистые, поэтому тест ловит
 * потерю строки, смену чужого id и неверный вес до того, как drag попадёт в
 * браузер. `moveItem` — общий хелпер ядра, у него свои границы, но здесь
 * важно, что перестановка не создаёт и не теряет предметы.
 */
function item(overrides: Partial<SandboxItem> = {}): SandboxItem {
  return {
    id: 'item-1',
    name: 'Rope',
    qty: 1,
    weight: 2,
    status: 'carried',
    notes: '',
    ...overrides,
  };
}

describe('sandbox: коллекция предметов', () => {
  it('добавляет строку с id и дефолтами', () => {
    const items = addItem([item()]);
    expect(items).toHaveLength(2);
    expect(items[0].id).toBe('item-1');
    expect(items[1].id).not.toBe('item-1');
    expect(items[1]).toMatchObject({
      name: '',
      qty: 1,
      weight: 0,
      status: 'carried',
      notes: '',
    });
  });

  it('меняет только выбранную строку и не подменяет id', () => {
    const items = [item(), item({ id: 'item-2', name: 'Lamp' })];
    const updated = updateItem(items, 'item-2', {
      qty: 3,
      id: 'hacked',
    } as Partial<SandboxItem>);
    expect(updated[0]).toBe(items[0]);
    expect(updated[1]).toMatchObject({ id: 'item-2', qty: 3, name: 'Lamp' });
  });

  it('удаляет только выбранную строку', () => {
    const items = [item(), item({ id: 'item-2' })];
    expect(removeItem(items, 'item-1').map((row) => row.id)).toEqual([
      'item-2',
    ]);
    expect(removeItem(items, 'missing')).toHaveLength(2);
  });

  it('переставляет строки, сохраняя состав', () => {
    const items = [item({ id: 'a' }), item({ id: 'b' }), item({ id: 'c' })];
    const moved = reorderItems(items, 0, 2);
    expect(moved.map((row) => row.id)).toEqual(['b', 'c', 'a']);
    expect(moved).toHaveLength(items.length);
    expect(items.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('на неверных индексах возвращает копию без потерь', () => {
    const items = [item({ id: 'a' }), item({ id: 'b' })];
    expect(reorderItems(items, -1, 5).map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('патч пересчитывает вес только по переносимым', () => {
    const items = [
      item({ id: 'a', qty: 2, weight: 1.5 }),
      item({ id: 'b', qty: 4, weight: 10, status: 'lost' }),
    ];
    expect(itemsPatch(items)).toEqual({ items, carryWeight: 3 });
  });
});
