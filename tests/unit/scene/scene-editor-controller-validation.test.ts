// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  addToken,
  makeEllipse,
  makeLabel,
  makeRect,
  makeToken,
  sceneWithinLimits,
  type SceneRecord,
} from '@/lib/scene';

import {
  getServer,
  makeTestScene,
  mockApi,
  overLimitScene,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  TEST_SCENE_GRID,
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

describe('валидация до Save', () => {
  it('overLimits блокирует Ctrl+S-путь, «Готово» и не отправляет PATCH', async () => {
    putScene(overLimitScene());
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    expect(sceneWithinLimits(result.current.scene!)).toBe(false);

    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'Edited' });
      result.current.setEditorOpen(true);
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(patchCalls).toHaveLength(0);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.overLimits',
    });

    await act(async () => {
      await result.current.backToGallery();
    });
    expect(result.current.editorOpen).toBe(true);
    expect(patchCalls).toHaveLength(0);
  });

  it.each([
    ['пустое имя сцены', (scene: SceneRecord) => ({ ...scene, name: '   ' })],
    [
      'пустая подпись токена',
      (scene: SceneRecord) => ({
        ...scene,
        tokens: [
          {
            ...makeToken(scene.grid, { x: 2, y: 2 }, { label: 'Token' }),
            label: '  ',
          },
        ],
      }),
    ],
    [
      'пустой текст метки',
      (scene: SceneRecord) => ({
        ...scene,
        primitives: [
          { ...makeLabel(scene.grid, { x: 2, y: 2 }, 'Text'), text: '' },
        ],
      }),
    ],
  ])('%s: сохранение блокируется до сервера', async (_name, breakScene) => {
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    const broken = breakScene(getServer().scenes[SCENE_A_ID]);
    act(() => {
      result.current.mutate({ ...broken, rev: 1 });
      result.current.setEditorOpen(true);
    });

    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(patchCalls).toHaveLength(0);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.saveEmptyText',
    });

    await act(async () => {
      await result.current.backToGallery();
    });
    expect(result.current.editorOpen).toBe(true);
  });

  it('структурно невалидный документ (координата вне сетки) не уходит на сервер', async () => {
    putScene(
      makeTestScene({
        id: SCENE_A_ID,
        name: 'A',
        grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
        primitives: [
          makeRect(TEST_SCENE_GRID, { x: 20, y: 2 }, { x: 22, y: 4 }, 'floor')!,
        ],
      }),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'Edited' });
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(patchCalls).toHaveLength(0);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.saveInvalid',
    });
  });

  it('legacy-эллипс с четвертными радиусами не блокируется клиентом', async () => {
    const ellipse = {
      ...makeEllipse(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'water')!,
      cx: 3,
      cy: 3,
      rx: 1.8,
      ry: 1.8,
    };
    putScene(
      addPrimitive(makeTestScene({ id: SCENE_A_ID, name: 'A' }), ellipse),
    );
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.mutate({ ...result.current.scene!, name: 'Edited' });
    });
    let saved = false;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(true);
    expect(patchCalls).toHaveLength(1);
    expect(toastMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.saveInvalid' }),
    );
  });

  it('токен с пустой подписью блокирует сохранение', async () => {
    const token = makeToken(
      TEST_SCENE_GRID,
      { x: 4, y: 4 },
      { label: 'T', kind: 'enemy' },
    );
    putScene(addToken(makeTestScene({ id: SCENE_A_ID, name: 'A' }), token));
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.mutate({
        ...result.current.scene!,
        tokens: [{ ...token, label: '' }],
      });
      result.current.setEditorOpen(true);
    });
    let saved = true;
    await act(async () => {
      saved = await result.current.saveNow();
    });
    expect(saved).toBe(false);
    expect(patchCalls).toHaveLength(0);
    await act(async () => {
      await result.current.backToGallery();
    });
    expect(result.current.editorOpen).toBe(true);
  });
});
