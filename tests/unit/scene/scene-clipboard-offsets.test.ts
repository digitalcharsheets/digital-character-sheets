// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  computePasteOffset,
  pasteFailureToastKey,
} from '@/components/scene/use-scene-clipboard';
import {
  copySceneSelectionToJson,
  SCENE_CLIPBOARD_KIND,
  SCENE_CLIPBOARD_VERSION,
  type SceneClipboardPasteReason,
  type SceneRecord,
} from '@/lib/scene';

import {
  copyPc,
  emptyTarget,
  installClipboard,
  linkedSource,
  paste,
  removeClipboard,
  useClipboardHarness,
} from '@tests/support/scene-clipboard-harness';
import {
  G5_IDS,
  G5_PRIMITIVES,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';
import { toastMock } from '@tests/support/scene-ui-test';

vi.mock(
  '@/hooks/use-toast',
  async () => (await import('@tests/support/scene-ui-test')).toastModuleMock,
);
vi.mock(
  '@/context/language-context',
  async () =>
    (await import('@tests/support/scene-ui-test')).translationModuleMock,
);

/**
 * Буфер обмена в UI (G5.3), отказы: сдвиг копий внутрь сетки, слишком большая
 * копия, лимит 300 примитивов, пустой/чужой/битый буфер, readOnly и чистые
 * `computePasteOffset`/`pasteFailureToastKey`.
 */

beforeEach(() => {
  toastMock.mockReset();
  removeClipboard();
});

afterEach(() => {
  removeClipboard();
  vi.restoreAllMocks();
});

function copySingleRect(source: SceneRecord, id = 'sp_AAAA000009') {
  installClipboard();
  const { result } = renderHook(() =>
    useClipboardHarness({ initialScene: source, partyId: G5_IDS.party }),
  );
  act(() => {
    result.current.setSelection({ kind: 'primitive', ids: [id] });
  });
  act(() => {
    result.current.copySelection();
  });
  return result;
}

describe('copy/paste: сдвиг, лимиты и ошибки', () => {
  it('копия из большой карты в маленькую сдвигается внутрь сетки без сплющивания', async () => {
    const source = g5LayersScene({
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      primitives: [
        ...G5_PRIMITIVES,
        {
          id: 'sp_AAAA000009',
          kind: 'rect',
          role: 'decor',
          opacity: 1,
          x: 20,
          y: 2,
          w: 2,
          h: 2,
        },
      ],
    });
    const result = copySingleRect(source);
    const target = emptyTarget({
      grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
    });
    act(() => result.current.replaceScene(target));
    await paste(result);
    const pasted = result.current.scene.primitives[0];
    expect(pasted).toMatchObject({ kind: 'rect', x: 6, y: 2, w: 2, h: 2 });
  });

  it('копия шире холста не вставляется: тост лимита, сцена и выделение не меняются', async () => {
    const source = g5LayersScene({
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      primitives: [
        {
          id: 'sp_AAAA000009',
          kind: 'rect',
          role: 'decor',
          opacity: 1,
          x: 2,
          y: 2,
          w: 9,
          h: 2,
        },
      ],
    });
    const result = copySingleRect(source);
    const target = emptyTarget({
      grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
    });
    act(() => {
      result.current.replaceScene(target);
      result.current.setSelection(null);
    });
    await paste(result);
    expect(result.current.scene).toBe(target);
    expect(result.current.selection).toBeNull();
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.actionLimit',
    });
  });

  it('превышение лимита 300 примитивов: тост лимита и атомарный отказ', async () => {
    const clipboard = installClipboard();
    const payload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: Array.from({ length: 300 }, (_, index) => ({
        id: `sp_${String(index).padStart(10, '0')}`,
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 1,
        h: 1,
      })),
      tokens: [],
    };
    clipboard.setText(JSON.stringify(payload));
    const target = emptyTarget({
      primitives: [G5_PRIMITIVES[0]],
    });
    const { result } = renderHook(() =>
      useClipboardHarness({ initialScene: target, partyId: G5_IDS.party }),
    );
    await paste(result);
    expect(result.current.scene).toBe(target);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.actionLimit',
    });
  });

  it('пустой/чужой/битый буфер дают свои тосты и не меняют сцену', async () => {
    const target = emptyTarget();
    const { result } = renderHook(() =>
      useClipboardHarness({ initialScene: target, partyId: G5_IDS.party }),
    );
    await paste(result);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.pasteEmpty',
    });

    installClipboard({ initial: 'just some text' });
    await paste(result);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.pasteInvalid',
    });

    installClipboard({
      initial: JSON.stringify({
        kind: SCENE_CLIPBOARD_KIND,
        version: SCENE_CLIPBOARD_VERSION + 1,
        primitives: [],
        tokens: [],
      }),
    });
    await paste(result);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.pasteUnsupported',
    });

    installClipboard({
      initial: JSON.stringify({
        kind: SCENE_CLIPBOARD_KIND,
        version: SCENE_CLIPBOARD_VERSION,
        primitives: [
          {
            id: 'sp_0000000001',
            kind: 'polygon',
            role: 'floor',
            opacity: 1,
            points: [
              { x: 1, y: 1 },
              { x: 2, y: 2 },
            ],
          },
        ],
        tokens: [],
      }),
    });
    await paste(result);
    expect(toastMock).toHaveBeenLastCalledWith({
      variant: 'destructive',
      title: 'scenes.pasteInvalidPayload',
    });
    expect(result.current.scene).toBe(target);
  });

  it('readOnly и пустое выделение: буфер не трогается', async () => {
    const clipboard = installClipboard({ initial: 'keep me' });
    const { result } = renderHook(() =>
      useClipboardHarness({
        initialScene: g5LayersScene(),
        partyId: G5_IDS.party,
        readOnly: true,
      }),
    );
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [G5_IDS.floor] });
    });
    act(() => result.current.copySelection());
    await paste(result);
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(clipboard.readText).not.toHaveBeenCalled();
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('копия без выделения не перезаписывает буфер и память', async () => {
    const clipboard = installClipboard({ initial: 'previous' });
    const { result } = renderHook(() =>
      useClipboardHarness({
        initialScene: g5LayersScene(),
        partyId: G5_IDS.party,
      }),
    );
    act(() => result.current.copySelection());
    expect(clipboard.writeText).not.toHaveBeenCalled();
    await paste(result);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.pasteInvalid',
    });
  });
});
