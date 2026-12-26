// @vitest-environment jsdom
import { createElement, useEffect } from 'react';

import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDisplaySceneMotion } from '@/components/display/use-display-motion';
import type { DisplaySceneView, DisplayViewMode } from '@/lib/parties/shared';
import type { SceneTokenMotion, TokenMotionStore } from '@/lib/scene';

const SCENE_ID = 'sc_motion';

function scene(
  tokens: Array<{ id: string; x: number; y: number; size?: 1 | 2 | 3 }>,
  id = SCENE_ID,
): DisplaySceneView {
  return {
    id,
    name: 'Motion',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    rev: 1,
    tokens: tokens.map((token) => ({
      id: token.id,
      kind: 'enemy',
      label: token.id,
      x: token.x,
      y: token.y,
      size: token.size ?? 1,
      showHp: false,
    })),
  };
}

function Probe({
  value,
  view,
  snapshot,
  onStore,
}: {
  value: DisplaySceneView | null;
  view: DisplayViewMode;
  snapshot: boolean;
  onStore: (store: TokenMotionStore) => void;
}) {
  const store = useDisplaySceneMotion(value, view, snapshot);
  useEffect(() => {
    onStore(store);
  }, [onStore, store]);
  return null;
}

function mount(
  value: DisplaySceneView | null,
  view: DisplayViewMode = 'flat',
  snapshot = false,
) {
  let currentStore: TokenMotionStore | null = null;
  const onStore = (store: TokenMotionStore) => {
    currentStore = store;
  };
  const rendered = render(
    createElement(Probe, { value, view, snapshot, onStore }),
  );
  const store = currentStore as TokenMotionStore | null;
  if (!store) throw new Error('store не создан');
  const batches: SceneTokenMotion[] = [];
  const unsubscribe = store.subscribe((motion) => batches.push(motion));
  return {
    rendered,
    store,
    batches,
    unsubscribe,
    rerender: (
      next: DisplaySceneView | null,
      nextView: DisplayViewMode = 'flat',
      nextSnapshot = false,
    ) =>
      rendered.rerender(
        createElement(Probe, {
          value: next,
          view: nextView,
          snapshot: nextSnapshot,
          onStore,
        }),
      ),
  };
}

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'matchMedia');
  vi.restoreAllMocks();
});

describe('хук движения публичного экрана', () => {
  it('первый кадр не публикует движение, новый payload — публикует', () => {
    const { batches, rerender } = mount(scene([{ id: 'tk_a', x: 1, y: 1 }]));
    expect(batches).toEqual([]);

    rerender(scene([{ id: 'tk_a', x: 4, y: 1 }]));
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual({
      tokens: [
        {
          tokenId: 'tk_a',
          fromX: 1,
          fromY: 1,
          fromSize: 1,
          durationMs: 285,
        },
      ],
    });
  });

  it('снапшот-опрос и смена вида дают сброс, а не переезд', () => {
    const { batches, rerender } = mount(scene([{ id: 'tk_a', x: 1, y: 1 }]));
    rerender(scene([{ id: 'tk_a', x: 4, y: 1 }]), 'flat', true);
    expect(batches.at(-1)).toEqual({ tokens: [], reset: true });

    rerender(scene([{ id: 'tk_a', x: 4, y: 1 }]), 'skew', false);
    expect(batches.at(-1)).toEqual({ tokens: [], reset: true });
  });

  it('исчезнувший из payload токен движения не получает', () => {
    const { batches, rerender } = mount(
      scene([
        { id: 'tk_a', x: 1, y: 1 },
        { id: 'tk_b', x: 2, y: 2 },
      ]),
    );
    rerender(scene([{ id: 'tk_a', x: 4, y: 1 }]));
    expect(batches.at(-1)).toEqual({
      tokens: [
        {
          tokenId: 'tk_a',
          fromX: 1,
          fromY: 1,
          fromSize: 1,
          durationMs: 285,
        },
      ],
    });
  });

  it('reduced-motion не публикует переезд', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    const { batches, rerender } = mount(scene([{ id: 'tk_a', x: 1, y: 1 }]));
    rerender(scene([{ id: 'tk_a', x: 4, y: 1 }]));
    expect(batches.at(-1)).toEqual({ tokens: [], reset: true });
  });
});
