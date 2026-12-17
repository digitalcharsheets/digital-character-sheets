// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addPrimitive, makeRect } from '@/lib/scene';

import {
  getServer,
  makeTestScene,
  mockApi,
  renderController,
  resetHarness,
  SCENE_A_ID,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  // Стабильная ссылка: в приложении t меняется только вместе с провайдером
  // языка, а новый t на каждый рендер перезапускал бы loadScene.
  stableT: (key: string) => key,
}));
const toastResult = { toast: toastMock, dismiss: vi.fn() };
const viewportFlags = { isSmallScreen: false, isTabletScreen: false };

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => toastResult,
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => viewportFlags,
}));

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('StrictMode: undo/redo', () => {
  it('одна мутация добавляет один шаг undo, undo/redo не дублируются', async () => {
    mockApi();
    const { result } = await renderController();
    const edited = addPrimitive(
      getServer().scenes[SCENE_A_ID],
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(edited);
    });
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.scene?.primitives).toHaveLength(1);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(0);
    expect(result.current.undo).toHaveLength(0);
    expect(result.current.redo).toHaveLength(1);

    act(() => {
      result.current.redoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.redo).toHaveLength(0);
    expect(result.current.undo).toHaveLength(1);
  });

  it('несколько мутаций подряд ставят по одному шагу каждая', async () => {
    mockApi();
    const { result } = await renderController();
    const base = getServer().scenes[SCENE_A_ID];
    const first = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );
    const second = addPrimitive(
      first,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(first);
    });
    act(() => {
      result.current.mutate(second);
    });
    expect(result.current.undo).toHaveLength(2);
    expect(result.current.scene?.primitives).toHaveLength(2);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.undo).toHaveLength(1);
    expect(result.current.redo).toHaveLength(1);

    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.scene?.primitives).toHaveLength(0);
    expect(result.current.redo).toHaveLength(2);
  });

  it('undo после разрезки/замены примитивов убирает из выделения исчезнувшие id', async () => {
    mockApi();
    const { result } = await renderController();
    const rect = makeRect(
      TEST_SCENE_GRID,
      { x: 2, y: 2 },
      { x: 4, y: 4 },
      'floor',
    )!;
    const withRect = addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      rect,
    );
    act(() => result.current.mutate(withRect));
    // Имитация ножа: прямоугольник заменён двумя новыми частями, они выбраны.
    const cut = {
      ...withRect,
      primitives: [
        { ...rect, id: 'sp_BBBBBBBBBB' },
        { ...rect, id: 'sp_CCCCCCCCCC' },
      ],
    };
    act(() => {
      result.current.mutate(cut);
      result.current.setSelection({
        kind: 'primitive',
        ids: ['sp_BBBBBBBBBB', 'sp_CCCCCCCCCC'],
      });
    });
    act(() => result.current.undoEdit());
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(result.current.selection).toBeNull();
  });

  it('undo сохраняет выделение, если его объекты остались в снимке', async () => {
    mockApi();
    const { result } = await renderController();
    const rect = makeRect(
      TEST_SCENE_GRID,
      { x: 2, y: 2 },
      { x: 4, y: 4 },
      'floor',
    )!;
    const first = addPrimitive(
      makeTestScene({ id: SCENE_A_ID, name: 'A' }),
      rect,
    );
    const second = addPrimitive(
      first,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );
    act(() => {
      result.current.mutate(first);
      result.current.setSelection({ kind: 'primitive', ids: [rect.id] });
    });
    const selected = result.current.selection;
    act(() => result.current.mutate(second));
    act(() => result.current.undoEdit());
    expect(result.current.selection).toBe(selected);
    act(() => result.current.redoEdit());
    expect(result.current.selection).toBe(selected);
  });

  it('после undo и новой правки redo очищается', async () => {
    mockApi();
    const { result } = await renderController();
    const base = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const first = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    );
    const other = addPrimitive(
      base,
      makeRect(TEST_SCENE_GRID, { x: 6, y: 6 }, { x: 8, y: 8 }, 'floor')!,
    );

    act(() => {
      result.current.mutate(first);
    });
    act(() => {
      result.current.undoEdit();
    });
    expect(result.current.redo).toHaveLength(1);
    act(() => {
      result.current.mutate(other);
    });
    expect(result.current.redo).toHaveLength(0);
    expect(result.current.undo).toHaveLength(1);
  });
});
