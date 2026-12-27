// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deferred,
  getServer,
  idle,
  jsonResponse,
  makeTestScene,
  mockApi,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  SCENE_B_ID,
  type Deferred,
} from '@tests/support/scene-editor-harness';

const mockToast = vi.hoisted(() => {
  const toast = vi.fn();
  return { toast, result: { toast, dismiss: vi.fn() } };
});
const toastMock = mockToast.toast;

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => mockToast.result,
}));

/**
 * ─── LANDMARK: ACTIVE SCENE SWITCH RACES ──────────────────────────────────
 * Desired-state переключения активной сцены: пока PUT в полёте, новые клики
 * меняют только желаемую сцену; последний выбор выигрывает, промежуточные
 * цели не отправляются, устаревшие ответы/ошибки не перетирают подсветку,
 * `scenesRev` берётся из актуального ответа, ошибка откатывает к
 * подтверждённой сцене.
 */

const SCENE_C_ID = 'sc_CCCCCCCCCC';

type Controller = Awaited<ReturnType<typeof renderController>>;

/** In-memory сервер с отложенными ответами `PUT /active-scene`. */
async function setupActive() {
  const pending: Deferred<Response>[] = [];
  const { activeCalls } = mockApi({
    active: () => {
      const request = deferred<Response>();
      pending.push(request);
      return request.promise;
    },
  });
  const controller = await renderController();
  return { ...controller, pending, activeCalls };
}

function click(result: Controller['result'], sceneId: string): void {
  act(() => {
    result.current.showActive(sceneId);
  });
}

function targets(
  calls: Array<{ sceneId: string; body: Record<string, unknown> }>,
): string[] {
  return calls.map((call) => call.sceneId);
}

/** Подсветка и ревизия, которые видит пользователь. */
function screen(result: Controller['result']) {
  const list = result.current.list;
  return { active: list?.activeSceneId ?? null, rev: list?.scenesRev ?? null };
}

async function settle(): Promise<void> {
  await act(async () => {
    await idle(10);
  });
}

function answer(
  request: Deferred<Response>,
  sceneId: string | null,
  scenesRev: number,
): Promise<void> {
  return act(async () => {
    request.resolve(
      jsonResponse({ success: true, activeSceneId: sceneId, scenesRev }),
    );
    await idle(10);
  });
}

function fail(request: Deferred<Response>, status = 500): Promise<void> {
  return act(async () => {
    request.resolve(jsonResponse({ success: false }, status));
    await idle(10);
  });
}

