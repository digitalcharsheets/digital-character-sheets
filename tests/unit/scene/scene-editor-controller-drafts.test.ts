// @vitest-environment jsdom
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  saveSceneDraft,
  takeSceneDraft,
} from '@/components/scene/scene-draft-storage';

import {
  deferred,
  getServer,
  jsonResponse,
  mockApi,
  renderController,
  resetHarness,
  SCENE_A_ID,
  SCENE_B_ID,
  storedDraft,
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

describe('черновик сцены', () => {
  it('восстановленный черновик считается грязным и сохраняется по «Готово»', async () => {
    const draft = { ...getServer().scenes[SCENE_A_ID], name: 'Draft name' };
    saveSceneDraft('p_AAAAAAAAAA', draft, window.sessionStorage);
    const { patchCalls } = mockApi();
    const { result } = await renderController();

    expect(result.current.scene?.name).toBe('Draft name');
    expect(result.current.saveController.dirty).toBe(true);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.draftRestored' }),
    );

    act(() => {
      result.current.setEditorOpen(true);
    });
    await act(async () => {
      await result.current.backToGallery();
    });
    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0].body.name).toBe('Draft name');
    expect(result.current.editorOpen).toBe(false);
  });

  it('размонтирование во время saving не теряет правки: черновик пишется', async () => {
    const patch = deferred<Response>();
    let patchStarted = false;
    mockApi({
      patch: () => {
        patchStarted = true;
        return patch.promise;
      },
    });
    const { result, unmount } = await renderController();
    act(() => {
      result.current.mutate({
        ...getServer().scenes[SCENE_A_ID],
        name: 'While saving',
      });
    });
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.saveNow();
    });
    await waitFor(() => expect(patchStarted).toBe(true));

    unmount();
    const draft = takeSceneDraft(
      'p_AAAAAAAAAA',
      SCENE_A_ID,
      window.sessionStorage,
    );
    expect(draft?.name).toBe('While saving');

    patch.resolve(
      jsonResponse({
        success: true,
        scene: {
          ...getServer().scenes[SCENE_A_ID],
          name: 'While saving',
          rev: 2,
        },
      }),
    );
    await saving;
  });

  it('смена сцены не теряет грязный черновик прежней и возвращает его', async () => {
    const draft = { ...getServer().scenes[SCENE_A_ID], name: 'Draft A' };
    saveSceneDraft('p_AAAAAAAAAA', draft, window.sessionStorage);
    mockApi();
    const { result } = await renderController();
    expect(result.current.scene?.name).toBe('Draft A');
    expect(result.current.saveController.dirty).toBe(true);

    act(() => {
      result.current.openViewer(SCENE_B_ID);
    });
    await waitFor(() => expect(result.current.scene?.id).toBe(SCENE_B_ID));
    expect(storedDraft(SCENE_A_ID)).toMatchObject({ name: 'Draft A' });

    act(() => {
      result.current.openViewer(SCENE_A_ID);
    });
    await waitFor(() => expect(result.current.scene?.name).toBe('Draft A'));
    expect(result.current.saveController.dirty).toBe(true);
  });
});
