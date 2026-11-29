import { moveItem } from '@/games/shared/collection';

import { carryWeightOf } from './rules';
import type { SandboxItem } from './types';

/**
 * ─── LANDMARK: ITEM COLLECTION ────────────────────────────────────────────
 * Чистые операции над коллекцией: добавить, изменить, удалить, переставить.
 * Живут отдельно от секции, потому что проверяются без React: перестановка
 * не должна терять строки, удаление — менять соседей, а патч обязан
 * пересчитывать вес той же формулой, что `derive`.
 *
 * `moveItem` — общий хелпер ядра: плагину нельзя тянуть `@dnd-kit`, а
 * арифметика перестановки нужна всем спискам листа.
 */

function newItemId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return `item-${cryptoApi.randomUUID()}`;
  }
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Новая пустая строка: id выдаётся сразу, иначе её нельзя перетащить. */
export function addItem(items: readonly SandboxItem[]): SandboxItem[] {
  return [
    ...items,
    {
      id: newItemId(),
      name: '',
      qty: 1,
      weight: 0,
      status: 'carried',
      notes: '',
    },
  ];
}

export function updateItem(
  items: readonly SandboxItem[],
  id: string,
  patch: Partial<SandboxItem>,
): SandboxItem[] {
  return items.map((item) =>
    item.id === id ? { ...item, ...patch, id: item.id } : item,
  );
}

export function removeItem(
  items: readonly SandboxItem[],
  id: string,
): SandboxItem[] {
  return items.filter((item) => item.id !== id);
}

export function reorderItems(
  items: readonly SandboxItem[],
  from: number,
  to: number,
): SandboxItem[] {
  return moveItem(items, from, to);
}

/** Патч листа: коллекция целиком плюс пересчитанный вес. */
export function itemsPatch(items: readonly SandboxItem[]): {
  items: SandboxItem[];
  carryWeight: number;
} {
  const next = [...items];
  return { items: next, carryWeight: carryWeightOf(next) };
}
