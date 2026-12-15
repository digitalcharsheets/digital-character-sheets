// @vitest-environment jsdom
import { createElement, type ComponentProps, type ReactNode } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneContextMenu } from '@/components/scene/scene-context-menu';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import {
  addPrimitive,
  addToken,
  makeRect,
  makeToken,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: SCENE CONTEXT MENU TESTS ───────────────────────────────────
 * Каркас контекстного меню редактора: состав общих действий, пустой канвас,
 * закрытие по Escape/клику мимо, возврат фокуса и клавиатурная навигация.
 * Элементные действия и long-press проверяются отдельно (этап 2).
 */

function Wrapper({ children }: { children?: ReactNode }) {
  return createElement(
    LanguageProvider,
    withChildren(
      {
        initialLanguage: 'en' as const,
        initialMessages: enTranslations,
        pluginScope: [],
      },
      children,
    ),
  );
}

function baseScene(): SceneRecord {
  const rect = makeRect(
    TEST_SCENE_GRID,
    { x: 2, y: 3 },
    { x: 6, y: 5 },
    'floor',
  )!;
  const token = makeToken(
    TEST_SCENE_GRID,
    { x: 8, y: 8 },
    { label: 'Mira', kind: 'pc' },
  );
  return addToken(addPrimitive(makeTestScene(), rect), token);
}

function renderMenu({
  scene = baseScene(),
  selection = null,
  target = 'empty',
  position = { x: 40, y: 40 },
  handlers = {},
}: {
  scene?: SceneRecord;
  selection?: SceneSelection;
  target?: 'empty' | 'selection';
  position?: { x: number; y: number };
  handlers?: Partial<ComponentProps<typeof SceneContextMenu>>;
}) {
  const onClose = handlers.onClose ?? vi.fn();
  const props = {
    scene,
    selection,
    target,
    position,
    onClose,
    onChange: handlers.onChange ?? vi.fn(),
    onDuplicate: handlers.onDuplicate ?? vi.fn(),
    onDeleteSelection: handlers.onDeleteSelection ?? vi.fn(),
    onMoveLayer: handlers.onMoveLayer ?? vi.fn(),
    onApplyRole: handlers.onApplyRole ?? vi.fn(),
    onOpenPanel: handlers.onOpenPanel ?? vi.fn(),
    onClearSelection: handlers.onClearSelection ?? vi.fn(),
    onFitView: handlers.onFitView ?? vi.fn(),
    ...handlers,
  };
  const view = render(createElement(SceneContextMenu, props), {
    wrapper: Wrapper,
  });
  return { props, view };
}

afterEach(() => {
  cleanup();
});

describe('SceneContextMenu: пустой канвас', () => {
  it('показывает вписать сцену и свойства сцены', () => {
    const { props } = renderMenu({ target: 'empty' });
    expect(screen.getByRole('menu', { name: 'Scene actions' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Fit to view' })).toBeVisible();
    expect(
      screen.getByRole('menuitem', { name: 'Scene properties' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('menuitem', { name: 'Duplicate' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Fit to view' }));
    expect(props.onFitView).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('при выделении предлагает снять его и открывает свойства сцены', () => {
    const tokenId = baseScene().tokens[0].id;
    const { props } = renderMenu({
      target: 'empty',
      selection: { kind: 'token', id: tokenId },
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear selection' }));
    expect(props.onClearSelection).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    cleanup();
    const second = renderMenu({ target: 'empty' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Scene properties' }));
    expect(second.props.onOpenPanel).toHaveBeenCalledWith(
      'scene',
      '#scene-name',
    );
    expect(second.props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SceneContextMenu: выделение', () => {
  it('общие действия вызывают операции контроллера и закрывают меню', () => {
    const scene = baseScene();
    const { props } = renderMenu({
      scene,
      target: 'selection',
      selection: { kind: 'primitive', ids: [scene.primitives[0].id] },
    });
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Forward' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Backward' })).toBeVisible();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(props.onDuplicate).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('у одиночного токена нет слоя примитивов, но есть общие действия', () => {
    const scene = baseScene();
    const token = scene.tokens[0];
    renderMenu({
      scene,
      target: 'selection',
      selection: { kind: 'token', id: token.id },
    });
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    expect(
      screen.queryByRole('menuitem', { name: 'Forward' }),
    ).not.toBeInTheDocument();
  });

  it('«Все свойства…» открывает инспектор на нужном поле', () => {
    const scene = baseScene();
    const token = scene.tokens[0];
    const { props } = renderMenu({
      scene,
      target: 'selection',
      selection: { kind: 'token', id: token.id },
    });
    fireEvent.click(screen.getByRole('menuitem', { name: 'All properties…' }));
    expect(props.onOpenPanel).toHaveBeenCalledWith(
      'properties',
      '#token-label',
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SceneContextMenu: фокус и закрытие', () => {
  it('фокусирует первый пункт, стрелки ходят по пунктам, Tab замыкается', () => {
    renderMenu({ target: 'empty' });
    const fit = screen.getByRole('menuitem', { name: 'Fit to view' });
    const properties = screen.getByRole('menuitem', {
      name: 'Scene properties',
    });
    expect(fit).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(properties).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowDown' });
    expect(fit).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    expect(properties).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Home' });
    expect(fit).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'End' });
    expect(properties).toHaveFocus();

    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(fit).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab', shiftKey: true });
    expect(properties).toHaveFocus();
  });

  it('Escape закрывает меню и возвращает фокус на прежний элемент', () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'trigger';
    document.body.append(trigger);
    trigger.focus();
    expect(trigger).toHaveFocus();

    const { props } = renderMenu({ target: 'empty' });
    expect(screen.getByRole('menuitem', { name: 'Fit to view' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('клик мимо закрывает меню без возврата фокуса', () => {
    const { props } = renderMenu({ target: 'empty' });
    fireEvent.pointerDown(document.body);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('клик по пункту не считается кликом мимо', () => {
    const { props } = renderMenu({ target: 'empty' });
    const fit = screen.getByRole('menuitem', { name: 'Fit to view' });
    fireEvent.pointerDown(fit);
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(fit);
    expect(props.onFitView).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
