// @vitest-environment jsdom
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import {
  deferred,
  getServer,
  idle,
  jsonResponse,
  mockApi,
  renderController,
  resetHarness,
  SCENE_A_ID,
  storedDraft,
  UPDATED_AT,
  type ApiHandlers,
  type PatchCall,
} from '@tests/support/scene-editor-harness';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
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
  vi.useRealTimers();
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** PATCH из отложенного ответа: применяет тело к серверу и отвечает сценой. */
function deferredPatch(
  patch: ReturnType<typeof deferred<Response>>,
): (
  sceneId: string,
  context: { body: Record<string, unknown> },
) => Promise<Response> {
  return (sceneId, context) => {
    const saved: SceneRecord = {
      ...getServer().scenes[sceneId],
      ...(context.body as Partial<SceneRecord>),
      rev: getServer().scenes[sceneId].rev + 1,
      updatedAt: UPDATED_AT,
    };
    return patch.promise.then(() => {
      getServer().scenes[sceneId] = saved;
      return jsonResponse({ success: true, scene: saved });
    });
  };
}

// Дедлайн ожидания сохранения (см. SCENE_SAVE_WAIT_TIMEOUT_MS).
const SCENE_SAVE_WAIT_TIMEOUT_MS = 12_000;

describe('сохранение: «Готово» и PATCH в полёте', () => {
  it('«Готово» ждёт идущий PATCH и закрывает редактор только после успеха', async () => {
    const patch = deferred<Response>();
    let patchStarted = false;
    const { patchCalls } = mockApi({
      patch: (sceneId, context) => {
        patchStarted = true;
        return patch.promise.then(() => {
          const saved: SceneRecord = {
            ...getServer().scenes[sceneId],
            ...(context.body as Partial<SceneRecord>),
            rev: getServer().scenes[sceneId].rev + 1,
            updatedAt: UPDATED_AT,
          };
          getServer().scenes[sceneId] = saved;
          return jsonResponse({ success: true, scene: saved });
        });
      },
    });
    const { result } = await renderController();
    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'Edited',
      });
      result.current.setEditorOpen(true);
    });

    let firstSave!: Promise<boolean>;
    act(() => {
      firstSave = result.current.saveNow();
    });
    await waitFor(() => expect(patchStarted).toBe(true));

    let done!: Promise<void>;
    act(() => {
      done = result.current.backToGallery();
    });
    await act(async () => {
      await idle(20);
    });
    // Пока PATCH не завершён, редактор открыт и повторного PATCH нет.
    expect(result.current.editorOpen).toBe(true);
    expect(patchCalls).toHaveLength(1);

    await act(async () => {
      patch.resolve(jsonResponse({ ok: true }));
      await done;
      await firstSave;
      await idle(10);
    });
    expect(result.current.editorOpen).toBe(false);
    expect(result.current.scene?.rev).toBe(2);
    expect(result.current.scene?.name).toBe('Edited');
    expect(patchCalls).toHaveLength(1);
  });

  it('ошибка PATCH в полёте оставляет редактор открытым и показывает тост', async () => {
    const patch = deferred<Response>();
    let patchStarted = false;
    const { patchCalls } = mockApi({
      patch: () => {
        patchStarted = true;
        return patch.promise;
      },
    });
    const { result } = await renderController();
    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'Edited',
      });
      result.current.setEditorOpen(true);
    });
    let firstSave!: Promise<boolean>;
    act(() => {
      firstSave = result.current.saveNow();
    });
    await waitFor(() => expect(patchStarted).toBe(true));

    let done!: Promise<void>;
    act(() => {
      done = result.current.backToGallery();
    });
    await act(async () => {
      patch.resolve(jsonResponse({ success: false }, 500));
      await done;
      await firstSave;
      await idle(10);
    });
    expect(result.current.editorOpen).toBe(true);
    expect(patchCalls).toHaveLength(1);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveError' }),
    );
    expect(result.current.saveController.dirty).toBe(true);
  });

  it('сетевая ошибка PATCH не закрывает редактор и показывает тост', async () => {
    let attempts = 0;
    mockApi({
      patch: () => {
        attempts += 1;
        throw new Error('offline');
      },
    });
    const { result } = await renderController();
    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'Edited',
      });
      result.current.setEditorOpen(true);
    });
    await act(async () => {
      await result.current.backToGallery();
    });
    expect(attempts).toBe(1);
    expect(result.current.editorOpen).toBe(true);
    expect(result.current.saveController.status).toBe('error');
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveError' }),
    );
  });
});

