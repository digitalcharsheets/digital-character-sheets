// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  makeRect,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import { renderSceneMenu } from '@tests/support/scene-menu';

/**
 * ─── LANDMARK: SCENE CONTEXT MENU GROUPS ─────────────────────────────────
 * Пункты «Сгруппировать»/«Разгруппировать» в меню выделения: доступность по
 * составу выделения (две фигуры, полная группа, одиночный участник) и вызов
 * обработчиков контроллера; без обработчиков пунктов нет.
 */

const A_ID = 'sp_AAAAAAAAAA';
const B_ID = 'sp_BBBBBBBBBB';
const GROUP_ID = 'grp_AAAAAAAAAA';

function rect(id: string, groupId?: string): SceneRecord['primitives'][number] {
  const shape = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id,
  };
  return groupId === undefined ? shape : { ...shape, groupId };
}

function sceneWith(primitives: SceneRecord['primitives']): SceneRecord {
  return primitives.reduce(
    (scene, primitive) => addPrimitive(scene, primitive),
    makeTestScene(),
  );
}

const selectionOf = (...ids: string[]): SceneSelection => ({
  kind: 'primitive',
  ids,
});

afterEach(() => {
  cleanup();
});

describe('SceneContextMenu: группировка', () => {
  it('две несгруппированные фигуры: «Group» активен, «Ungroup» скрыт', () => {
    const onGroup = vi.fn();
    const onUngroup = vi.fn();
    const props = renderSceneMenu({
      scene: sceneWith([rect(A_ID), rect(B_ID)]),
      selection: selectionOf(A_ID, B_ID),
      handlers: { onGroup, onUngroup },
    });
    const group = screen.getByTestId('scene-context-menu-group');
    expect(group).toBeEnabled();
    expect(group).toHaveTextContent('Group');
    expect(screen.queryByTestId('scene-context-menu-ungroup')).toBeNull();
    fireEvent.click(group);
    expect(onGroup).toHaveBeenCalledTimes(1);
    expect(onUngroup).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('полная группа: «Group» выключен, «Ungroup» активен', () => {
    const onGroup = vi.fn();
    const onUngroup = vi.fn();
    const props = renderSceneMenu({
      scene: sceneWith([rect(A_ID, GROUP_ID), rect(B_ID, GROUP_ID)]),
      selection: selectionOf(A_ID, B_ID),
      handlers: { onGroup, onUngroup },
    });
    expect(screen.getByTestId('scene-context-menu-group')).toBeDisabled();
    const ungroup = screen.getByTestId('scene-context-menu-ungroup');
    expect(ungroup).toBeEnabled();
    expect(ungroup).toHaveTextContent('Ungroup');
    fireEvent.click(ungroup);
    expect(onUngroup).toHaveBeenCalledTimes(1);
    expect(onGroup).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('одиночная фигура: без пунктов; у участника группы — только «Ungroup»', () => {
    const handlers = { onGroup: vi.fn(), onUngroup: vi.fn() };
    renderSceneMenu({
      scene: sceneWith([rect(A_ID), rect(B_ID)]),
      selection: selectionOf(A_ID),
      handlers,
    });
    expect(screen.queryByTestId('scene-context-menu-group')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-ungroup')).toBeNull();

    cleanup();
    renderSceneMenu({
      scene: sceneWith([rect(A_ID, GROUP_ID), rect(B_ID, GROUP_ID)]),
      selection: selectionOf(A_ID),
      handlers,
    });
    expect(screen.queryByTestId('scene-context-menu-group')).toBeNull();
    expect(screen.getByTestId('scene-context-menu-ungroup')).toBeEnabled();
  });

  it('без обработчиков пункты группы не показываются', () => {
    renderSceneMenu({
      scene: sceneWith([rect(A_ID), rect(B_ID)]),
      selection: selectionOf(A_ID, B_ID),
    });
    expect(screen.queryByTestId('scene-context-menu-group')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-ungroup')).toBeNull();
  });
});
