// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import {
  SceneToolbar,
  type SceneToolbarProps,
} from '@/components/scene/scene-toolbar';
import { translations } from '@/lib/i18n/translations';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE TOOLBAR STAGE 2 ─────────────────────────────────────
 * Вторая строка новых инструментов: у руки — пресеты масштаба вместо дубля
 * «Вписать»/«100%», у кривой — поверхности и переключатель «Замкнуть
 * контур» (по умолчанию включён), у ножа — режимы «Разрезать»/«Окно», ширина
 * проёма, подсказка и масштаб; у «Выбора»/«Рамки» — кнопки
 * группировки/разгруппировки с доступностью по выделению. Тексты замоканы
 * ключами.
 */

const SELECTED_TOKEN: SceneSelection = {
  kind: 'token',
  id: 'tk_AAAAAAAAAA',
};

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

  it('knife: режимы «Разрезать»/«Окно», размер проёма и подсказка во второй строке', () => {
    const { props, rerender } = setup({ tool: 'knife', zoom: 1.25 });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.toolKnife');
    const split = screen.getByTestId('scene-knife-mode-split');
    const windowMode = screen.getByTestId('scene-knife-mode-window');
    expect(split).toHaveAttribute('aria-pressed', 'true');
    expect(windowMode).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('scene-knife-hint')).toHaveTextContent(
      'scenes.knifeHint',
    );
    // Размер проёма показывается только в режиме «Окно».
    expect(screen.queryByTestId('scene-knife-window-size')).toBeNull();
    expect(screen.queryByTestId('scene-knife-window-1')).toBeNull();
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();
    expect(screen.queryByTestId('scene-select-all')).toBeNull();
    expect(screen.queryByTestId('scene-curve-closed')).toBeNull();
    expect(context).toContainElement(screen.getByTestId('scene-zoom-in'));
    expect(screen.getByTestId('scene-zoom-value')).toHaveTextContent('125%');
    fireEvent.click(screen.getByTestId('scene-zoom-in'));
    expect(props.onZoomIn).toHaveBeenCalledTimes(1);
    fireEvent.click(windowMode);
    expect(props.onKnifeModeChange).toHaveBeenLastCalledWith('window');

    rerender(
      createElement(SceneToolbar, {
        ...props,
        tool: 'knife',
        zoom: 1.25,
        knifeMode: 'window',
        knifeWindowSize: 2,
      }),
    );
    expect(screen.getByTestId('scene-knife-mode-window')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-knife-mode-split')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-knife-hint')).toHaveTextContent(
      'scenes.knifeWindowHint',
    );
    expect(screen.getByTestId('scene-knife-window-size')).toHaveTextContent(
      'scenes.knifeWindowSize',
    );
    for (const size of [1, 2, 3]) {
      expect(
        screen.getByTestId(`scene-knife-window-${size}`),
      ).toBeInTheDocument();
    }
    expect(screen.getByTestId('scene-knife-window-2')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-knife-window-1')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    for (const size of [1, 2, 3] as const) {
      fireEvent.click(screen.getByTestId(`scene-knife-window-${size}`));
      expect(props.onKnifeWindowSizeChange).toHaveBeenLastCalledWith(size);
    }
    fireEvent.click(screen.getByTestId('scene-knife-mode-split'));
    expect(props.onKnifeModeChange).toHaveBeenLastCalledWith('split');
  });
});

describe('пресеты масштаба во второй строке «Руки»', () => {
  it('hand: пресеты 25/50/100/150/200 с активным и zoomTo, без дубля «Вписать»', () => {
    const { props, rerender } = setup({
      tool: 'hand',
      zoom: 1,
      selection: SELECTED_TOKEN,
    });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.toolbarZoom');
    expect(context).toContainElement(
      screen.getByText('scenes.handZoomPresets'),
    );
    for (const percent of [25, 50, 100, 150, 200]) {
      expect(context).toContainElement(
        screen.getByTestId(`scene-hand-zoom-${percent}`),
      );
    }
    expect(screen.getByTestId('scene-hand-zoom-100')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const percent of [25, 50, 150, 200]) {
      expect(screen.getByTestId(`scene-hand-zoom-${percent}`)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }
    // Дубля «Вписать»/«100%» в руке нет; «Вписать» остаётся в zoom-секции.
    expect(screen.queryByTestId('scene-context-zoom-fit')).toBeNull();
    expect(screen.queryByTestId('scene-context-zoom-reset')).toBeNull();
    expect(screen.getByTestId('scene-zoom-fit')).toBeInTheDocument();
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();
    expect(screen.queryByTestId('scene-select-all')).toBeNull();

    fireEvent.click(screen.getByTestId('scene-hand-zoom-150'));
    expect(props.onZoomTo).toHaveBeenLastCalledWith(150);
    fireEvent.click(screen.getByTestId('scene-hand-zoom-25'));
    expect(props.onZoomTo).toHaveBeenLastCalledWith(25);
    expect(props.onZoomFit).not.toHaveBeenCalled();

    // Активный пресет следует за округлённым зумом.
    rerender(
      createElement(SceneToolbar, { ...props, tool: 'hand', zoom: 1.5 }),
    );
    expect(screen.getByTestId('scene-hand-zoom-150')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-hand-zoom-100')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    rerender(
      createElement(SceneToolbar, { ...props, tool: 'hand', zoom: 0.25 }),
    );
    expect(screen.getByTestId('scene-hand-zoom-25')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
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

describe('подсказки и тосты ножа: тексты обеих локалей', () => {
  it('Window упоминает заливки/щель; есть отмена сбоя и подпись дуги', () => {
    const en = translations.en;
    const ru = translations.ru;
    // EN-подсказка сохраняет фразу «cut an opening» и объясняет щель в заливке.
    expect(en['scenes.knifeWindowHint']).toContain('cut an opening');
    expect(en['scenes.knifeWindowHint']).toContain('fill');
    expect(en['scenes.knifeWindowHint']).toContain('gap');
    // RU-подсказка говорит про заливку и щель.
    expect(ru['scenes.knifeWindowHint']).toContain('заливк');
    expect(ru['scenes.knifeWindowHint']).toContain('щель');
    // Тост отмены при геометрическом сбое — есть в обеих локалях.
    expect(en['scenes.knifeGeometryFailed']).toMatch(/geometry|shape/);
    expect(ru['scenes.knifeGeometryFailed']).toMatch(/геометр/);
    for (const dictionary of [en, ru]) {
      expect(dictionary['scenes.knifeGeometryFailed'].length).toBeGreaterThan(
        20,
      );
      expect(dictionary['scenes.knifeNothing'].length).toBeGreaterThan(0);
    }
    // Подпись вида «Дуга»/«Arc» для панели свойств.
    expect(en['scenes.kindArc']).toBe('Arc');
    expect(ru['scenes.kindArc']).toBe('Дуга');
  });
});
