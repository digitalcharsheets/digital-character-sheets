import { describe, expect, it, vi } from 'vitest';

import {
  createTokenMotionStore,
  dioramaTokenMotionOffset,
  flatTokenMotionOffset,
  isoProject,
  tokenMotionDurationMs,
  type SceneTokenMotion,
  type TokenMotionSpec,
} from '@/lib/scene';

function spec(overrides: Partial<TokenMotionSpec> = {}): TokenMotionSpec {
  return {
    tokenId: 'tk_a',
    fromX: 1,
    fromY: 2,
    fromSize: 1,
    durationMs: 200,
    ...overrides,
  };
}

describe('чистые помощники движения токенов', () => {
  it('длительность растёт от расстояния и зажата в 180–320 мс', () => {
    expect(tokenMotionDurationMs(0)).toBe(180);
    expect(tokenMotionDurationMs(-1)).toBe(180);
    expect(tokenMotionDurationMs(Number.NaN)).toBe(180);
    expect(tokenMotionDurationMs(1)).toBe(215);
    expect(tokenMotionDurationMs(2)).toBe(250);
    expect(tokenMotionDurationMs(4)).toBe(320);
    expect(tokenMotionDurationMs(10)).toBe(320);
  });

  it('плоская карта считает смещение по центрам старого и нового токена', () => {
    expect(flatTokenMotionOffset(spec(), { x: 3, y: 2, size: 1 })).toEqual({
      x: -80,
      y: 0,
    });
    // Старый размер входит в старый центр, новый — в новый.
    expect(
      flatTokenMotionOffset(spec({ fromSize: 1 }), {
        x: 3,
        y: 2,
        size: 3,
      }),
    ).toEqual({ x: -120, y: -40 });
  });

  it('диорама переводит разницу клеток через изометрию', () => {
    const expectedFrom = isoProject(1.5, 2.5);
    const expectedTo = isoProject(3.5, 2.5);
    const offset = dioramaTokenMotionOffset(spec(), {
      x: 3,
      y: 2,
      size: 1,
    });
    expect(offset.x).toBeCloseTo(expectedFrom.x - expectedTo.x, 8);
    expect(offset.y).toBeCloseTo(expectedFrom.y - expectedTo.y, 8);
  });

  it('источник движения доставляет батч своим подписчикам и уважает отписку', () => {
    const store = createTokenMotionStore();
    const first = vi.fn<(motion: SceneTokenMotion) => void>();
    const second = vi.fn<(motion: SceneTokenMotion) => void>();
    const unsubscribeFirst = store.subscribe(first);
    const unsubscribeSecond = store.subscribe(second);
    const batch: SceneTokenMotion = { tokens: [spec()] };

    store.publish(batch);
    expect(first).toHaveBeenCalledWith(batch);
    expect(second).toHaveBeenCalledWith(batch);

    unsubscribeFirst();
    store.publish({ tokens: [], reset: true });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    unsubscribeSecond();
  });
});
