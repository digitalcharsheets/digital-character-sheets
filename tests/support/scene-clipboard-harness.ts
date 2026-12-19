import { useCallback, useRef, useState } from 'react';

import { act } from '@testing-library/react';
import { vi } from 'vitest';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { useSceneClipboard } from '@/components/scene/use-scene-clipboard';
import type { SceneRecord } from '@/lib/scene';

import { G5_IDS, G5_TOKENS, g5LayersScene } from './scene-g5-fixtures';

/**
 * ─── LANDMARK: SCENE CLIPBOARD TEST HARNESS ───────────────────────────────
 * Обвязка jsdom-тестов буфера обмена (G5.3): хук `useSceneClipboard` с
 * управляемой сценой/выделением, подмена `navigator.clipboard`, сцена-источник
 * со связанным PC-токеном и пустая сцена назначения. Тесты разнесены на
 * «свой стол/буфер» и «сдвиг/лимиты/ошибки», чтобы каждый файл был ≤ 400 строк.
 */
export const OTHER_PARTY = 'p_BBBB000001';

export function linkedSource(): SceneRecord {
  return g5LayersScene({
    tokens: G5_TOKENS.map((token) =>
      token.id === G5_IDS.pcToken
        ? { ...token, memberId: 'm_AAAA000001', characterId: 'char_a' }
        : token,
    ),
  });
}

export function emptyTarget(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return g5LayersScene({
    id: 'sc_AAAA000002',
    name: 'Target',
    primitives: [],
    tokens: [],
    ...overrides,
  });
}

export function useClipboardHarness({
  initialScene,
  partyId,
  readOnly = false,
}: {
  initialScene: SceneRecord;
  partyId: string;
  readOnly?: boolean;
}) {
  const [scene, setScene] = useState<SceneRecord>(initialScene);
  const [selection, setSelection] = useState<SceneSelection>(null);
  const sceneRef = useRef<SceneRecord | null>(initialScene);
  const mutate = useCallback((next: SceneRecord) => {
    sceneRef.current = next;
    setScene(next);
  }, []);
  const replaceScene = useCallback((next: SceneRecord) => {
    sceneRef.current = next;
    setScene(next);
  }, []);
  const { copySelection, pasteClipboard } = useSceneClipboard({
    partyId,
    sceneRef,
    selection,
    readOnly,
    mutate,
    setSelection,
  });
  return {
    scene,
    selection,
    setSelection,
    replaceScene,
    copySelection,
    pasteClipboard,
  };
}

export interface ClipboardMock {
  written: () => string;
  setText: (value: string) => void;
  writeText: ReturnType<typeof vi.fn>;
  readText: ReturnType<typeof vi.fn>;
}

export function removeClipboard(): void {
  Reflect.deleteProperty(navigator, 'clipboard');
}

export function installClipboard(
  options: { initial?: string; writeError?: boolean; readError?: boolean } = {},
): ClipboardMock {
  let text = options.initial ?? '';
  const writeText = vi.fn(async (value: string) => {
    if (options.writeError) throw new Error('write denied');
    text = value;
  });
  const readText = vi.fn(async () => {
    if (options.readError) throw new Error('read denied');
    return text;
  });
  removeClipboard();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText, readText },
    configurable: true,
  });
  return {
    written: () => text,
    setText: (value: string) => {
      text = value;
    },
    writeText,
    readText,
  };
}

export async function copyPc(result: {
  current: ReturnType<typeof useClipboardHarness>;
}) {
  act(() => {
    result.current.setSelection({ kind: 'token', id: G5_IDS.pcToken });
  });
  act(() => {
    result.current.copySelection();
  });
}

export async function paste(result: {
  current: ReturnType<typeof useClipboardHarness>;
}) {
  await act(async () => {
    await result.current.pasteClipboard();
  });
}
