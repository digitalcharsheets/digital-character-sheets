import { describe, expect, it } from 'vitest';

import {
  displayMotionSnapshot,
  planDisplayTokenMotion,
} from '@/lib/display/motion';
import type { DisplayViewMode } from '@/lib/parties/shared';
import type { SceneTokenSize } from '@/lib/scene';

type DisplayMotionToken = {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly size: SceneTokenSize;
};

type DisplayMotionSnapshot = {
  readonly sceneId: string | null;
  readonly view: DisplayViewMode;
  readonly tokens: readonly DisplayMotionToken[];
};

function token(
  id: string,
  x: number,
  y: number,
  size: SceneTokenSize = 1,
): DisplayMotionToken {
  return { id, x, y, size };
}

function snapshot(
  tokens: DisplayMotionToken[],
  overrides: Partial<DisplayMotionSnapshot> = {},
): DisplayMotionSnapshot {
  return {
    sceneId: 'sc_motion',
    view: 'flat',
    tokens,
    ...overrides,
  };
}

describe('план движения токенов по снимкам ТВ', () => {
  it('первый кадр и ресинк — сброс без движения', () => {
    const previous = snapshot([token('tk_a', 1, 1)]);
    const next = snapshot([token('tk_a', 4, 1)]);
    expect(planDisplayTokenMotion(null, next)).toEqual({
      tokens: [],
      reset: true,
    });
    expect(planDisplayTokenMotion(previous, next, { snapshot: true })).toEqual({
      tokens: [],
      reset: true,
    });
    expect(
      planDisplayTokenMotion(previous, next, { reducedMotion: true }),
    ).toEqual({ tokens: [], reset: true });
  });

  it('смена сцены или вида не переносит токены между кадрами', () => {
    const previous = snapshot([token('tk_a', 1, 1)]);
    const moved = snapshot([token('tk_a', 4, 1)]);
    expect(
      planDisplayTokenMotion(
        previous,
        snapshot([token('tk_a', 4, 1)], { sceneId: 'sc_other' }),
      ),
    ).toEqual({ tokens: [], reset: true });
    expect(
      planDisplayTokenMotion(
        previous,
        snapshot([token('tk_a', 4, 1)], { view: 'skew' }),
      ),
    ).toEqual({ tokens: [], reset: true });
    expect(planDisplayTokenMotion(previous, moved).tokens).toHaveLength(1);
    // Два одинаковых не-плоских вида тоже дают движение, а не сброс.
    expect(
      planDisplayTokenMotion(
        snapshot([token('tk_a', 1, 1)], { view: 'diorama' }),
        snapshot([token('tk_a', 4, 1)], { view: 'diorama' }),
      ).tokens,
    ).toHaveLength(1);
  });

  it('двигает только общие токены, у которых изменились x/y', () => {
    const previous = snapshot([
      token('tk_a', 1, 1),
      token('tk_b', 2, 2),
      token('tk_gone', 3, 3),
    ]);
    const next = snapshot([
      token('tk_a', 4, 1),
      token('tk_b', 2, 2),
      token('tk_new', 6, 6),
    ]);
    const plan = planDisplayTokenMotion(previous, next);
    expect(plan.reset).toBeUndefined();
    expect(plan.tokens).toEqual([
      {
        tokenId: 'tk_a',
        fromX: 1,
        fromY: 1,
        fromSize: 1,
        durationMs: 285,
      },
    ]);
  });

  it('изменение размера без сдвига не запускает переезд', () => {
    const previous = snapshot([token('tk_big', 2, 2, 1)]);
    const next = snapshot([token('tk_big', 2, 2, 3)]);
    expect(planDisplayTokenMotion(previous, next)).toEqual({ tokens: [] });
  });

  it('при одновременном сдвиге и смене размера старт берётся от старого центра', () => {
    const previous = snapshot([token('tk_big', 1, 1, 1)]);
    const next = snapshot([token('tk_big', 5, 1, 3)]);
    const [plan] = planDisplayTokenMotion(previous, next).tokens;
    expect(plan).toMatchObject({
      tokenId: 'tk_big',
      fromX: 1,
      fromY: 1,
      fromSize: 1,
    });
    // old center 1.5, new center 6.5; расстояние 5 клеток → потолок 320 мс.
    expect(plan?.durationMs).toBe(320);
  });

  it('группа с общим сдвигом получает одинаковую длительность', () => {
    const group = ['tk_a', 'tk_b', 'tk_c'].map((id, index) =>
      token(id, index + 1, 1),
    );
    const moved = group.map((item) => token(item.id, item.x + 2, item.y));
    const plan = planDisplayTokenMotion(snapshot(group), snapshot(moved));
    expect(plan.tokens).toHaveLength(3);
    expect(new Set(plan.tokens.map((item) => item.durationMs))).toEqual(
      new Set([250]),
    );
  });

  it('снимок публичной сцены переносит только id/x/y/size', () => {
    const scene = {
      id: 'sc_snapshot',
      name: 'Snapshot',
      grid: { cols: 24, rows: 16, unit: 'ft' as const, size: 5 },
      background: 'stone-dark' as const,
      texture: 'off' as const,
      primitives: [],
      rev: 7,
      tokens: [
        {
          id: 'tk_a',
          kind: 'enemy' as const,
          label: 'A',
          x: 1,
          y: 2,
          size: 1 as const,
          showHp: false,
          opacity: 0.5,
          vitals: [],
        },
      ],
    };
    expect(displayMotionSnapshot(scene, 'diorama')).toEqual({
      sceneId: 'sc_snapshot',
      view: 'diorama',
      tokens: [{ id: 'tk_a', x: 1, y: 2, size: 1 }],
    });
    expect(displayMotionSnapshot(null, 'flat')).toEqual({
      sceneId: null,
      view: 'flat',
      tokens: [],
    });
  });
});
