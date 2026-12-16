// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSceneSave } from '@/components/scene/use-scene-save';
import { makeRect } from '@/lib/scene';

import {
  getServer,
  idle,
  makeTestScene,
  mockApi,
  overLimitScene,
  PARTY,
  resetHarness,
  SCENE_A_ID,
  storedDraft,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';

/**
 * Хук сохранения напрямую: автосейв с pre-save guard, поведение GM-RUN с
 * кастомным `saveBody` (проверяются только лимиты) и сетевые ошибки.
 */

function saveOptions(
  scene = makeTestScene({ id: SCENE_A_ID, name: 'A' }),
  overrides: Partial<Parameters<typeof useSceneSave>[0]> = {},
) {
  const onSaved = vi.fn();
  const onConflict = vi.fn();
  const onError = vi.fn();
  const rendered = renderHook(() =>
    useSceneSave({
      partyId: PARTY,
      scene,
      readOnly: false,
      onSaved,
      onConflict,
      onError,
      persistDraft: false,
      ...overrides,
    }),
  );
  return { ...rendered, onSaved, onConflict, onError };
}

beforeEach(() => {
  resetHarness();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useSceneSave: pre-save guard', () => {
  it('GM-RUN с кастомным saveBody не блокируется пустым именем и шлёт только своё тело', async () => {
    const { patchCalls } = mockApi();
    const scene = {
      ...makeTestScene({ id: SCENE_A_ID, name: '   ' }),
      tokens: [],
    };
    const { result, onError } = saveOptions(scene, {
      saveBody: (data) => ({ tokens: data.tokens }),
    });
    act(() => {
      result.current.markDirty({ ...scene, name: '   ' });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(1);
    expect(Object.keys(patchCalls[0].body)).toEqual(['tokens']);
    expect(onError).not.toHaveBeenCalled();
  });

  it('GM-RUN: overLimits по-прежнему блокирует сохранение', async () => {
    const { patchCalls } = mockApi();
    const over = overLimitScene();
    const { result, onError } = saveOptions(over, {
      saveBody: (data) => ({ tokens: data.tokens }),
    });
    act(() => {
      result.current.markDirty(over);
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(patchCalls).toHaveLength(0);
    expect(onError).toHaveBeenCalledWith({ reason: 'over_limits' });
  });

  it('forceSave после конфликта тоже не отправляет невалидный документ', async () => {
    const { patchCalls } = mockApi();
    const over = overLimitScene();
    const { result, onError } = saveOptions(over);
    act(() => {
      result.current.markDirty(over);
    });
    act(() => {
      result.current.forceSave(1);
    });
    await act(async () => {
      await idle(10);
    });
    expect(patchCalls).toHaveLength(0);
    expect(onError).toHaveBeenCalledWith({ reason: 'over_limits' });
  });

  it('автосейв не отправляет overLimits, а после исправления сохраняет', async () => {
    const { patchCalls } = mockApi();
    const valid = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result } = saveOptions(valid, { autosaveMs: 5 });
    act(() => {
      result.current.markDirty(overLimitScene());
    });
    await act(async () => {
      await idle(30);
    });
    expect(patchCalls).toHaveLength(0);

    act(() => {
      result.current.markDirty({
        ...valid,
        primitives: [
          makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
        ],
      });
    });
    await vi.waitFor(() => expect(patchCalls).toHaveLength(1), {
      timeout: 1000,
    });
    expect(getServer().scenes[SCENE_A_ID].primitives).toHaveLength(1);
  });

  it('сетевая ошибка PATCH даёт onError и статус error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result, onError } = saveOptions(scene);
    act(() => {
      result.current.markDirty({ ...scene, name: 'Edited' });
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(onError).toHaveBeenCalled();
    expect(result.current.status).toBe('error');
    expect(result.current.dirty).toBe(true);
  });

  it('размонтирование с несохранёнными правками пишет черновик', async () => {
    const scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result, unmount } = saveOptions(scene, { persistDraft: true });
    act(() => {
      result.current.markDirty({ ...scene, name: 'Draft on unmount' });
    });
    unmount();
    expect(storedDraft(SCENE_A_ID)?.name).toBe('Draft on unmount');
  });
});
