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
} from '@/lib/scene';

import {
  copyPc,
  emptyTarget,
  installClipboard,
  linkedSource,
  OTHER_PARTY,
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
 * Буфер обмена в UI (G5.3): системный JSON + in-memory запас, «свой стол» по
 * запомненной паре (последний снимок + partyId), снятие привязок у чужого/
 * неизвестного стола, вставка одной мутацией и выделение копий. Сдвиг,
 * лимиты, ошибки и разбор причин — в `scene-clipboard-limits.test.ts`.
 */

beforeEach(() => {
  toastMock.mockReset();
  removeClipboard();
});

afterEach(() => {
  removeClipboard();
  vi.restoreAllMocks();
});

async function copyLinkedVia(options: {
  readError?: boolean;
  writeError?: boolean;
}) {
  installClipboard(options);
  const { result } = renderHook(() =>
    useClipboardHarness({
      initialScene: linkedSource(),
      partyId: G5_IDS.party,
    }),
  );
  await copyPc(result);
  act(() => result.current.replaceScene(emptyTarget()));
  await paste(result);
  return result;
}

describe('copy/paste: системный буфер и свой стол', () => {
  it('та же таблица: копия пишется в буфер, вставка сохраняет привязку и выделяет копию', async () => {
    const clipboard = installClipboard();
    const { result } = renderHook(() =>
      useClipboardHarness({
        initialScene: linkedSource(),
        partyId: G5_IDS.party,
      }),
    );
    await copyPc(result);
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    const json = clipboard.written();
    expect(JSON.parse(json)).toMatchObject({
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      tokens: [expect.objectContaining({ id: G5_IDS.pcToken })],
    });
    act(() => result.current.replaceScene(emptyTarget()));
    await paste(result);
    expect(result.current.scene.tokens).toHaveLength(1);
    const pasted = result.current.scene.tokens[0];
    expect(pasted.id).not.toBe(G5_IDS.pcToken);
    expect(pasted).toMatchObject({
      label: 'Mira',
      memberId: 'm_AAAA000001',
      characterId: 'char_a',
      showHp: true,
      manualVitals: { current: 7, max: 10 },
    });
    expect(result.current.selection).toEqual({
      kind: 'token',
      id: pasted.id,
    });
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('другая таблица: привязки снимаются, тост сообщает число токенов', async () => {
    installClipboard();
    const initialProps: { partyId: string } = { partyId: G5_IDS.party };
    const { result, rerender } = renderHook(
      ({ partyId }: { partyId: string }) =>
        useClipboardHarness({ initialScene: linkedSource(), partyId }),
      { initialProps },
    );
    await copyPc(result);
    rerender({ partyId: OTHER_PARTY });
    act(() => result.current.replaceScene(emptyTarget()));
    await paste(result);
    const pasted = result.current.scene.tokens[0];
    expect(pasted.memberId).toBeUndefined();
    expect(pasted.characterId).toBeUndefined();
    expect(pasted.label).toBe('Mira');
    expect(toastMock).toHaveBeenCalledWith({
      title: 'scenes.pasteLinksStripped:{"count":1}',
    });
  });

  it('системный буфер изменён извне (источник неизвестен) — ссылки снимаются', async () => {
    const clipboard = installClipboard();
    const { result } = renderHook(() =>
      useClipboardHarness({
        initialScene: linkedSource(),
        partyId: G5_IDS.party,
      }),
    );
    await copyPc(result);
    // Другой экземпляр/вкладка положил свой снимок: память о столе не применима.
    const external = JSON.parse(clipboard.written()) as Record<string, unknown>;
    external.tokens = [
      {
        ...(external.tokens as Array<Record<string, unknown>>)[0],
        id: 'tk_AAAA000009',
      },
    ];
    clipboard.setText(JSON.stringify(external));
    act(() => result.current.replaceScene(emptyTarget()));
    await paste(result);
    expect(result.current.scene.tokens[0].characterId).toBeUndefined();
    expect(result.current.scene.tokens[0].memberId).toBeUndefined();
    expect(toastMock).toHaveBeenCalledWith({
      title: 'scenes.pasteLinksStripped:{"count":1}',
    });
  });

  it('чтение буфера запрещено/недоступно — работает in-memory копия своего стола', async () => {
    const result = await copyLinkedVia({ readError: true });
    expect(result.current.scene.tokens[0].characterId).toBe('char_a');
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('запись в системный буфер запрещена — in-memory копия всё равно работает', async () => {
    const result = await copyLinkedVia({ writeError: true });
    expect(result.current.scene.tokens).toHaveLength(1);
    expect(result.current.scene.tokens[0].characterId).toBe('char_a');
  });

  it('смешанное выделение: примитивы и токены вставляются одной мутацией', async () => {
    installClipboard();
    const { result } = renderHook(() =>
      useClipboardHarness({
        initialScene: g5LayersScene(),
        partyId: G5_IDS.party,
      }),
    );
    act(() => {
      result.current.setSelection({
        kind: 'mixed',
        primitiveIds: [G5_IDS.floor],
        tokenIds: [G5_IDS.enemyToken],
      });
    });
    act(() => {
      result.current.copySelection();
    });
    act(() => result.current.replaceScene(emptyTarget()));
    await paste(result);
    expect(result.current.scene.primitives).toHaveLength(1);
    expect(result.current.scene.tokens).toHaveLength(1);
    expect(result.current.selection).toMatchObject({
      kind: 'mixed',
      primitiveIds: [result.current.scene.primitives[0].id],
      tokenIds: [result.current.scene.tokens[0].id],
    });
  });
});

describe('computePasteOffset и ключи тостов', () => {
  it('сдвиг внутрь сетки: правый/нижний край и отрицательные координаты', () => {
    const target = emptyTarget({
      grid: { cols: 8, rows: 8, unit: 'ft', size: 5 },
    });
    const payload = {
      kind: SCENE_CLIPBOARD_KIND as typeof SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION as typeof SCENE_CLIPBOARD_VERSION,
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'rect' as const,
          role: 'floor' as const,
          opacity: 1,
          x: 10,
          y: 9,
          w: 2,
          h: 2,
        },
      ],
      tokens: [],
    };
    expect(computePasteOffset(target, payload)).toEqual({ x: -4, y: -3 });
    expect(
      computePasteOffset(target, {
        ...payload,
        primitives: [{ ...payload.primitives[0], x: 1, y: 1, w: 9, h: 2 }],
      }),
    ).toBe('too-large');
    expect(
      computePasteOffset(target, {
        ...payload,
        primitives: [{ ...payload.primitives[0], x: -3, y: -2, w: 2, h: 2 }],
      }),
    ).toEqual({ x: 3, y: 2 });
    expect(
      computePasteOffset(target, {
        ...payload,
        primitives: [],
        tokens: [
          {
            id: 'tk_0000000001',
            kind: 'npc' as const,
            label: 'Edge',
            x: 7,
            y: 7,
            size: 2 as const,
            visible: true,
            showHp: false,
          },
        ],
      }),
    ).toEqual({ x: -1, y: -1 });
  });

  it('причины отказа → ключи словаря', () => {
    const cases: Array<[SceneClipboardPasteReason | 'too-large', string]> = [
      ['empty', 'scenes.pasteEmpty'],
      ['invalid-json', 'scenes.pasteInvalid'],
      ['invalid-format', 'scenes.pasteInvalid'],
      ['unsupported-version', 'scenes.pasteUnsupported'],
      ['invalid-payload', 'scenes.pasteInvalidPayload'],
      ['limit-primitives', 'scenes.actionLimit'],
      ['limit-tokens', 'scenes.actionLimit'],
      ['limit-points', 'scenes.actionLimit'],
      ['too-large', 'scenes.actionLimit'],
    ];
    for (const [reason, key] of cases) {
      expect(pasteFailureToastKey(reason)).toBe(key);
    }
    // Копия выделения из сцены даёт валидный JSON того же формата.
    const json = copySceneSelectionToJson(g5LayersScene(), {
      kind: 'primitive',
      ids: [G5_IDS.floor],
    });
    expect(JSON.parse(json)).toMatchObject({
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
    });
  });
});