describe('серверная нормализация', () => {
  it('без правок в полёте ответ сервера (trim) становится состоянием и списком', async () => {
    const handlers: ApiHandlers = {};
    mockApi(handlers);
    const { result } = await renderController();
    handlers.patch = (sceneId, context) => {
      const saved: SceneRecord = {
        ...getServer().scenes[sceneId],
        ...(context.body as Partial<SceneRecord>),
        name: String(context.body.name).trim(),
        rev: getServer().scenes[sceneId].rev + 1,
        updatedAt: UPDATED_AT,
      };
      getServer().scenes[sceneId] = saved;
      return jsonResponse({ success: true, scene: saved });
    };

    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: '  Trim me  ',
      });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(result.current.scene?.name).toBe('Trim me');
    expect(result.current.scene?.rev).toBe(2);
    expect(
      result.current.list?.scenes.find((item) => item.id === SCENE_A_ID)?.name,
    ).toBe('Trim me');
    expect(result.current.saveController.dirty).toBe(false);
  });

  it('правки в полёте сохраняются, а rev берётся из ответа сервера', async () => {
    const firstPatch = deferred<Response>();
    let firstCall = true;
    const handlers: ApiHandlers = {};
    const { patchCalls } = mockApi(handlers);
    const savedFrom = (
      sceneId: string,
      call: PatchCall,
      rev: number,
    ): SceneRecord => ({
      ...getServer().scenes[sceneId],
      ...(call.body as Partial<SceneRecord>),
      rev,
      updatedAt: UPDATED_AT,
    });
    handlers.patch = (sceneId, _context, call) => {
      if (firstCall) {
        firstCall = false;
        return firstPatch.promise.then(() => {
          const saved = savedFrom(sceneId, call, 2);
          getServer().scenes[sceneId] = saved;
          return jsonResponse({ success: true, scene: saved });
        });
      }
      const saved = savedFrom(sceneId, call, 3);
      getServer().scenes[sceneId] = saved;
      return jsonResponse({ success: true, scene: saved });
    };
    const { result } = await renderController();

    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'First',
      });
    });
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.saveNow();
    });
    await waitFor(() => expect(patchCalls).toHaveLength(1));

    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'Second' });
    });
    await act(async () => {
      firstPatch.resolve(jsonResponse({ ok: true }));
      await idle(10);
    });
    await act(async () => {
      expect(await saving).toBe(true);
      await idle(10);
    });

    expect(patchCalls).toHaveLength(2);
    expect(patchCalls[1].body.name).toBe('Second');
    expect(patchCalls[1].ifMatch).toBe('"2"');
    expect(result.current.scene?.name).toBe('Second');
    expect(result.current.scene?.rev).toBe(3);
    expect(result.current.saveController.dirty).toBe(false);
  });
});

describe('ожидание сохранения: дедлайн «Готово»', () => {
  it('зависший PATCH: таймаут → тост, черновик, редактор открыт; поздний успех штатный', async () => {
    const patch = deferred<Response>();
    const { patchCalls } = mockApi({ patch: deferredPatch(patch) });
    const { result } = await renderController();
    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'Hung' });
      result.current.setEditorOpen(true);
    });
    vi.useFakeTimers();
    let done!: Promise<void>;
    act(() => {
      done = result.current.backToGallery();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(patchCalls).toHaveLength(1);
    // До дедлайна «Готово» ещё ждёт: редактор открыт, тоста нет.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCENE_SAVE_WAIT_TIMEOUT_MS - 100);
    });
    expect(result.current.editorOpen).toBe(true);
    expect(toastMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    await act(async () => {
      await done;
    });
    expect(result.current.editorOpen).toBe(true);
    expect(result.current.saveController.saving).toBe(true);
    expect(patchCalls).toHaveLength(1);
    expect(storedDraft(SCENE_A_ID)?.name).toBe('Hung');
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveTimeout' }),
    );
    // Поздний успех: PATCH не отменён, сцена/статус обновляются, черновик чист.
    await act(async () => {
      patch.resolve(jsonResponse({ ok: true }));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.saveController.status).toBe('saved');
    expect(result.current.scene?.rev).toBe(2);
    expect(result.current.scene?.name).toBe('Hung');
    expect(result.current.editorOpen).toBe(true);
    expect(storedDraft(SCENE_A_ID)).toBeNull();
    expect(patchCalls).toHaveLength(1);
  });

  it('PATCH уже в полёте: «Готово» ждёт только дедлайн; поздняя ошибка сохраняет черновик', async () => {
    const patch = deferred<Response>();
    const { patchCalls } = mockApi({ patch: () => patch.promise });
    const { result } = await renderController();
    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'While saving' });
      result.current.setEditorOpen(true);
    });
    vi.useFakeTimers();
    let save!: Promise<boolean>;
    act(() => {
      save = result.current.saveNow();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.saveController.saving).toBe(true);
    let done!: Promise<void>;
    act(() => {
      done = result.current.backToGallery();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCENE_SAVE_WAIT_TIMEOUT_MS + 100);
    });
    await act(async () => {
      await done;
    });
    expect(result.current.editorOpen).toBe(true);
    expect(await save).toBe(false);
    expect(patchCalls).toHaveLength(1);
    expect(storedDraft(SCENE_A_ID)?.name).toBe('While saving');
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveTimeout' }),
    );
    await act(async () => {
      patch.resolve(jsonResponse({ success: false }, 500));
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(result.current.editorOpen).toBe(true);
    expect(result.current.saveController.status).toBe('error');
    expect(result.current.saveController.dirty).toBe(true);
    expect(storedDraft(SCENE_A_ID)?.name).toBe('While saving');
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveError' }),
    );
    expect(patchCalls).toHaveLength(1);
  });
});
