import { describe, expect, it, vi } from 'vitest';

import { createSaveRegistry } from '@/lib/storage/client';

/**
 * Реестр черновиков листа: порядок регистрации, снятие регистрации при
 * размонтировании секции, остановка обхода на `false`, `discardAll`,
 * `hasDirty` и `flushDirty` (focusout).
 */
describe('createSaveRegistry', () => {
  it('вызывает колбэки в порядке регистрации', () => {
    const registry = createSaveRegistry();
    const calls: string[] = [];
    registry.register('a', { save: () => void calls.push('a') });
    registry.register('b', { save: () => void calls.push('b') });
    registry.saveAll();
    expect(calls).toEqual(['a', 'b']);
  });

  it('сохраняет порядок монтирования после перерегистрации и снятия', () => {
    const registry = createSaveRegistry();
    const calls: string[] = [];
    const offA = registry.register('a', { save: () => void calls.push('a') });
    registry.register('b', { save: () => void calls.push('b') });
    registry.register('c', { save: () => void calls.push('c') });
    offA();
    registry.register('a', { save: () => void calls.push('a') });
    registry.saveAll();
    expect(calls).toEqual(['b', 'c', 'a']);
  });

  it('останавливается на false и подхватывает поздние регистрации', () => {
    const registry = createSaveRegistry();
    const third = vi.fn();
    registry.register('a', { save: () => false });
    registry.register('b', { save: vi.fn() });
    registry.register('c', { save: third });
    registry.saveAll();
    expect(third).not.toHaveBeenCalled();
  });

  it('снимает регистрацию и не удаляет чужой колбэк с тем же ключом', () => {
    const registry = createSaveRegistry();
    const first = vi.fn();
    const second = vi.fn();
    const unregisterFirst = registry.register('x', { save: first });
    registry.register('x', { save: second });
    unregisterFirst();
    registry.saveAll();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('hasDirty и discardAll работают по признакам записей', () => {
    const registry = createSaveRegistry();
    let dirty = false;
    const discard = vi.fn(() => {
      dirty = false;
    });
    registry.register('a', {
      save: vi.fn(),
      discard,
      isDirty: () => dirty,
    });
    expect(registry.hasDirty()).toBe(false);
    dirty = true;
    expect(registry.hasDirty()).toBe(true);
    registry.discardAll();
    expect(discard).toHaveBeenCalledTimes(1);
    expect(registry.hasDirty()).toBe(false);
  });

  it('flushDirty сохраняет только dirty-черновики и не трогает агрегаты', () => {
    const registry = createSaveRegistry();
    const cleanSave = vi.fn();
    const dirtySave = vi.fn();
    const aggregate = vi.fn();
    registry.register('clean', { save: cleanSave, isDirty: () => false });
    registry.register('dirty', { save: dirtySave, isDirty: () => true });
    registry.register('aggregate', { save: aggregate });
    registry.flushDirty();
    expect(dirtySave).toHaveBeenCalledTimes(1);
    expect(cleanSave).not.toHaveBeenCalled();
    expect(aggregate).not.toHaveBeenCalled();
  });

  it('flushDirty останавливается на false и уведомляет подписчиков', () => {
    const registry = createSaveRegistry();
    const notified = vi.fn();
    const later = vi.fn();
    registry.subscribe(notified);
    registry.register('a', { save: () => false, isDirty: () => true });
    registry.register('b', { save: later, isDirty: () => true });
    registry.flushDirty();
    expect(later).not.toHaveBeenCalled();
    expect(notified).toHaveBeenCalled();
  });

  it('suspendAutoSave/resumeAutoSave приостанавливают записи на время диалога', () => {
    const registry = createSaveRegistry();
    const suspend = vi.fn();
    const resume = vi.fn();
    registry.register('a', { save: vi.fn(), suspend, resume });
    expect(registry.isAutoSaveSuspended()).toBe(false);
    registry.suspendAutoSave();
    expect(registry.isAutoSaveSuspended()).toBe(true);
    expect(suspend).toHaveBeenCalledTimes(1);
    // Повторная пауза (второй диалог) не дёргает запись повторно.
    registry.suspendAutoSave();
    expect(suspend).toHaveBeenCalledTimes(1);
    registry.resumeAutoSave();
    expect(registry.isAutoSaveSuspended()).toBe(true);
    expect(resume).not.toHaveBeenCalled();
    registry.resumeAutoSave();
    expect(registry.isAutoSaveSuspended()).toBe(false);
    expect(resume).toHaveBeenCalledTimes(1);
  });

  it('запись, смонтированная во время паузы, тоже приостанавливается', () => {
    const registry = createSaveRegistry();
    const suspend = vi.fn();
    registry.suspendAutoSave();
    registry.register('a', { save: vi.fn(), suspend, resume: vi.fn() });
    expect(suspend).toHaveBeenCalledTimes(1);
    registry.resumeAutoSave();
  });

  it('пауза снимается, когда лист размонтировал все секции', () => {
    const registry = createSaveRegistry();
    const off = registry.register('a', {
      save: vi.fn(),
      suspend: vi.fn(),
      resume: vi.fn(),
    });
    registry.suspendAutoSave();
    expect(registry.isAutoSaveSuspended()).toBe(true);
    off();
    expect(registry.isAutoSaveSuspended()).toBe(false);
  });
});
