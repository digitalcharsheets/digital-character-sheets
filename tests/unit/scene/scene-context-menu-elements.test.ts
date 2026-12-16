// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  addToken,
  makeLabel,
  makeRect,
  makeToken,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import { renderSceneMenu } from '@tests/support/scene-menu';

/**
 * ─── LANDMARK: SCENE CONTEXT MENU ELEMENT TESTS ───────────────────────────
 * Элементные действия меню: фигура (геометрия/роль/прозрачность/пунктир),
 * токен (видимость/HP/инициатива), подпись (текст), группа и подменю.
 * Действия идут через существующие операции сцены и колбэки контроллера.
 */

function sceneWithElements(): SceneRecord {
  const rect = makeRect(
    TEST_SCENE_GRID,
    { x: 2, y: 3 },
    { x: 6, y: 5 },
    'floor',
  )!;
  const label = makeLabel(TEST_SCENE_GRID, { x: 10, y: 3 }, 'Bridge');
  const pc = makeToken(
    TEST_SCENE_GRID,
    { x: 8, y: 8 },
    { label: 'Mira', kind: 'pc' },
  );
  pc.manualVitals = { current: 12, max: 30 };
  const enemy = makeToken(
    TEST_SCENE_GRID,
    { x: 14, y: 8 },
    { label: 'Harpy', kind: 'enemy' },
  );
  enemy.characterId = 'ch_ENEMY00001';
  return addToken(
    addToken(addPrimitive(addPrimitive(makeTestScene(), rect), label), pc),
    enemy,
  );
}

function renderMenu(
  options: Omit<Parameters<typeof renderSceneMenu>[0], 'scene'> & {
    scene?: SceneRecord;
  },
) {
  return renderSceneMenu({
    scene: options.scene ?? sceneWithElements(),
    ...options,
  });
}

function tokenSelection(scene: SceneRecord, label: string): SceneSelection {
  const token = scene.tokens.find((item) => item.label === label);
  if (!token) throw new Error(`нет токена ${label}`);
  return { kind: 'token', id: token.id };
}

function primitiveSelection(scene: SceneRecord, kind: string): SceneSelection {
  const primitive = scene.primitives.find((item) => item.kind === kind);
  if (!primitive) throw new Error(`нет примитива ${kind}`);
  return { kind: 'primitive', ids: [primitive.id] };
}

afterEach(() => {
  cleanup();
});

