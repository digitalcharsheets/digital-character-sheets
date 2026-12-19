// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';
import {
  GROUP_SELECTION,
  GROUPED_SCENE,
  SINGLE_T1,
  T1,
  T2,
  T3,
  T4,
  TOKEN_GROUP_ID,
} from '@tests/support/scene-token-group-ui';
import {
  cleanupCanvasDom,
  click,
  clientPoint,
  drag,
  installCanvasDom,
  renderTokenCanvas,
  selectedTokenCount,
} from '@tests/support/scene-token-groups-canvas';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS TOKEN GROUP DRAG & MENU ───────────────────────
 * Групповой drag токенов (все участники с общим клэмпом, один `onChange`),
 * одиночный drag по Ctrl/Alt (только токен), отсутствие resize/rotate-ручек
 * у токен-группы и контекстное меню: «Выбрать группу», «Сгруппировать»,
 * «Разгруппировать», ПКМ по группе/стопке и смешанный выбор.
 */

beforeEach(() => {
  installCanvasDom();
});

afterEach(() => {
  cleanupCanvasDom();
});

function edgeScene(aX: number, bX: number, y = 4): SceneRecord {
  return makeTestScene({
    tokens: [
      { ...T1, x: aX, y, groupId: TOKEN_GROUP_ID },
      { ...T2, x: bX, y, groupId: TOKEN_GROUP_ID },
    ],
  });
}

describe('drag токен-группы', () => {
  it('групповой drag двигает всех с общим клэмпом и одним onChange', () => {
    const { onChange } = renderTokenCanvas(edgeScene(2, 22));
    drag([2.5, 4.5], [5.5, 4.5]);
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens.map((item) => [item.id, item.x, item.y])).toEqual([
      [T1.id, 3, 4],
      [T2.id, 23, 4],
    ]);
  });

  it('одиночный drag (Ctrl/Alt) двигает только выбранный токен', () => {
    const { onChange } = renderTokenCanvas(GROUPED_SCENE, {
      initialSelection: SINGLE_T1,
    });
    drag([1.5, 1.5], [4.5, 1.5], { ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens.map((item) => [item.id, item.x, item.y])).toEqual([
      [T1.id, 4, 1],
      [T2.id, 3, 1],
      [T3.id, 5, 1],
      [T4.id, 7, 1],
    ]);
  });

  it('невозможный групповой сдвиг у края — no-op без undo', () => {
    const { onChange } = renderTokenCanvas(edgeScene(0, 23, 0));
    drag([0.5, 0.5], [3.5, 0.5]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('у токен-группы нет resize/rotate-ручек и ручек вершин', () => {
    renderTokenCanvas(GROUPED_SCENE, {
      initialSelection: GROUP_SELECTION,
    });
    expect(selectedTokenCount()).toBe(2);
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-rotate-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-vertex-handle')).toHaveLength(0);
  });
});

describe('контекстное меню токен-групп', () => {
  it('«Выбрать группу» расширяет одиночный токен, затем доступны Group/Ungroup', () => {
    const onGroupSelection = vi.fn();
    const onUngroupSelection = vi.fn();
    renderTokenCanvas(GROUPED_SCENE, {
      onGroupSelection,
      onUngroupSelection,
    });
    // Ctrl+клик выбирает одиночный токен; после обновления выделения
    // появляется кнопка `⋯` с меню.
    click(1.5, 1.5, { ctrlKey: true });
    fireEvent.click(screen.getByTestId('scene-context-menu-trigger'));
    const selectGroup = screen.getByTestId('scene-context-menu-select-group');
    expect(selectGroup).toBeEnabled();
    fireEvent.click(selectGroup);
    expect(selectedTokenCount()).toBe(2);
    fireEvent.click(screen.getByTestId('scene-context-menu-trigger'));
    expect(screen.getByTestId('scene-context-menu-group')).toBeDisabled();
    fireEvent.click(screen.getByTestId('scene-context-menu-ungroup'));
    expect(onUngroupSelection).toHaveBeenCalledTimes(1);
    expect(onGroupSelection).not.toHaveBeenCalled();
  });

  it('две несгруппированные токен-пары: «Сгруппировать» вызывает контроллер', () => {
    const onGroupSelection = vi.fn();
    renderTokenCanvas(GROUPED_SCENE, { onGroupSelection });
    click(5.5, 1.5);
    click(7.5, 1.5, { shiftKey: true });
    fireEvent.click(screen.getByTestId('scene-context-menu-trigger'));
    const group = screen.getByTestId('scene-context-menu-group');
    expect(group).toBeEnabled();
    fireEvent.click(group);
    expect(onGroupSelection).toHaveBeenCalledTimes(1);
  });

  it('смешанный выбор: «Сгруппировать» выключен, «Разгруппировать» скрыт', () => {
    renderTokenCanvas(GROUPED_SCENE, {
      onGroupSelection: vi.fn(),
      onUngroupSelection: vi.fn(),
    });
    click(5.5, 1.5);
    click(2, 7, { shiftKey: true });
    fireEvent.click(screen.getByTestId('scene-context-menu-trigger'));
    expect(screen.getByTestId('scene-context-menu-group')).toBeDisabled();
    expect(screen.queryByTestId('scene-context-menu-ungroup')).toBeNull();
  });

  it('ПКМ по одиночному токену группы выбирает группу целиком', () => {
    const { onSelect } = renderTokenCanvas(GROUPED_SCENE, {
      onUngroupSelection: vi.fn(),
    });
    const point = clientPoint(1.5, 1.5);
    fireEvent.contextMenu(screen.getByTestId('scene-canvas'), {
      clientX: point.left,
      clientY: point.top,
    });
    expect(onSelect).toHaveBeenLastCalledWith(GROUP_SELECTION);
    expect(screen.getByTestId('scene-context-menu-ungroup')).toBeEnabled();
    expect(screen.queryByTestId('scene-context-menu-select-group')).toBeNull();
  });

  it('ПКМ по стопке выбирает одиночный токен и предлагает «Выбрать группу»', () => {
    const stackScene: SceneRecord = {
      ...GROUPED_SCENE,
      tokens: GROUPED_SCENE.tokens.map((token) =>
        token.id === T2.id ? { ...token, x: 1, y: 1 } : token,
      ),
    };
    const { onSelect } = renderTokenCanvas(stackScene);
    const point = clientPoint(1.5, 1.5);
    fireEvent.contextMenu(screen.getByTestId('scene-canvas'), {
      clientX: point.left,
      clientY: point.top,
    });
    expect(onSelect).toHaveBeenLastCalledWith({ kind: 'token', id: T2.id });
    fireEvent.click(screen.getByTestId('scene-context-menu-select-group'));
    expect(selectedTokenCount()).toBe(2);
  });
});
