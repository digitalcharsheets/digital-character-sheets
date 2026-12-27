// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { saveSceneDraft } from '@/components/scene/scene-draft-storage';
import { useSceneSave } from '@/components/scene/use-scene-save';
import { makeRect, type SceneRecord } from '@/lib/scene';

import {
  deferred,
  getServer,
  idle,
  jsonResponse,
  makeTestScene,
  mockApi,
  overLimitScene,
  PARTY,
  resetHarness,
  SCENE_A_ID,
  storedDraft,
  TEST_SCENE_GRID,
  UPDATED_AT,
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
  const onTimeout = vi.fn();
  const rendered = renderHook(() =>
    useSceneSave({
      partyId: PARTY,
      scene,
      readOnly: false,
      onSaved,
      onConflict,
      onError,
      onTimeout,
      persistDraft: false,
      ...overrides,
    }),
  );
  return { ...rendered, onSaved, onConflict, onError, onTimeout };
}

beforeEach(() => {
  resetHarness();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Дедлайн ожидания сохранения (см. SCENE_SAVE_WAIT_TIMEOUT_MS).
const SCENE_SAVE_WAIT_TIMEOUT_MS = 12_000;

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

describe('useSceneSave: дедлайн ожидания PATCH', () => {
  it('зависший PATCH: saveNow возвращает false по таймауту, onTimeout и черновик; поздний успех штатный', async () => {
    const patch = deferred<Response>();
    const { patchCalls } = mockApi({ patch: () => patch.promise });
    const scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result, onTimeout, onSaved } = saveOptions(scene, {
      persistDraft: true,
    });
    act(() => {
      result.current.markDirty({ ...scene, name: 'Hung' });
    });
    vi.useFakeTimers();
    let pendingSave!: Promise<boolean>;
    act(() => {
      pendingSave = result.current.saveNow();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCENE_SAVE_WAIT_TIMEOUT_MS + 50);
    });
    expect(await pendingSave).toBe(false);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(storedDraft(SCENE_A_ID)?.name).toBe('Hung');
    expect(patchCalls).toHaveLength(1);
    expect(result.current.status).toBe('saving');

    // Поздний ответ: PATCH не отменён, статус/сцена обновляются, черновик чист.
    await act(async () => {
      patch.resolve(
        jsonResponse({
          success: true,
          scene: { ...scene, name: 'Hung', rev: 2, updatedAt: UPDATED_AT },
        }),
      );
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(result.current.status).toBe('saved');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(storedDraft(SCENE_A_ID)).toBeNull();
    expect(patchCalls).toHaveLength(1);
  });

  it('успех до таймаута: saveNow true, onTimeout не вызван, черновик очищен', async () => {
    const patch = deferred<Response>();
    mockApi({ patch: () => patch.promise });
    const scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result, onTimeout } = saveOptions(scene, { persistDraft: true });
    saveSceneDraft(PARTY, { ...scene, name: 'Fast' });
    act(() => {
      result.current.markDirty({ ...scene, name: 'Fast' });
    });
    vi.useFakeTimers();
    let pendingSave!: Promise<boolean>;
    act(() => {
      pendingSave = result.current.saveNow();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    await act(async () => {
      patch.resolve(
        jsonResponse({
          success: true,
          scene: { ...scene, name: 'Fast', rev: 2, updatedAt: UPDATED_AT },
        }),
      );
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(await pendingSave).toBe(true);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(result.current.status).toBe('saved');
    expect(storedDraft(SCENE_A_ID)).toBeNull();
  });

  it('ошибка до таймаута: saveNow false, onTimeout не вызван, статус error', async () => {
    const patch = deferred<Response>();
    const { patchCalls } = mockApi({ patch: () => patch.promise });
    const scene = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const { result, onTimeout, onError } = saveOptions(scene);
    act(() => {
      result.current.markDirty({ ...scene, name: 'Fails' });
    });
    vi.useFakeTimers();
    let pendingSave!: Promise<boolean>;
    act(() => {
      pendingSave = result.current.saveNow();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      patch.resolve(jsonResponse({ success: false }, 500));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(await pendingSave).toBe(false);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('error');
    expect(patchCalls).toHaveLength(1);
  });
});

describe('useSceneSave: safe handover политики', () => {
  it('смена policyKey пересоздаёт контроллер и применяет новое тело PATCH', async () => {
    const { patchCalls } = mockApi();
    const original = makeTestScene({ id: SCENE_A_ID, name: 'A' });
    const onSaved = vi.fn();
    const onConflict = vi.fn();
    const onError = vi.fn();
    type SaveBody = (scene: SceneRecord) => unknown;
    const { result, rerender } = renderHook(
      ({
        policyKey,
        scene,
        saveBody,
      }: {
        policyKey: string;
        scene: SceneRecord;
        saveBody?: SaveBody;
      }) =>
        useSceneSave({
          partyId: PARTY,
          scene,
          readOnly: false,
          policyKey,
          saveBody,
          persistDraft: false,
          autosaveMs: 600_000,
          onSaved,
          onConflict,
          onError,
        }),
      {
        initialProps: {
          policyKey: 'edit',
          scene: original,
          saveBody: undefined as SaveBody | undefined,
        },
      },
    );

    act(() => {
      result.current.markDirty({ ...original, name: 'Edited' });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body).toMatchObject({ name: 'Edited' });

    const serverScene = getServer().scenes[SCENE_A_ID];
    rerender({
      policyKey: 'run',
      scene: serverScene,
      saveBody: (data: SceneRecord) => ({ tokens: data.tokens }),
    });
    act(() => {
      result.current.markDirty({
        ...serverScene,
        name: 'Run must not send the title',
      });
    });
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(2);
    expect(Object.keys(patchCalls[1].body)).toEqual(['tokens']);
    expect(patchCalls[1].body.name).toBeUndefined();
  });
});