describe('SceneContextMenu: токен', () => {
  it('видимость и showHp — переключатели, меню остаётся открытым', () => {
    const scene = sceneWithElements();
    const onChange = vi.fn();
    const { onClose } = renderMenu({
      scene,
      selection: tokenSelection(scene, 'Mira'),
      handlers: { onChange },
    });
    const visible = screen.getByRole('menuitemcheckbox', {
      name: 'Visible to players',
    });
    expect(visible).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(visible);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].tokens[0].visible).toBe(false);
    expect(onClose).not.toHaveBeenCalled();

    const showHp = screen.getByRole('menuitemcheckbox', { name: 'Show HP' });
    fireEvent.click(showHp);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0].tokens[0].showHp).toBe(true);
  });

  it('HP-подменю: урон/лечение и переход к полям HP', () => {
    const scene = sceneWithElements();
    const onChange = vi.fn();
    const onOpenPanel = vi.fn();
    const { onClose } = renderMenu({
      scene,
      selection: tokenSelection(scene, 'Mira'),
      handlers: { onChange, onOpenPanel },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-token-hp'));
    expect(screen.getByRole('menuitem', { name: 'Damage 5' })).toBeVisible();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Damage 5' }));
    expect(onChange.mock.calls[0][0].tokens[0].manualVitals).toEqual({
      current: 7,
      max: 30,
    });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit HP…' }));
    expect(onOpenPanel).toHaveBeenCalledWith(
      'properties',
      '#token-vitals-current',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('у связанного с листом токена HP только из листа', () => {
    const scene = sceneWithElements();
    renderMenu({
      scene,
      selection: tokenSelection(scene, 'Harpy'),
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-token-hp'));
    expect(
      screen.getByRole('menuitem', { name: 'HP comes from the sheet' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('menuitem', { name: /Damage/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('menuitem', { name: 'All properties…' }),
    ).toBeVisible();
  });

  it('инициатива: добавить, убрать и сделать текущим ходом', () => {
    const scene = sceneWithElements();
    const onChange = vi.fn();
    renderMenu({
      scene,
      selection: tokenSelection(scene, 'Mira'),
      handlers: { onChange },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-token-initiative'));
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Add to initiative' }),
    );
    const added = onChange.mock.calls[0][0] as SceneRecord;
    expect(added.initiative?.entries).toEqual([
      { tokenId: scene.tokens[0].id, value: 0 },
    ]);
    cleanup();

    const inTurn: SceneRecord = {
      ...scene,
      initiative: {
        enabled: true,
        round: 1,
        turnTokenId: scene.tokens[0].id,
        entries: [{ tokenId: scene.tokens[0].id, value: 21 }],
      },
    };
    const onChange2 = vi.fn();
    renderMenu({
      scene: inTurn,
      selection: tokenSelection(inTurn, 'Mira'),
      handlers: { onChange: onChange2 },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-token-initiative'));
    expect(
      screen.getByRole('menuitem', { name: 'Make current' }),
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Remove from initiative' }),
    );
    expect(onChange2.mock.calls[0][0].initiative?.entries).toEqual([]);
  });
});

describe('SceneContextMenu: фигура и подпись', () => {
  it('геометрия, роль, прозрачность и пунктир', () => {
    const scene = sceneWithElements();
    const onEditGeometry = vi.fn();
    const onApplyRole = vi.fn();
    const onChange = vi.fn();
    const onClose = vi.fn();
    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'rect'),
      handlers: { onChange, onApplyRole, onEditGeometry, onClose },
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit geometry' }));
    expect(onEditGeometry).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    cleanup();

    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'rect'),
      handlers: { onChange, onApplyRole, onEditGeometry },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-role'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Water' }));
    expect(onApplyRole).toHaveBeenCalledWith('water');
    cleanup();

    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'rect'),
      handlers: { onChange, onApplyRole, onEditGeometry },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-opacity'));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '50% opacity' }));
    expect(onChange.mock.calls[0][0].primitives[0].opacity).toBe(0.5);
    cleanup();

    const onCloseDash = vi.fn();
    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'rect'),
      handlers: { onChange, onClose: onCloseDash },
    });
    fireEvent.click(
      screen.getByRole('menuitemcheckbox', { name: 'Dashed line' }),
    );
    expect(onChange.mock.calls[1][0].primitives[0].dash).toBe(true);
    expect(onCloseDash).not.toHaveBeenCalled();
  });

  it('подпись: редактировать текст и прозрачность, без роли/пунктира', () => {
    const scene = sceneWithElements();
    const onEditLabel = vi.fn();
    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'label'),
      handlers: { onEditLabel },
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit text' }));
    expect(onEditLabel).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('menuitem', { name: 'Surface' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Dashed line' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('scene-context-menu-opacity')).toBeVisible();
  });

  it('группа: роль и прозрачность применимы, пунктир — только к фигурам', () => {
    const scene = sceneWithElements();
    renderMenu({
      scene,
      selection: {
        kind: 'primitive',
        ids: [scene.primitives[0].id, scene.primitives[1].id],
      },
    });
    expect(screen.getByTestId('scene-context-menu-role')).toBeVisible();
    expect(screen.getByTestId('scene-context-menu-opacity')).toBeVisible();
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Dashed line' }),
    ).not.toBeInTheDocument();
  });
});

describe('SceneContextMenu: подменю', () => {
  it('Escape и стрелка влево возвращают в корень, второй Escape закрывает', () => {
    const scene = sceneWithElements();
    const onClose = vi.fn();
    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'rect'),
      handlers: { onClose },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-role'));
    expect(screen.getByRole('menuitem', { name: 'Back' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();

    fireEvent.click(screen.getByTestId('scene-context-menu-opacity'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowLeft' });
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SceneContextMenu: фокус инспектора и смешанная группа', () => {
  it('подпись: «Все свойства…» ведёт к полю её прозрачности', () => {
    const scene = sceneWithElements();
    const onOpenPanel = vi.fn();
    renderMenu({
      scene,
      selection: primitiveSelection(scene, 'label'),
      handlers: { onOpenPanel },
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'All properties…' }));
    expect(onOpenPanel).toHaveBeenCalledWith('properties', '#label-opacity');
  });

  it('связанный токен: HP-подменю ведёт к подписи, а не к скрытым ручным HP', () => {
    const scene = sceneWithElements();
    const onOpenPanel = vi.fn();
    renderMenu({
      scene,
      selection: tokenSelection(scene, 'Harpy'),
      handlers: { onOpenPanel },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-token-hp'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'All properties…' }));
    expect(onOpenPanel).toHaveBeenCalledWith('properties', '#token-label');
  });

  it('смешанная группа: общая роль фигур отмечена, подпись не мешает', () => {
    const scene = sceneWithElements();
    renderMenu({
      scene,
      selection: {
        kind: 'primitive',
        ids: [scene.primitives[0].id, scene.primitives[1].id],
      },
    });
    fireEvent.click(screen.getByTestId('scene-context-menu-role'));
    expect(
      screen.getByRole('menuitemradio', { name: 'Floor' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('menuitemradio', { name: 'Water' }),
    ).toHaveAttribute('aria-checked', 'false');
  });
});
