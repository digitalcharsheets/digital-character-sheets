// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { SceneToolbar } from '@/components/scene/scene-toolbar';
import type { SceneTokenKind, SceneTokenSize } from '@/lib/scene';

import {
  arcPrimitive,
  polygonPrimitive,
  rectPrimitive,
} from '@tests/support/scene-affine-fixtures';
import { renderToolbar as setup } from '@tests/support/scene-toolbar-props';
import { A, sceneWith } from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE TOOLBAR ──────────────────────────────────────────────
 * Секции с разделителями, иконки инструментов/ролей и динамическая вторая
 * строка: действия выделения, пресеты масштаба у руки, поверхности у форм,
 * размер/прозрачность у метки, вид/размер у токена. Тексты замоканы ключами.
 */

const SELECTED_TOKEN: SceneSelection = {
  kind: 'token',
  id: 'tk_AAAAAAAAAA',
};

function iconClass(testId: string): string {
  return (
    screen.getByTestId(testId).querySelector('svg')?.getAttribute('class') ?? ''
  );
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  // Radix Popper (InfoTip) измеряет якорь через ResizeObserver, которого нет
  // в jsdom.
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('секции и иконки', () => {
  it('сохраняет role=toolbar и делит инструменты на пять секций с разделителями', () => {
    setup();
    expect(
      screen.getByRole('toolbar', { name: 'scenes.title' }),
    ).toBeInTheDocument();
    for (const section of [
      'interaction',
      'shapes',
      'token',
      'history',
      'zoom',
    ]) {
      expect(
        screen.getByTestId(`scene-toolbar-section-${section}`),
      ).toBeInTheDocument();
    }
    expect(screen.getAllByRole('separator')).toHaveLength(4);
    expect(
      screen.getByTestId('scene-toolbar-section-interaction'),
    ).toContainElement(screen.getByTestId('scene-tool-select'));
    expect(screen.getByTestId('scene-toolbar-section-shapes')).toContainElement(
      screen.getByTestId('scene-tool-polygon'),
    );
    expect(screen.getByTestId('scene-toolbar-section-token')).toContainElement(
      screen.getByTestId('scene-tool-token'),
    );
    expect(
      screen.getByTestId('scene-toolbar-section-history'),
    ).toContainElement(screen.getByTestId('scene-undo'));
    expect(screen.getByTestId('scene-toolbar-section-zoom')).toContainElement(
      screen.getByTestId('scene-zoom-in'),
    );
  });

  it('рисует заданные иконки инструментов, ролей и истории/масштаба', () => {
    setup({ tool: 'rect' });
    expect(iconClass('scene-tool-marquee')).toContain('lucide-box-select');
    expect(iconClass('scene-tool-polygon')).toContain('lucide-pentagon');
    expect(iconClass('scene-tool-line')).toContain('lucide-minus');
    expect(iconClass('scene-tool-curve')).toContain('lucide-spline');
    expect(iconClass('scene-tool-knife')).toContain('lucide-slice');
    expect(iconClass('scene-tool-rect')).toContain('lucide-square');
    expect(iconClass('scene-tool-ellipse')).toContain('lucide-circle');
    expect(iconClass('scene-tool-label')).toContain('lucide-tag');
    expect(iconClass('scene-tool-token')).toContain('lucide-user-round');
    expect(iconClass('scene-undo')).toContain('lucide-undo-2');
    expect(iconClass('scene-redo')).toContain('lucide-redo-2');
    expect(iconClass('scene-zoom-in')).toContain('lucide-zoom-in');
    expect(iconClass('scene-zoom-out')).toContain('lucide-zoom-out');
    expect(iconClass('scene-zoom-fit')).toContain('lucide-maximize-2');
    // Роли: каждая со своей иконкой, а не общим треугольником/волной.
    expect(iconClass('scene-role-floor')).toContain('lucide-layout-grid');
    expect(iconClass('scene-role-wall')).toContain('lucide-brick-wall');
    expect(iconClass('scene-role-door')).toContain('lucide-door-open');
    expect(iconClass('scene-role-water')).toContain('lucide-waves');
    expect(iconClass('scene-role-hazard')).toContain('lucide-triangle-alert');
    expect(iconClass('scene-role-decor')).toContain('lucide-flower-2');
  });

  it('переключает инструменты, историю и масштаб', () => {
    const { props } = setup({ tool: 'marquee', zoom: 1.25 });
    expect(screen.getByTestId('scene-tool-marquee')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-tool-select')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('125%')).toBeInTheDocument();
    expect(screen.getByTestId('scene-zoom-value')).toHaveTextContent('125%');
    expect(screen.getByTestId('scene-undo')).toBeEnabled();
    expect(screen.getByTestId('scene-redo')).toBeDisabled();

    fireEvent.click(screen.getByTestId('scene-tool-hand'));
    expect(props.onToolChange).toHaveBeenCalledWith('hand');
    fireEvent.click(screen.getByTestId('scene-undo'));
    expect(props.onUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('scene-zoom-in'));
    fireEvent.click(screen.getByTestId('scene-zoom-out'));
    fireEvent.click(screen.getByTestId('scene-zoom-fit'));
    expect(props.onZoomIn).toHaveBeenCalledTimes(1);
    expect(props.onZoomOut).toHaveBeenCalledTimes(1);
    expect(props.onZoomFit).toHaveBeenCalledTimes(1);
  });
});

describe('динамическая вторая строка', () => {
  it('select/marquee: действия выделения, «Удалить» только при выделении', () => {
    const { props, rerender } = setup({ tool: 'select' });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.selectionActions');
    expect(
      screen.getByRole('button', { name: 'scenes.selectAll' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'scenes.invertSelection' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'scenes.deselect' }),
    ).toBeDisabled();
    expect(screen.queryByTestId('scene-delete-selection')).toBeNull();
    // Поверхностей в контексте выбора нет.
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();

    fireEvent.click(screen.getByTestId('scene-select-all'));
    fireEvent.click(screen.getByTestId('scene-invert-selection'));
    expect(props.onSelectAll).toHaveBeenCalledTimes(1);
    expect(props.onInvertSelection).toHaveBeenCalledTimes(1);

    rerender(
      createElement(SceneToolbar, {
        ...props,
        tool: 'marquee',
        selection: SELECTED_TOKEN,
        canSelectAll: false,
      }),
    );
    const contextAfter = screen.getByTestId('scene-toolbar-context');
    expect(contextAfter).toHaveAttribute(
      'aria-label',
      'scenes.selectionActions',
    );
    expect(screen.getByTestId('scene-select-all')).toBeDisabled();
    expect(screen.getByTestId('scene-clear-selection')).toBeEnabled();
    const deleteButton = screen.getByTestId('scene-delete-selection');
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);
    fireEvent.click(screen.getByTestId('scene-clear-selection'));
    expect(props.onDeleteSelection).toHaveBeenCalledTimes(1);
    expect(props.onClearSelection).toHaveBeenCalledTimes(1);
  });

  it('select: без объектов выбрать всё и инвертировать нельзя', () => {
    setup({ tool: 'select', canSelectAll: false, canInvertSelection: false });
    expect(screen.getByTestId('scene-select-all')).toBeDisabled();
    expect(screen.getByTestId('scene-invert-selection')).toBeDisabled();
  });

  it('формы: шесть ролей поверхности и выбранная роль', () => {
    const { props, rerender } = setup({ tool: 'rect', role: 'water' });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.roleLabel');
    for (const role of ['floor', 'wall', 'door', 'water', 'hazard', 'decor']) {
      expect(screen.getByTestId(`scene-role-${role}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('scene-role-water')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-role-floor')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByTestId('scene-select-all')).toBeNull();
    fireEvent.click(screen.getByTestId('scene-role-decor'));
    expect(props.onRoleChange).toHaveBeenCalledWith('decor');

    rerender(
      createElement(SceneToolbar, { ...props, tool: 'ellipse', role: 'water' }),
    );
    expect(screen.getByTestId('scene-role-water')).toBeInTheDocument();
    rerender(
      createElement(SceneToolbar, { ...props, tool: 'polygon', role: 'water' }),
    );
    expect(screen.getByTestId('scene-role-water')).toBeInTheDocument();
    rerender(
      createElement(SceneToolbar, { ...props, tool: 'line', role: 'water' }),
    );
    expect(screen.getByTestId('scene-role-water')).toBeInTheDocument();
  });

  it('label: размер S/M/L и прозрачность 100/75/50% для новых меток', () => {
    const { props } = setup({
      tool: 'label',
      labelSize: 0.75,
      labelOpacity: 0.75,
    });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.toolLabel');
    expect(screen.getByTestId('scene-label-size-s')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-label-size-m')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-label-size-l')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-label-opacity-100')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByTestId('scene-label-opacity-75')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-label-opacity-50')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();

    fireEvent.click(screen.getByTestId('scene-label-size-l'));
    fireEvent.click(screen.getByTestId('scene-label-opacity-50'));
    expect(props.onLabelSizeChange).toHaveBeenCalledWith(1.5);
    expect(props.onLabelOpacityChange).toHaveBeenCalledWith(0.5);
  });

  it('token: вид Игрок/НПС/Враг и размер 1/2/3 для новых токенов', () => {
    const kindCases: Array<[string, SceneTokenKind]> = [
      ['pc', 'pc'],
      ['npc', 'npc'],
      ['enemy', 'enemy'],
    ];
    const sizeCases: Array<[string, SceneTokenSize]> = [
      ['1', 1],
      ['2', 2],
      ['3', 3],
    ];
    const { props } = setup({ tool: 'token', tokenKind: 'pc', tokenSize: 2 });
    const context = screen.getByTestId('scene-toolbar-context');
    expect(context).toHaveAttribute('aria-label', 'scenes.toolToken');
    expect(screen.getByTestId('scene-token-kind-pc')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('scene-token-size-2')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Размеры подписаны единообразно 1×1/2×2/3×3 (ключи словаря).
    expect(screen.getByTestId('scene-token-size-1')).toHaveTextContent(
      'scenes.size1',
    );
    expect(screen.getByTestId('scene-token-size-2')).toHaveTextContent(
      'scenes.size2',
    );
    expect(screen.getByTestId('scene-token-size-3')).toHaveTextContent(
      'scenes.size3',
    );
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();
    expect(screen.queryByTestId('scene-select-all')).toBeNull();

    for (const [suffix, kind] of kindCases) {
      fireEvent.click(screen.getByTestId(`scene-token-kind-${suffix}`));
      expect(props.onTokenKindChange).toHaveBeenLastCalledWith(kind);
    }
    for (const [suffix, size] of sizeCases) {
      fireEvent.click(screen.getByTestId(`scene-token-size-${suffix}`));
      expect(props.onTokenSizeChange).toHaveBeenLastCalledWith(size);
    }
  });
});

describe('подсказка ручек вершин во второй строке', () => {
  it('одиночный polygon/arc показывает InfoTip с vertexHint/arcHint; rect и без выделения — нет', async () => {
    const polygon = sceneWith(polygonPrimitive({ id: A, holes: [] }));
    setup({
      scene: polygon,
      selection: { kind: 'primitive', ids: [A] },
    });
    const context = screen.getByTestId('scene-toolbar-context');
    const trigger = screen.getByTestId('scene-vertex-hint');
    expect(context).toContainElement(trigger);
    expect(trigger).toHaveAttribute('aria-label', 'scenes.vertexHandlesLabel');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // Длинный текст не лежит в строке: он раскрывается поповером.
    expect(screen.queryByTestId('scene-vertex-hint-content')).toBeNull();

    fireEvent.click(trigger);
    expect(
      await screen.findByTestId('scene-vertex-hint-content'),
    ).toHaveTextContent('scenes.vertexHint');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    cleanup();
    setup({
      scene: sceneWith(arcPrimitive({ id: A })),
      selection: { kind: 'primitive', ids: [A] },
    });
    const arcTrigger = screen.getByTestId('scene-vertex-hint');
    fireEvent.click(arcTrigger);
    expect(
      await screen.findByTestId('scene-vertex-hint-content'),
    ).toHaveTextContent('scenes.arcHint');

    cleanup();
    setup({
      scene: sceneWith(rectPrimitive({ id: A })),
      selection: { kind: 'primitive', ids: [A] },
    });
    expect(screen.queryByTestId('scene-vertex-hint')).toBeNull();

    cleanup();
    setup({ selection: null });
    expect(screen.queryByTestId('scene-vertex-hint')).toBeNull();
  });
});

describe('readOnly', () => {
  it('прячет вторую строку и выключает кнопки тулбара', () => {
    setup({ readOnly: true, selection: SELECTED_TOKEN });
    expect(screen.queryByTestId('scene-toolbar-context')).toBeNull();
    expect(screen.queryByTestId('scene-role-floor')).toBeNull();
    for (const testId of [
      'scene-tool-select',
      'scene-tool-hand',
      'scene-tool-marquee',
      'scene-tool-rect',
      'scene-tool-curve',
      'scene-tool-knife',
      'scene-undo',
      'scene-zoom-in',
      'scene-zoom-fit',
    ]) {
      expect(screen.getByTestId(testId)).toBeDisabled();
    }
  });
});
