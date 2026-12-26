import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  publishChange,
  subscribeToChanges,
  type ChangeEvent,
} from '@/lib/events';

interface EventsGlobal {
  __dcsChangeEvents?: Set<(event: ChangeEvent) => void>;
}

function resetBus(): void {
  (globalThis as typeof globalThis & EventsGlobal).__dcsChangeEvents =
    new Set();
}

function listenerCount(): number {
  return (
    (globalThis as typeof globalThis & EventsGlobal).__dcsChangeEvents?.size ??
    0
  );
}

beforeEach(resetBus);
afterEach(resetBus);

describe('процессная шина изменений', () => {
  it('доставляет событие подписчикам и снимает подписку идемпотентно', () => {
    const first: ChangeEvent[] = [];
    const second: ChangeEvent[] = [];
    const stopFirst = subscribeToChanges((event) => first.push(event));
    const stopSecond = subscribeToChanges((event) => second.push(event));

    publishChange({ type: 'party', partyId: 'pr_AAAAAAAAAA' });
    publishChange({
      type: 'character',
      uid: 'u1',
      characterId: 'char-1',
    });
    publishChange({ type: 'profile', uid: 'u1' });

    expect(first).toEqual([
      { type: 'party', partyId: 'pr_AAAAAAAAAA' },
      { type: 'character', uid: 'u1', characterId: 'char-1' },
      { type: 'profile', uid: 'u1' },
    ]);
    expect(second).toHaveLength(3);

    stopFirst();
    stopFirst();
    publishChange({ type: 'profile', uid: 'u2' });

    expect(first).toHaveLength(3);
    expect(second.at(-1)).toEqual({ type: 'profile', uid: 'u2' });
    expect(listenerCount()).toBe(1);

    stopSecond();
    expect(listenerCount()).toBe(0);
  });

  it('изолирует ошибку одного подписчика от писателя и соседей', () => {
    const healthy = vi.fn();
    const stopBroken = subscribeToChanges(() => {
      throw new Error('subscriber failed');
    });
    const stopHealthy = subscribeToChanges(healthy);

    expect(() =>
      publishChange({ type: 'party', partyId: 'pr_BBBBBBBBBB' }),
    ).not.toThrow();
    expect(healthy).toHaveBeenCalledWith({
      type: 'party',
      partyId: 'pr_BBBBBBBBBB',
    });

    stopBroken();
    stopHealthy();
  });

  it('обходит снимок слушателей: отписка во время публикации не ломает цикл', () => {
    const calls: string[] = [];
    let stopSecond = () => {};
    const stopFirst = subscribeToChanges(() => {
      calls.push('first');
      stopSecond();
    });
    stopSecond = subscribeToChanges(() => {
      calls.push('second');
    });

    publishChange({ type: 'profile', uid: 'u1' });

    expect(calls).toEqual(['first', 'second']);
    expect(listenerCount()).toBe(1);

    stopFirst();
    stopSecond();
    expect(listenerCount()).toBe(0);
  });

  it('переживает перезагрузку модуля: HMR видит тот же набор слушателей', async () => {
    const first: string[] = [];
    const second: string[] = [];
    const stopFirst = subscribeToChanges((event) => first.push(event.type));

    vi.resetModules();
    const fresh = await import('@/lib/events');
    const stopFresh = fresh.subscribeToChanges((event) => {
      second.push(event.type);
    });

    fresh.publishChange({ type: 'party', partyId: 'pr_CCCCCCCCCC' });

    expect(first).toEqual(['party']);
    expect(second).toEqual(['party']);
    expect(listenerCount()).toBe(2);

    stopFirst();
    stopFresh();
    expect(listenerCount()).toBe(0);
  });
});
