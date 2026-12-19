import { createElement } from 'react';

import { render } from '@testing-library/react';
import { vi } from 'vitest';

import {
  SceneToolbar,
  type SceneToolbarProps,
} from '@/components/scene/scene-toolbar';

/**
 * ─── LANDMARK: SCENE TOOLBAR TEST PROPS ───────────────────────────────────
 * Общие пропсы и рендер тулбара для тестов: полный набор колбэков и
 * значений по умолчанию, чтобы `scene-toolbar.test.ts`,
 * `scene-toolbar-tools.test.ts` и тест токен-групп не копировали обвязку
 * (`dedupe:check`).
 */

export function toolbarProps(
  overrides: Partial<SceneToolbarProps> = {},
): SceneToolbarProps {
  return {
    tool: 'select',
    role: 'floor',
    selection: null,
    canSelectAll: true,
    canInvertSelection: true,
    onToolChange: vi.fn(),
    onRoleChange: vi.fn(),
    onSelectAll: vi.fn(),
    onInvertSelection: vi.fn(),
    onClearSelection: vi.fn(),
    onDeleteSelection: vi.fn(),
    canGroup: false,
    canUngroup: false,
    onGroupSelection: vi.fn(),
    onUngroupSelection: vi.fn(),
    canUndo: true,
    canRedo: false,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    zoom: 1,
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onZoomFit: vi.fn(),
    onZoomTo: vi.fn(),
    knifeMode: 'split',
    onKnifeModeChange: vi.fn(),
    knifeWindowSize: 1,
    onKnifeWindowSizeChange: vi.fn(),
    labelSize: 1,
    onLabelSizeChange: vi.fn(),
    labelOpacity: 1,
    onLabelOpacityChange: vi.fn(),
    tokenKind: 'enemy',
    onTokenKindChange: vi.fn(),
    tokenSize: 1,
    onTokenSizeChange: vi.fn(),
    curveClosed: true,
    onCurveClosedChange: vi.fn(),
    ...overrides,
  };
}

export function renderToolbar(overrides: Partial<SceneToolbarProps> = {}) {
  const props = toolbarProps(overrides);
  const rendered = render(createElement(SceneToolbar, props));
  return { props, ...rendered };
}
