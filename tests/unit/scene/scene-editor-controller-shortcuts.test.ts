// @vitest-environment jsdom
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getServer,
  mockApi,
  pressKey,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  sceneWithRect,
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
  viewportFlags.isTabletScreen = false;
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeElement(attribute: string): HTMLDivElement {
  const element = document.createElement('div');
  element.setAttribute(
    attribute,
    attribute === 'data-polygon-active' ? 'true' : '',
  );
  document.body.appendChild(element);
  return element;
}

describe('горячие клавиши', () => {
  it('в галерее Delete не меняет сцену под свёрнутым редактором', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    expect(result.current.editorOpen).toBe(false);
    act(() => {
      pressKey(document.body, { key: 'Delete', code: 'Delete' });
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
  });

  it('в просмотрщике Delete не меняет сцену, а Escape доходит до просмотрщика', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
      result.current.setTool('hand');
    });
    act(() => {
      result.current.openViewer(SCENE_A_ID);
    });
    expect(result.current.viewerId).toBe(SCENE_A_ID);

    act(() => {
      pressKey(document.body, { key: 'Delete', code: 'Delete' });
    });
    expect(result.current.scene?.primitives).toHaveLength(1);

    let viewerEscapes = 0;
    const onViewerKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') viewerEscapes += 1;
    };
    document.addEventListener('keydown', onViewerKey);
    let escape!: KeyboardEvent;
    act(() => {
      escape = pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    document.removeEventListener('keydown', onViewerKey);
    expect(viewerEscapes).toBe(1);
    expect(escape.defaultPrevented).toBe(false);
    expect(result.current.selection).not.toBeNull();
  });

  it('Ctrl+S сохраняет сцену из поля ввода, а не открывает «Сохранить страницу»', async () => {
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
    });
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    let event!: KeyboardEvent;
    act(() => {
      event = pressKey(input, { key: 's', code: 'KeyS', ctrlKey: true });
    });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(patchCalls).toHaveLength(1));
  });

  it('Ctrl+Z в поле ввода не откатывает сцену', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
      result.current.mutate({ ...result.current.scene!, name: 'Changed' });
    });
    expect(result.current.scene?.name).toBe('Changed');
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    act(() => {
      pressKey(input, { key: 'z', code: 'KeyZ', ctrlKey: true });
    });
    expect(result.current.scene?.name).toBe('Changed');
    expect(result.current.undo).toHaveLength(1);
  });

  it('inline-редактор: Ctrl+S и Undo работают, Delete не трогает выделение', async () => {
    putScene(sceneWithRect());
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setEditorOpen(true);
      result.current.mutate({ ...result.current.scene!, name: 'Changed' });
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    fakeElement('data-label-editor');

    act(() => {
      pressKey(document.body, { key: 's', code: 'KeyS', ctrlKey: true });
    });
    await waitFor(() => expect(patchCalls).toHaveLength(1));

    act(() => {
      pressKey(document.body, { key: 'Delete', code: 'Delete' });
    });
    expect(result.current.scene?.primitives).toHaveLength(1);

    act(() => {
      pressKey(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true });
    });
    expect(result.current.scene?.name).toBe('A');
  });

  it('активный контур: Ctrl+S работает, а Escape/Backspace остаются контуру', async () => {
    putScene(sceneWithRect());
    const { patchCalls } = mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    fakeElement('data-polygon-active');

    act(() => {
      pressKey(document.body, { key: 's', code: 'KeyS', ctrlKey: true });
    });
    await waitFor(() => expect(patchCalls).toHaveLength(1));

    let escape!: KeyboardEvent;
    act(() => {
      escape = pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(escape.defaultPrevented).toBe(false);
    expect(result.current.selection).not.toBeNull();

    act(() => {
      pressKey(document.body, { key: 'Backspace', code: 'Backspace' });
    });
    expect(result.current.scene?.primitives).toHaveLength(1);
    expect(getServer().scenes[SCENE_A_ID].primitives).toHaveLength(1);
  });

  it('Ctrl+A выбирает всё, но не перехватывает выделение текста в поле ввода', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
    });
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    act(() => {
      pressKey(input, { key: 'a', code: 'KeyA', ctrlKey: true });
    });
    expect(result.current.selection).toBeNull();

    act(() => {
      pressKey(document.body, { key: 'a', code: 'KeyA', ctrlKey: true });
    });
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [result.current.scene!.primitives[0].id],
    });
  });

  it('Esc в редакторе снимает выделение и не закрывает его, второй Esc закрывает', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
    });
    act(() => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(result.current.selection).toBeNull();
    expect(result.current.editorOpen).toBe(true);
    await act(async () => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    await waitFor(() => expect(result.current.editorOpen).toBe(false));
  });
});

describe('Esc на планшете: приоритет слоёв', () => {
  it('панель → «рука» → редактор', async () => {
    viewportFlags.isTabletScreen = true;
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setTool('hand');
      result.current.openPanel('properties');
    });
    expect(result.current.panelOpen).toBe(true);
    expect(result.current.tool).toBe('hand');

    act(() => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(result.current.panelOpen).toBe(false);
    expect(result.current.tool).toBe('hand');
    expect(result.current.editorOpen).toBe(true);

    act(() => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(result.current.tool).toBe('select');
    expect(result.current.editorOpen).toBe(true);

    await act(async () => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    await waitFor(() => expect(result.current.editorOpen).toBe(false));
  });

  it('открытая панель закрывается раньше снятия выделения', async () => {
    viewportFlags.isTabletScreen = true;
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
      result.current.openPanel('properties');
    });

    act(() => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(result.current.panelOpen).toBe(false);
    expect(result.current.selection).not.toBeNull();
    expect(result.current.editorOpen).toBe(true);

    act(() => {
      pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(result.current.selection).toBeNull();
    expect(result.current.editorOpen).toBe(true);
  });

  it('меню и диалог забирают Esc первыми: выделение, «рука» и редактор не трогаются', async () => {
    putScene(sceneWithRect());
    mockApi();
    const { result } = await renderController();
    const rectId = result.current.scene!.primitives[0].id;
    expect(result.current.scene?.id).toBe(SCENE_A_ID);
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [rectId] });
      result.current.setTool('hand');
    });

    const menu = fakeElement('data-scene-context-menu');
    let menuEsc!: KeyboardEvent;
    act(() => {
      menuEsc = pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(menuEsc.defaultPrevented).toBe(false);
    expect(result.current.selection).not.toBeNull();
    expect(result.current.tool).toBe('hand');
    expect(result.current.editorOpen).toBe(true);
    menu.remove();

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    document.body.appendChild(dialog);
    let dialogEsc!: KeyboardEvent;
    act(() => {
      dialogEsc = pressKey(document.body, { key: 'Escape', code: 'Escape' });
    });
    expect(dialogEsc.defaultPrevented).toBe(false);
    expect(result.current.selection).not.toBeNull();
    expect(result.current.tool).toBe('hand');
    expect(result.current.editorOpen).toBe(true);
    dialog.remove();
  });
});
