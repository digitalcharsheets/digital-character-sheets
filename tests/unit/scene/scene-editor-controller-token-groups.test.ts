// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { selectionFromIds } from '@/lib/scene';

import { pressKey, resetHarness } from '@tests/support/scene-editor-harness';
import {
  GROUP_SELECTION,
  RECT_A,
  SINGLE_T1,
  T3,
  T4,
  TOKEN_GROUP_ID,
} from '@tests/support/scene-token-group-ui';
import {
  controllerEdgeScene,
  controllerGroupedScene,
  controllerInitiativeScene,
  pressGroupKey,
  renderControllerWithScene,
  tokenGroupIds,
} from '@tests/support/scene-token-groups-controller';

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

/**
 * ─── LANDMARK: SCENE CONTROLLER TOKEN GROUPS ──────────────────────────────
 * Группы токенов в контроллере редактора: доступность группировки,
 * Ctrl+G/Ctrl+Shift+G, смешанный выбор — отказ с подсказкой и без undo,
 * групповой сдвиг стрелками с общим клэмпом (один шаг undo на нажатие),
 * удаление группы с чисткой инициативы, дубликат и копирование/вставка с
 * новыми groupId, readOnly/закрытый редактор — без изменений.
 */

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
  viewportFlags.isSmallScreen = false;
  viewportFlags.isTabletScreen = false;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('флаги группировки токенов', () => {
  it('canGroup/canUngroup следуют составу выделения; mixed — отказ', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(false);

    act(() => result.current.setSelection(GROUP_SELECTION));
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(true);

    act(() =>
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id])),
    );
    expect(result.current.canGroup).toBe(true);
    expect(result.current.canUngroup).toBe(false);

    act(() =>
      result.current.setSelection(selectionFromIds([RECT_A.id], [T3.id])),
    );
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(false);
  });
});

describe('группировка и разгруппировка токенов', () => {
  it('groupSelection группирует пару, сохраняет выделение и откатывается одним undo', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() =>
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id])),
    );
    act(() => result.current.groupSelection());

    const newGroup = result.current.scene!.tokens.find(
      (token) => token.id === T3.id,
    )!.groupId!;
    expect(newGroup).toMatch(/^grp_/);
    expect(newGroup).not.toBe(TOKEN_GROUP_ID);
    expect(
      result.current.scene!.tokens.find((token) => token.id === T4.id)!.groupId,
    ).toBe(newGroup);
    expect(result.current.selection).toEqual({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T3.id, T4.id],
    });
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(true);
    expect(result.current.undo).toHaveLength(1);

    act(() => result.current.undoEdit());
    expect(
      result.current.scene!.tokens.find((token) => token.id === T3.id)?.groupId,
    ).toBeUndefined();
    expect(result.current.canGroup).toBe(true);
    expect(result.current.canUngroup).toBe(false);
  });

  it('полная группа и выбор без групп — no-op без undo', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => result.current.setSelection(GROUP_SELECTION));
    const before = result.current.scene;
    act(() => result.current.groupSelection());
    expect(result.current.scene).toBe(before);
    expect(result.current.undo).toHaveLength(0);

    act(() =>
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id])),
    );
    act(() => result.current.ungroupSelection());
    expect(result.current.scene).toBe(before);
    expect(result.current.undo).toHaveLength(0);
  });

  it('разгруппировка одиночного участника снимает группу со всех и расширяет выделение', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => result.current.setSelection(SINGLE_T1));
    act(() => result.current.ungroupSelection());
    expect(tokenGroupIds(result.current.scene)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(result.current.selection).toEqual(GROUP_SELECTION);
    expect(result.current.canUngroup).toBe(false);

    act(() => result.current.undoEdit());
    expect(tokenGroupIds(result.current.scene)).toEqual([
      TOKEN_GROUP_ID,
      TOKEN_GROUP_ID,
      undefined,
      undefined,
    ]);
    expect(result.current.selection).toEqual(GROUP_SELECTION);
  });

  it('Ctrl+G группирует токены, Ctrl+Shift+G разгруппировывает', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id]));
    });
    let event!: KeyboardEvent;
    act(() => {
      event = pressGroupKey(document.body);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(
      result.current.scene!.tokens.find((token) => token.id === T3.id)!.groupId,
    ).toMatch(/^grp_/);
    expect(result.current.selection).toEqual({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T3.id, T4.id],
    });

    act(() => {
      event = pressGroupKey(document.body, true);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(
      result.current.scene!.tokens.find((token) => token.id === T3.id)?.groupId,
    ).toBeUndefined();
    expect(result.current.selection).toEqual({
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T3.id, T4.id],
    });
  });

  it('смешанный выбор: Ctrl+G/Ctrl+Shift+G отказывают с подсказкой и без изменений', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection(selectionFromIds([RECT_A.id], [T3.id]));
    });
    const before = result.current.scene;
    act(() => {
      pressGroupKey(document.body);
    });
    expect(result.current.scene).toBe(before);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'scenes.groupMixedHint' }),
    );
    expect(result.current.undo).toHaveLength(0);

    act(() => {
      pressGroupKey(document.body, true);
    });
    expect(result.current.scene).toBe(before);
    expect(toastMock).toHaveBeenCalledTimes(2);
    expect(result.current.selection).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_A.id],
      tokenIds: [T3.id],
    });
  });
});

