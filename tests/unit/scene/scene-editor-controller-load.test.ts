// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
} from '@/components/scene/scene-editor-types';
import {
  readStoredSceneView,
  writeStoredSceneView,
} from '@/components/scene/scene-view-storage';

import {
  deferred,
  getServer,
  idle,
  jsonResponse,
  mockApi,
  PARTY,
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

const OTHER_PARTY = 'p_BBBBBBBBBB';

function viewKey(partyId: string, sceneId: string): string {
  return `dcs:scene-view:${partyId}:${sceneId}`;
}

describe('камера сцен: localStorage', () => {
  it('восстанавливает сохранённый вид при загрузке сцены и не затирает его дефолтом', async () => {
    mockApi();
    const saved = { zoom: 2, panX: 120, panY: -40 };
    writeStoredSceneView(window.localStorage, PARTY, SCENE_A_ID, saved);

    const { result } = await renderController();
    await act(async () => {
      await idle();
    });

    expect(result.current.view).toEqual(saved);
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)).toEqual(
      saved,
    );
  });

  it('битая запись не мешает загрузке: открывается вид по умолчанию', async () => {
    mockApi();
    window.localStorage.setItem(viewKey(PARTY, SCENE_A_ID), '{не json');

    const { result } = await renderController();

    expect(result.current.scene?.id).toBe(SCENE_A_ID);
    expect(result.current.view).toEqual(SCENE_VIEW_DEFAULT);
    expect(window.localStorage.getItem(viewKey(PARTY, SCENE_A_ID))).toBe(
      '{не json',
    );
  });

  it('сохранённый zoom вне диапазона поджимается', async () => {
    mockApi();
    window.localStorage.setItem(
      viewKey(PARTY, SCENE_A_ID),
      JSON.stringify({ zoom: 99, panX: 12, panY: -8 }),
    );

    const { result } = await renderController();

    expect(result.current.view).toEqual({
      zoom: SCENE_ZOOM_MAX,
      panX: 12,
      panY: -8,
    });
  });

  it('сохраняет камеру при applyView, зуме и явном «вписать»', async () => {
    mockApi();
    const { result } = await renderController();

    act(() => {
      result.current.applyView({ zoom: 1.5, panX: 30, panY: -12 });
    });
    expect(result.current.view).toEqual({ zoom: 1.5, panX: 30, panY: -12 });
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)).toEqual(
      { zoom: 1.5, panX: 30, panY: -12 },
    );

    act(() => {
      result.current.zoomBy(2);
    });
    expect(result.current.view.zoom).toBe(3);
    expect(
      readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)?.zoom,
    ).toBe(3);

    act(() => {
      result.current.zoomBy(10);
    });
    expect(result.current.view.zoom).toBe(SCENE_ZOOM_MAX);
    expect(
      readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)?.zoom,
    ).toBe(SCENE_ZOOM_MAX);

    act(() => {
      result.current.applyView(SCENE_VIEW_DEFAULT);
    });
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)).toEqual(
      SCENE_VIEW_DEFAULT,
    );
  });

  it('хранит камеру отдельно для каждой сцены и стола, переключая сцены', async () => {
    mockApi();
    writeStoredSceneView(window.localStorage, PARTY, SCENE_A_ID, {
      zoom: 1.25,
      panX: 11,
      panY: 12,
    });
    writeStoredSceneView(window.localStorage, PARTY, SCENE_B_ID, {
      zoom: 2,
      panX: -20,
      panY: 5,
    });
    writeStoredSceneView(window.localStorage, OTHER_PARTY, SCENE_A_ID, {
      zoom: 3,
      panX: 40,
      panY: 40,
    });

    const { result } = await renderController();
    expect(result.current.view).toEqual({ zoom: 1.25, panX: 11, panY: 12 });

    act(() => {
      result.current.applyView({ zoom: 1.75, panX: 7, panY: 8 });
    });
    act(() => {
      result.current.setSelectedId(SCENE_B_ID);
    });
    await vi.waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    expect(result.current.view).toEqual({ zoom: 2, panX: -20, panY: 5 });

    act(() => {
      result.current.applyView({ zoom: 2.5, panX: 1, panY: 2 });
    });
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)).toEqual(
      { zoom: 1.75, panX: 7, panY: 8 },
    );
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_B_ID)).toEqual(
      { zoom: 2.5, panX: 1, panY: 2 },
    );
    expect(
      readStoredSceneView(window.localStorage, OTHER_PARTY, SCENE_A_ID),
    ).toEqual({ zoom: 3, panX: 40, panY: 40 });

    act(() => {
      result.current.setSelectedId(SCENE_A_ID);
    });
    await vi.waitFor(() => expect(result.current.scene?.id).toBe(SCENE_A_ID));
    expect(result.current.view).toEqual({ zoom: 1.75, panX: 7, panY: 8 });
  });

  it('камера переживает перезаход в раздел (перемонтирование контроллера)', async () => {
    mockApi();
    const first = await renderController();
    act(() => {
      first.result.current.applyView({ zoom: 1.6, panX: 45, panY: -30 });
    });
    first.unmount();

    const second = await renderController();

    expect(second.result.current.scene?.id).toBe(SCENE_A_ID);
    expect(second.result.current.view).toEqual({
      zoom: 1.6,
      panX: 45,
      panY: -30,
    });
  });

  it('удаление сцены очищает её камеру, не трогая чужие', async () => {
    mockApi();
    writeStoredSceneView(window.localStorage, PARTY, SCENE_A_ID, {
      zoom: 1.5,
      panX: 1,
      panY: 2,
    });
    writeStoredSceneView(window.localStorage, PARTY, SCENE_B_ID, {
      zoom: 2,
      panX: 3,
      panY: 4,
    });

    const { result } = await renderController();
    await act(async () => {
      await result.current.deleteScene(SCENE_B_ID);
    });

    expect(getServer().scenes[SCENE_B_ID]).toBeUndefined();
    expect(
      readStoredSceneView(window.localStorage, PARTY, SCENE_B_ID),
    ).toBeNull();
    expect(readStoredSceneView(window.localStorage, PARTY, SCENE_A_ID)).toEqual(
      { zoom: 1.5, panX: 1, panY: 2 },
    );
    expect(
      result.current.list?.scenes.some((scene) => scene.id === SCENE_B_ID),
    ).toBe(false);
  });
});
