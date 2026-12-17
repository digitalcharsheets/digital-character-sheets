// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SceneToolbar,
  type SceneToolbarProps,
} from '@/components/scene/scene-toolbar';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE TOOLBAR STAGE 2 ─────────────────────────────────────
 * Вторая строка новых инструментов: у кривой — поверхности и переключатель
 * «Замкнуть контур» (по умолчанию включён), у ножа — подсказка и масштаб;
 * у «Выбора»/«Рамки» — кнопки группировки/разгруппировки с доступностью по
 * выделению. Тексты замоканы ключами.
 */

function setup(overrides: Partial<SceneToolbarProps> = {}) {
  const props: SceneToolbarProps = {
    tool: 'curve',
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
    canUndo: false,
    canRedo: false,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    zoom: 1,
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onZoomFit: vi.fn(),
    onZoomReset: vi.fn(),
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
  const rendered = render(createElement(SceneToolbar, props));
  return { props, ...rendered };
}

function iconClass(testId: string): string {
  return (
    screen.getByTestId(testId).querySelector('svg')?.getAttribute('class') ?? ''
  );
}

afterEach(() => {
  cleanup();
});

describe('инструменты кривой и ножа', () => {
  it('shapes: после линии идут кривая, нож и метка; клик выбирает инструмент', () => {
    const { props } = setup({ tool: 'select' });
    const shapes = screen.getByTestId('scene-toolbar-section-shapes');
    for (const id of ['curve', 'knife', 'label']) {
      expect(shapes).toContainElement(screen.getByTestId(`scene-tool-${id}`));
    }
    expect(screen.getByTestId('scene-tool-line')).toHaveAttribute(
      'aria-label',
      'scenes.toolLine',
    );
    expect(screen.getByTestId('scene-tool-curve')).toHaveAttribute(
      'aria-label',
      'scenes.toolCurve',
    );
    expect(screen.getByTestId('scene-tool-knife')).toHaveAttribute(
      'aria-label',
      'scenes.toolKnife',
    );
    fireEvent.click(screen.getByTestId('scene-tool-curve'));
    fireEvent.click(screen.getByTestId('scene-tool-knife'));
    expect(props.onToolChange).toHaveBeenNthCalledWith(1, 'curve');
    expect(props.onToolChange).toHaveBeenNthCalledWith(2, 'knife');
  });

  it('curve: поверхности и переключатель «Замкнуть контур» включён по умолчанию', () => {
    const { props, rerender } = setup({
      tool: 'curve',
      role: 'water',
      curveClosed: true,
    });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.roleLabel');
    for (const role of ['floor', 'wall', 'door', 'water', 'hazard', 'decor']) {
      expect(screen.getByTestId(`scene-role-${role}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('scene-role-water')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const closed = screen.getByTestId('scene-curve-closed');
    expect(closed).toHaveAttribute('aria-pressed', 'true');
    expect(closed).toHaveTextContent('scenes.curveClosed');
    expect(screen.queryByTestId('scene-select-all')).toBeNull();
    expect(screen.queryByTestId('scene-group-selection')).toBeNull();

    fireEvent.click(closed);
    expect(props.onCurveClosedChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByTestId('scene-role-wall'));
    expect(props.onRoleChange).toHaveBeenCalledWith('wall');

    rerender(
      createElement(SceneToolbar, {
        ...props,
        tool: 'curve',
        role: 'water',
        curveClosed: false,
      }),
    );
    expect(screen.getByTestId('scene-curve-closed')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('knife: подсказка и масштаб во второй строке, без ролей и действий выделения', () => {
    const { props } = setup({ tool: 'knife', zoom: 1.25 });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.toolKnife');
    expect(screen.getByTestId('scene-knife-hint')).toHaveTextContent(
      'scenes.knifeHint',
    );
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();
    expect(screen.queryByTestId('scene-select-all')).toBeNull();
    expect(screen.queryByTestId('scene-curve-closed')).toBeNull();
    expect(context).toContainElement(screen.getByTestId('scene-zoom-in'));
    expect(screen.getByText('125%')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('scene-zoom-in'));
    expect(props.onZoomIn).toHaveBeenCalledTimes(1);
  });
});

describe('группировка во второй строке', () => {
  it('select: группа/разгруппировка с доступностью по выделению и вызовом действий', () => {
    const { props, rerender } = setup({
      tool: 'select',
      canGroup: false,
      canUngroup: false,
    });
    const group = screen.getByTestId('scene-group-selection');
    const ungroup = screen.getByTestId('scene-ungroup-selection');
    expect(group).toHaveTextContent('scenes.group');
    expect(ungroup).toHaveTextContent('scenes.ungroup');
    expect(group).toBeDisabled();
    expect(ungroup).toBeDisabled();
    expect(iconClass('scene-group-selection')).toContain('lucide-group');
    expect(iconClass('scene-ungroup-selection')).toContain('lucide-ungroup');

    rerender(
      createElement(SceneToolbar, {
        ...props,
        tool: 'select',
        canGroup: true,
        canUngroup: true,
      }),
    );
    expect(screen.getByTestId('scene-group-selection')).toBeEnabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toBeEnabled();
    fireEvent.click(screen.getByTestId('scene-group-selection'));
    fireEvent.click(screen.getByTestId('scene-ungroup-selection'));
    expect(props.onGroupSelection).toHaveBeenCalledTimes(1);
    expect(props.onUngroupSelection).toHaveBeenCalledTimes(1);
  });

  it('marquee: кнопки группы есть, у формы их нет', () => {
    const { props, rerender } = setup({ tool: 'marquee', canGroup: true });
    expect(screen.getByTestId('scene-group-selection')).toBeEnabled();
    expect(screen.getByTestId('scene-ungroup-selection')).toBeDisabled();

    rerender(
      createElement(SceneToolbar, {
        ...props,
        tool: 'rect',
        canGroup: true,
        canUngroup: true,
      }),
    );
    expect(screen.queryByTestId('scene-group-selection')).toBeNull();
    expect(screen.queryByTestId('scene-ungroup-selection')).toBeNull();
  });
});
