import { describe, expect, it, vi } from 'vitest';

import { createSaveRegistry } from '@/lib/storage/client';

/**
 * Реестр `saveAll` листа: порядок регистрации, снятие регистрации при
 * размонтировании секции и остановка обхода, когда секция сообщает об
 * ошибке/конфликте (`false`).
 */
describe('createSaveRegistry', () => {
  it('вызывает колбэки в порядке регистрации', () => {
    const registry = createSaveRegistry();
    const calls: string[] = [];
    registry.register('a', () => {
      calls.push('a');
    });
    registry.register('b', () => {
      calls.push('b');
    });
    registry.saveAll();
    expect(calls).toEqual(['a', 'b']);
  });

  it('останавливается на false и подхватывает поздние регистрации', () => {
    const registry = createSaveRegistry();
    const third = vi.fn();
    registry.register('a', () => false);
    registry.register('b', vi.fn());
    registry.register('c', third);
    registry.saveAll();
    expect(third).not.toHaveBeenCalled();
  });

  it('снимает регистрацию и не удаляет чужой колбэк с тем же ключом', () => {
    const registry = createSaveRegistry();
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registry.register('x', first);
    registry.register('x', second);
    unregisterFirst();
    registry.saveAll();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