function expectSaveErrorToast(): void {
  expect(toastMock).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'scenes.saveError' }),
  );
}

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
  putScene(makeTestScene({ id: SCENE_C_ID, name: 'C' }));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('активная сцена: desired-state и гонки', () => {
  it('ответ устаревшего запроса не перетирает новый выбор, затем уходит последний', async () => {
    getServer().activeSceneId = SCENE_C_ID;
    const { result, pending, activeCalls } = await setupActive();
    expect(screen(result).active).toBe(SCENE_C_ID);

    click(result, SCENE_A_ID);
    // Оптимистично: подсветка меняется до ответа сервера.
    expect(screen(result)).toEqual({ active: SCENE_A_ID, rev: 1 });
    await settle();
    expect(targets(activeCalls)).toEqual([SCENE_A_ID]);
    expect(activeCalls[0].body).toEqual({ sceneId: SCENE_A_ID });

    // Второй клик, пока первый PUT в полёте: второй запрос не уходит.
    click(result, SCENE_B_ID);
    expect(screen(result).active).toBe(SCENE_B_ID);
    await settle();
    expect(targets(activeCalls)).toEqual([SCENE_A_ID]);

    // Ответ A пришёл, когда выбран B: подсветку B не трогаем, rev — из A.
    await answer(pending[0], SCENE_A_ID, 5);
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 5 });
    expect(targets(activeCalls)).toEqual([SCENE_A_ID, SCENE_B_ID]);

    await answer(pending[1], SCENE_B_ID, 6);
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 6 });
    expect(targets(activeCalls)).toEqual([SCENE_A_ID, SCENE_B_ID]);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('coalescing: промежуточный выбор не отправляется, побеждает последний', async () => {
    const { result, pending, activeCalls } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    expect(targets(activeCalls)).toEqual([SCENE_B_ID]);

    // B уже в полёте: C — промежуточная цель; возврат на B отменяет её.
    click(result, SCENE_C_ID);
    click(result, SCENE_B_ID);
    expect(screen(result).active).toBe(SCENE_B_ID);
    await settle();
    expect(targets(activeCalls)).toEqual([SCENE_B_ID]);

    await answer(pending[0], SCENE_B_ID, 7);
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 7 });
    expect(targets(activeCalls)).toEqual([SCENE_B_ID]);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('ошибка актуального запроса откатывает к подтверждённой сцене и показывает тост', async () => {
    const { result, pending, activeCalls } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    expect(screen(result).active).toBe(SCENE_B_ID);

    await fail(pending[0]);
    expect(screen(result)).toEqual({ active: SCENE_A_ID, rev: 1 });
    expect(toastMock).toHaveBeenCalledTimes(1);
    expectSaveErrorToast();

    // Повторный клик после отката снова отправляет запрос.
    click(result, SCENE_B_ID);
    await settle();
    expect(targets(activeCalls)).toEqual([SCENE_B_ID, SCENE_B_ID]);
    await answer(pending[1], SCENE_B_ID, 8);
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 8 });
  });

  it('ошибка устаревшего запроса игнорируется: без отката и тоста, уходит новый выбор', async () => {
    const { result, pending, activeCalls } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    click(result, SCENE_C_ID);
    await settle();

    await fail(pending[0]);
    // Ошибка B устарела: подсветка C осталась, тоста нет, ушёл запрос C.
    expect(screen(result)).toEqual({ active: SCENE_C_ID, rev: 1 });
    expect(toastMock).not.toHaveBeenCalled();
    expect(targets(activeCalls)).toEqual([SCENE_B_ID, SCENE_C_ID]);

    await answer(pending[1], SCENE_C_ID, 9);
    expect(screen(result)).toEqual({ active: SCENE_C_ID, rev: 9 });
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('откат после ошибки идёт к последней подтверждённой сцене, а не к прежней', async () => {
    const { result, pending, activeCalls } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    await answer(pending[0], SCENE_B_ID, 4);
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 4 });

    click(result, SCENE_C_ID);
    await settle();
    await fail(pending[1], 503);
    // B уже подтверждена сервером: откат именно к ней, rev не теряется.
    expect(screen(result)).toEqual({ active: SCENE_B_ID, rev: 4 });
    expectSaveErrorToast();
    expect(targets(activeCalls)).toEqual([SCENE_B_ID, SCENE_C_ID]);
  });

  it('возврат к подтверждённой сцене во время запроса: ошибка не шлёт лишний PUT', async () => {
    const { result, pending, activeCalls } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    click(result, SCENE_A_ID);
    expect(screen(result).active).toBe(SCENE_A_ID);

    await fail(pending[0]);
    expect(screen(result)).toEqual({ active: SCENE_A_ID, rev: 1 });
    expect(targets(activeCalls)).toEqual([SCENE_B_ID]);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('повторный клик по той же сцене не шлёт дубль PUT', async () => {
    const { result, pending, activeCalls } = await setupActive();
    // Клик по уже активной сцене — no-op.
    click(result, SCENE_A_ID);
    await settle();
    expect(activeCalls).toHaveLength(0);

    click(result, SCENE_B_ID);
    await settle();
    click(result, SCENE_B_ID);
    await settle();
    expect(activeCalls).toHaveLength(1);

    await answer(pending[0], SCENE_B_ID, 2);
    click(result, SCENE_B_ID);
    await settle();
    expect(activeCalls).toHaveLength(1);
    expect(screen(result).active).toBe(SCENE_B_ID);
  });

  it('сервер вернул другую активную сцену: берём activeSceneId и scenesRev ответа', async () => {
    const { result, pending } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    await answer(pending[0], SCENE_C_ID, 12);
    expect(screen(result)).toEqual({ active: SCENE_C_ID, rev: 12 });
  });

  it('showActive сообщает результат цели: успех true, вытеснение false', async () => {
    const { result, pending } = await setupActive();
    let superseded: boolean | undefined;
    let current: boolean | undefined;
    act(() => {
      void result.current.showActive(SCENE_B_ID).then((ok) => {
        superseded = ok;
      });
    });
    await settle();
    act(() => {
      void result.current.showActive(SCENE_C_ID).then((ok) => {
        current = ok;
      });
    });
    await settle();
    await vi.waitFor(() => expect(superseded).toBe(false));

    // B ещё в полёте, но C уже вытеснила его: после ответа B уходит C.
    await answer(pending[0], SCENE_B_ID, 10);
    expect(current).toBeUndefined();
    await answer(pending[1], SCENE_C_ID, 11);
    await vi.waitFor(() => expect(current).toBe(true));
  });

  it('размонтирование во время запроса: поздний ответ не шлёт новый PUT и не тостит', async () => {
    const { result, pending, activeCalls, unmount } = await setupActive();
    click(result, SCENE_B_ID);
    await settle();
    click(result, SCENE_C_ID);
    await settle();
    unmount();

    await answer(pending[0], SCENE_B_ID, 3);
    // Поздний ответ B не должен досылать C после размонтирования.
    expect(targets(activeCalls)).toEqual([SCENE_B_ID]);
    expect(toastMock).not.toHaveBeenCalled();
  });
});
