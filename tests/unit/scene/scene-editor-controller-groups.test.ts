// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addPrimitive, makeRect, type SceneRecord } from '@/lib/scene';

import {
  makeTestScene,
  mockApi,
  pressKey,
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

/**
 * ─── LANDMARK: SCENE CONTROLLER GROUPS ────────────────────────────────────
 * Группировка в контроллере редактора: доступность кнопок, group/ungroup с
 * сохранением выделения, Ctrl+G / Ctrl+Shift+G и их guard'ы, дублирование и
 * удаление группы существующими действиями, undo.
 */

const A_ID = 'sp_AAAAAAAAAA';
const B_ID = 'sp_BBBBBBBBBB';

function twoRects(): SceneRecord {
  const a = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: A_ID,
  };
  const b = {
    ...makeRect(TEST_SCENE_GRID, { x: 6, y: 2 }, { x: 8, y: 4 }, 'floor')!,
    id: B_ID,
  };
  return addPrimitive(
    addPrimitive(makeTestScene({ id: SCENE_A_ID, name: 'A' }), a),
    b,
  );
}

function groupedIds(scene: SceneRecord | null): string[] {
  return (scene?.primitives ?? [])
    .map((primitive) => primitive.groupId)
    .filter((id): id is string => id !== undefined);
}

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

describe('группировка и разгруппировка', () => {
  it('groupSelection группирует выбранные фигуры и оставляет выделение на группе', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(false);

    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] }),
    );
    expect(result.current.canGroup).toBe(true);
    expect(result.current.canUngroup).toBe(false);

    act(() => result.current.groupSelection());
    const primitives = result.current.scene!.primitives;
    expect(primitives).toHaveLength(2);
    const groupId = primitives[0].groupId;
    expect(groupId).toMatch(/^grp_/);
    expect(primitives[1].groupId).toBe(groupId);
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(true);

    // Undo возвращает сцену без групп, выделение остаётся на участниках.
    act(() => result.current.undoEdit());
    expect(groupedIds(result.current.scene)).toEqual([]);
    expect(result.current.canGroup).toBe(true);
    expect(result.current.canUngroup).toBe(false);
  });

  it('ungroupSelection снимает группу и расширяет выделение до всех участников', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] }),
    );
    act(() => result.current.groupSelection());
    // Одиночный участник (как после Ctrl+клика): снять группу надо целиком.
    act(() => result.current.setSelection({ kind: 'primitive', ids: [A_ID] }));
    expect(result.current.canUngroup).toBe(true);
    act(() => result.current.ungroupSelection());
    expect(groupedIds(result.current.scene)).toEqual([]);
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });
    expect(result.current.canGroup).toBe(true);
    expect(result.current.canUngroup).toBe(false);
  });

  it('повторная группировка полной группы и разгруппировка без групп — no-op', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] }),
    );
    const before = result.current.scene;
    act(() => result.current.ungroupSelection());
    expect(result.current.scene).toBe(before);

    act(() => result.current.groupSelection());
    const grouped = result.current.scene;
    act(() => result.current.groupSelection());
    expect(result.current.scene).toBe(grouped);
  });
});

describe('горячие клавиши группировки', () => {
  it('Ctrl+G группирует, Ctrl+Shift+G разгруппировывает', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] });
    });
    let event!: KeyboardEvent;
    act(() => {
      event = pressKey(document.body, {
        key: 'g',
        code: 'KeyG',
        ctrlKey: true,
      });
    });
    expect(event.defaultPrevented).toBe(true);
    expect(groupedIds(result.current.scene)).toHaveLength(2);
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });

    act(() => {
      event = pressKey(document.body, {
        key: 'G',
        code: 'KeyG',
        ctrlKey: true,
        shiftKey: true,
      });
    });
    expect(event.defaultPrevented).toBe(true);
    expect(groupedIds(result.current.scene)).toEqual([]);
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });
  });

  it('Ctrl+G в поле ввода не перехватывается и не меняет сцену', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] });
    });
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    let event!: KeyboardEvent;
    act(() => {
      event = pressKey(input, { key: 'g', code: 'KeyG', ctrlKey: true });
    });
    expect(event.defaultPrevented).toBe(false);
    expect(groupedIds(result.current.scene)).toEqual([]);
  });

  it('Ctrl+G с одной фигурой и в галерее ничего не делает', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() => {
      result.current.setSelection({ kind: 'primitive', ids: [A_ID] });
    });
    act(() => {
      pressKey(document.body, { key: 'g', code: 'KeyG', ctrlKey: true });
    });
    expect(groupedIds(result.current.scene)).toEqual([]);

    act(() => {
      result.current.setEditorOpen(true);
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] });
    });
    act(() => {
      result.current.setEditorOpen(false);
    });
    act(() => {
      pressKey(document.body, { key: 'g', code: 'KeyG', ctrlKey: true });
    });
    expect(groupedIds(result.current.scene)).toEqual([]);
  });
});

describe('дублирование и удаление группы', () => {
  it('дубликат группы получает новый groupId, оригинал не меняется', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] }),
    );
    act(() => result.current.groupSelection());
    const originalGroup = result.current.scene!.primitives[0].groupId;
    act(() => result.current.duplicateSelection());

    const primitives = result.current.scene!.primitives;
    expect(primitives).toHaveLength(4);
    const copies = primitives.filter(
      (primitive) => primitive.id !== A_ID && primitive.id !== B_ID,
    );
    expect(copies).toHaveLength(2);
    const copyGroup = copies[0].groupId;
    expect(copyGroup).toMatch(/^grp_/);
    expect(copyGroup).not.toBe(originalGroup);
    expect(copies[1].groupId).toBe(copyGroup);
    expect(primitives.find((item) => item.id === A_ID)?.groupId).toBe(
      originalGroup,
    );
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: copies.map((primitive) => primitive.id),
    });
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(true);

    // Undo убирает копии: выделение не должно ссылаться на исчезнувшие id.
    act(() => result.current.undoEdit());
    expect(result.current.scene!.primitives).toHaveLength(2);
    expect(result.current.selection).toBeNull();
  });

  it('удаление группы убирает всех участников и очищает выделение', async () => {
    putScene(twoRects());
    mockApi();
    const { result } = await renderController();
    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [A_ID, B_ID] }),
    );
    act(() => result.current.groupSelection());
    act(() => result.current.deleteSelection());
    expect(result.current.scene!.primitives).toHaveLength(0);
    expect(result.current.selection).toBeNull();
    expect(result.current.canGroup).toBe(false);
    expect(result.current.canUngroup).toBe(false);

    act(() => result.current.undoEdit());
    expect(result.current.scene!.primitives).toHaveLength(2);
    expect(groupedIds(result.current.scene)).toHaveLength(2);
  });
});
