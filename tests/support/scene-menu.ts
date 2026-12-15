import { createElement, type ComponentProps, type ReactNode } from 'react';

import { render } from '@testing-library/react';
import { vi } from 'vitest';

import { SceneContextMenu } from '@/components/scene/scene-context-menu';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import type { SceneRecord, SceneSelection } from '@/lib/scene';

import { withChildren } from './sdk-dom';

/**
 * ─── LANDMARK: SCENE MENU TEST HARNESS ─────────────────────────────────────
 * Общая обвязка компонентных тестов контекстного меню: провайдер языка,
 * дефолтные колбэки и позиция. Два набора тестов (каркас и элементные
 * действия) делят её, чтобы не копировать разметку и не плодить клон.
 */

export function SceneMenuWrapper({ children }: { children?: ReactNode }) {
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

export function renderSceneMenu({
  scene,
  selection = null,
  target = 'selection',
  position = { x: 40, y: 40 },
  handlers = {},
}: {
  scene: SceneRecord;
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
    onEditGeometry: handlers.onEditGeometry ?? vi.fn(),
    onEditLabel: handlers.onEditLabel ?? vi.fn(),
    ...handlers,
  };
  render(createElement(SceneContextMenu, props), {
    wrapper: SceneMenuWrapper,
  });
  return props;
}
