import { describe, expect, it, vi } from 'vitest';

import { createDerivedCache } from '@/lib/storage';

/**
 * Производный кэш: байтовый потолок, TTL, LRU и single-flight. Значения —
 * только ускоритель: ошибка и `null` не запоминаются, а размер считается по
 * сериализованному значению, чтобы health мог показать байты без ключей.
 */
describe('createDerivedCache', () => {
  it('вытесняет по байтам, а не только по числу записей', () => {
    const cache = createDerivedCache<string>({
      max: 10,
      maxBytes: 10,
      ttlMs: 60_000,
    });
    cache.set('a', '12345');
    cache.set('b', '67890');
    expect(cache.get('a')).toBe('12345');
    expect(cache.stats().bytes).toBe(10);

    cache.set('c', 'abcde');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('12345');
    expect(cache.get('c')).toBe('abcde');
    expect(cache.stats()).toMatchObject({ entries: 2, max: 10, bytes: 10 });
  });

  it('TTL истекает и заставляет загрузку заново', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const cache = createDerivedCache<number>({
        max: 2,
        maxBytes: 100,
        ttlMs: 1_000,
      });
      cache.set('x', 1);
      expect(cache.get('x')).toBe(1);
      vi.setSystemTime(Date.now() + 1_001);
      expect(cache.get('x')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('объединяет одновременные загрузки и не держит отказ в кэше', async () => {
    const cache = createDerivedCache<number>({
      max: 2,
      maxBytes: 100,
      ttlMs: 60_000,
    });
    let release!: (value: number) => void;
    const gate = new Promise<number>((resolve) => {
      release = resolve;
    });
    const load = vi.fn(() => gate);
    const first = cache.getOrLoad('same', load);
    const second = cache.getOrLoad('same', load);
    expect(load).toHaveBeenCalledTimes(1);
    release(7);
    await expect(first).resolves.toBe(7);
    await expect(second).resolves.toBe(7);
    expect(cache.get('same')).toBe(7);

    const failing = createDerivedCache<number>({
      max: 2,
      maxBytes: 100,
      ttlMs: 60_000,
    });
    let attempts = 0;
    const boom = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('network');
      return 9;
    });
    await expect(failing.getOrLoad('k', boom)).rejects.toThrow('network');
    await expect(failing.getOrLoad('k', boom)).resolves.toBe(9);
    expect(boom).toHaveBeenCalledTimes(2);
  });

  it('null не кэширует, а cacheable=false — только объединяет полёт', async () => {
    const cache = createDerivedCache<{ available: boolean }>({
      max: 4,
      maxBytes: 100,
      ttlMs: 60_000,
      cacheable: (value) => value.available,
    });
    let calls = 0;
    const load = vi.fn(async () => {
      calls += 1;
      return calls === 1 ? null : { available: true };
    });
    expect(await cache.getOrLoad('k', load)).toBeNull();
    expect(await cache.getOrLoad('k', load)).toEqual({ available: true });

    let unavailableCalls = 0;
    const unavailable = vi.fn(async () => {
      unavailableCalls += 1;
      return { available: false };
    });
    await cache.getOrLoad('u', unavailable);
    await cache.getOrLoad('u', unavailable);
    expect(unavailableCalls).toBe(2);
    expect(cache.get('u')).toBeUndefined();
  });

  it('deletePrefix снимает записи каталога, не трогая соседние', () => {
    const cache = createDerivedCache<number>({
      max: 8,
      maxBytes: 100,
      ttlMs: 60_000,
    });
    cache.set('/a/x', 1);
    cache.set('/a/y', 2);
    cache.set('/b/z', 3);
    cache.deletePrefix('/a/');
    expect(cache.get('/a/x')).toBeUndefined();
    expect(cache.get('/a/y')).toBeUndefined();
    expect(cache.get('/b/z')).toBe(3);
  });
});