describe('стрелки: групповой сдвиг с общим клэмпом', () => {
  it('оба участника двигаются на 0.5; у края сдвиг упирается и не даёт undo', async () => {
    const { result } = await renderControllerWithScene(controllerEdgeScene());
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection(GROUP_SELECTION);
    });
    const right = () =>
      pressKey(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    act(() => {
      right();
    });
    expect(
      result.current.scene!.tokens.map((token) => [token.x, token.y]),
    ).toEqual([
      [2.5, 4],
      [22.5, 4],
    ]);
    expect(result.current.undo).toHaveLength(1);

    act(() => {
      right();
    });
    expect(
      result.current.scene!.tokens.map((token) => [token.x, token.y]),
    ).toEqual([
      [3, 4],
      [23, 4],
    ]);
    expect(result.current.undo).toHaveLength(2);

    // Правый край: пересечение допустимых сдвигов пустое — no-op без undo.
    act(() => {
      right();
    });
    expect(
      result.current.scene!.tokens.map((token) => [token.x, token.y]),
    ).toEqual([
      [3, 4],
      [23, 4],
    ]);
    expect(result.current.undo).toHaveLength(2);

    act(() => result.current.undoEdit());
    act(() => result.current.undoEdit());
    expect(
      result.current.scene!.tokens.map((token) => [token.x, token.y]),
    ).toEqual([
      [2, 4],
      [22, 4],
    ]);
    expect(result.current.selection).toEqual(GROUP_SELECTION);
  });
});

describe('удаление, дубликат и копирование токен-группы', () => {
  it('удаление группы убирает участников и чистит инициативу', async () => {
    const { result } = await renderControllerWithScene(
      controllerInitiativeScene(),
    );
    act(() => result.current.setSelection(GROUP_SELECTION));
    act(() => result.current.deleteSelection());

    expect(result.current.scene!.tokens.map((token) => token.id)).toEqual([
      T3.id,
    ]);
    expect(result.current.scene!.initiative).toMatchObject({
      turnTokenId: null,
      entries: [{ tokenId: T3.id, value: 5 }],
    });
    expect(result.current.selection).toBeNull();

    act(() => result.current.undoEdit());
    expect(result.current.scene!.tokens).toHaveLength(3);
    expect(result.current.scene!.initiative?.entries).toHaveLength(3);
  });

  it('дубликат получает новые groupId, оригинал не меняется; undo убирает копии', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => result.current.setSelection(GROUP_SELECTION));
    act(() => result.current.duplicateSelection());

    const tokens = result.current.scene!.tokens;
    expect(tokens).toHaveLength(6);
    const copies = tokens.slice(4);
    expect(copies).toHaveLength(2);
    const copyGroup = copies[0].groupId;
    expect(copyGroup).toMatch(/^grp_/);
    expect(copyGroup).not.toBe(TOKEN_GROUP_ID);
    expect(copies[1].groupId).toBe(copyGroup);
    expect(tokens[0].groupId).toBe(TOKEN_GROUP_ID);
    expect(result.current.selection).toMatchObject({
      kind: 'mixed',
      tokenIds: copies.map((token) => token.id),
    });
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(true);

    act(() => result.current.undoEdit());
    expect(result.current.scene!.tokens).toHaveLength(4);
    expect(result.current.selection).toBeNull();
  });

  it('копирование и вставка сохраняют группу с новым groupId', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => result.current.setSelection(GROUP_SELECTION));
    act(() => result.current.copySelection());
    await act(async () => {
      await result.current.pasteClipboard();
    });

    const tokens = result.current.scene!.tokens;
    expect(tokens).toHaveLength(6);
    const copies = tokens.slice(4);
    const copyGroup = copies[0].groupId;
    expect(copyGroup).toMatch(/^grp_/);
    expect(copyGroup).not.toBe(TOKEN_GROUP_ID);
    expect(copies.every((token) => token.groupId === copyGroup)).toBe(true);
    expect(result.current.selection).toMatchObject({
      kind: 'mixed',
      tokenIds: copies.map((token) => token.id),
    });
  });
});

describe('readOnly и закрытый редактор', () => {
  it('readOnly: Ctrl+G не меняет токены и не показывает тост', async () => {
    viewportFlags.isSmallScreen = true;
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id]));
    });
    const before = result.current.scene;
    act(() => {
      pressGroupKey(document.body);
    });
    expect(result.current.scene).toBe(before);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('закрытый редактор (галерея): Ctrl+G/Ctrl+Shift+G ничего не делают', async () => {
    const { result } = await renderControllerWithScene(
      controllerGroupedScene(),
    );
    act(() => {
      result.current.setSelection(selectionFromIds([], [T3.id, T4.id]));
    });
    const before = result.current.scene;
    act(() => {
      pressGroupKey(document.body);
    });
    expect(result.current.scene).toBe(before);
    expect(result.current.undo).toHaveLength(0);
  });
});
