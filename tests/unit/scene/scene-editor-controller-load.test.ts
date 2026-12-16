// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deferred,
  getServer,
  idle,
  jsonResponse,
  mockApi,
  renderController,
  resetHarness,
  SCENE_A_ID,
  SCENE_B_ID,
  type ApiHandlers,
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
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('loadScene: гонки и ошибки', () => {
  it('устаревший ответ не перезаписывает сцену, выбранную последней', async () => {
    const handlers: ApiHandlers = {};
    mockApi(handlers);
    const { result } = await renderController();

    const slowB = deferred<Response>();
    const slowA = deferred<Response>();
    let startedB = false;
    let startedA = false;
    handlers.getScene = {
      [SCENE_B_ID]: () => {
        startedB = true;
        return slowB.promise;
      },
      [SCENE_A_ID]: () => {
        startedA = true;
        return slowA.promise;
      },
    };

    act(() => {
      result.current.setSelectedId(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(startedB).toBe(true));
    act(() => {
      result.current.setSelectedId(SCENE_A_ID);
    });
    await vi.waitFor(() => expect(startedA).toBe(true));

    await act(async () => {
      slowA.resolve(
        jsonResponse({ success: true, scene: getServer().scenes[SCENE_A_ID] }),
      );
      await idle();
    });
    expect(result.current.scene?.id).toBe(SCENE_A_ID);

    // Поздний ответ B не должен откатить экран на B.
    await act(async () => {
      slowB.resolve(
        jsonResponse({ success: true, scene: getServer().scenes[SCENE_B_ID] }),
      );
      await idle();
    });
    expect(result.current.scene?.id).toBe(SCENE_A_ID);
    expect(result.current.sceneLoading).toBe(false);
  });

  it('ошибка загрузки новой сцены не оставляет старый канвас', async () => {
    const handlers: ApiHandlers = {};
    mockApi(handlers);
    const { result } = await renderController();
    handlers.getScene = {
      [SCENE_B_ID]: () => jsonResponse({ success: false }, 500),
    };

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await vi.waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'scenes.loadError' }),
      ),
    );
    expect(result.current.scene).toBeNull();
    expect(result.current.selectedId).toBe(SCENE_B_ID);
    expect(result.current.viewerId).toBe(SCENE_B_ID);
  });

  it('после ошибки загрузки повторный openViewer того же id запускает загрузку', async () => {
    const handlers: ApiHandlers = {};
    mockApi(handlers);
    const { result } = await renderController();
    const firstResponse = deferred<Response>();
    let attempts = 0;
    handlers.getScene = {
      [SCENE_B_ID]: () => {
        attempts += 1;
        return attempts === 1
          ? firstResponse.promise
          : jsonResponse({
              success: true,
              scene: getServer().scenes[SCENE_B_ID],
            });
      },
    };

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(attempts).toBe(1));
    // Ждём, пока первый запрос завершится ошибкой и состояние зафиксируется:
    // только тогда повторный клик — это действительно retry той же сцены.
    await act(async () => {
      firstResponse.resolve(jsonResponse({ success: false }, 500));
      await idle();
    });
    await vi.waitFor(() => expect(result.current.selectedId).toBe(SCENE_B_ID));
    await vi.waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'scenes.loadError' }),
      ),
    );
    expect(result.current.scene).toBeNull();
    expect(attempts).toBe(1);

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    expect(attempts).toBe(2);
  });
});
