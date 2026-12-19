// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type { SceneView } from '@/components/scene/scene-editor-types';
import {
  addPrimitive,
  addToken,
  makePath,
  makeRect,
  makeToken,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS GROUPS ────────────────────────────────────────
 * Групповое выделение в канвасе: клик по участнику выбирает всю группу,
 * двойной/Ctrl-клик — только элемент, Shift переключает группу (Ctrl+Shift —
 * участника), drag по участнику двигает группу, рамка расширяет попавшее до
 * групп до union/subtract. Ориентированная рамка с ручками есть у одиночной
 * фигуры вне группы (включая кривую) и у полной группы; одиночный участник
 * группы и множественное выделение ручек не получают.
 */

const VIEW: SceneView = { zoom: 1, panX: 0, panY: 0 };
const CANVAS_RECT = {
  left: 0,
  top: 0,
  right: 800,
  bottom: 600,
  width: 800,
  height: 600,
  x: 0,
  y: 0,
  toJSON: () => ({}),
} as DOMRect;

const GROUP_ID = 'grp_AAAAAAAAAA';
const A_ID = 'sp_AAAAAAAAAA';
const B_ID = 'sp_BBBBBBBBBB';
const C_ID = 'sp_CCCCCCCCCC';
const TOKEN_ID = 'tk_AAAAAAAAAA';

function groupedScene(withGroup = true): SceneRecord {
  const a = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: A_ID,
    ...(withGroup ? { groupId: GROUP_ID } : {}),
  };
  const b = {
    ...makeRect(TEST_SCENE_GRID, { x: 6, y: 2 }, { x: 8, y: 4 }, 'floor')!,
    id: B_ID,
    ...(withGroup ? { groupId: GROUP_ID } : {}),
  };
  const c = {
    ...makeRect(TEST_SCENE_GRID, { x: 12, y: 10 }, { x: 14, y: 12 }, 'floor')!,
    id: C_ID,
  };
  const token = {
    ...makeToken(
      TEST_SCENE_GRID,
      { x: 10, y: 10 },
      { label: 'Mira', kind: 'pc' },
    ),
    id: TOKEN_ID,
  };
  return addToken(
    addPrimitive(addPrimitive(addPrimitive(makeTestScene(), a), b), c),
    token,
  );
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute('data-testid') === 'scene-canvas'
        ? CANVAS_RECT
        : ({ ...CANVAS_RECT, width: 0, height: 0 } as DOMRect);
    },
  );
  Element.prototype.setPointerCapture = vi.fn(() => undefined);
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function clientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, VIEW);
}

function pointer(
  type: 'down' | 'move' | 'up',
  cellX: number,
  cellY: number,
  extra: Record<string, unknown> = {},
) {
  const canvas = screen.getByTestId('scene-canvas');
  const point = clientPoint(cellX, cellY);
  fireEvent[`pointer${type[0].toUpperCase()}${type.slice(1)}` as 'pointerDown'](
    canvas,
    {
      button: 0,
      buttons: type === 'up' ? 0 : 1,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: point.left,
      clientY: point.top,
      ...extra,
    },
  );
}

function renderCanvas(
  scene: SceneRecord,
  overrides: Partial<Parameters<typeof SceneCanvas>[0]> = {},
) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  render(
    createElement(SceneCanvas, {
      scene,
      tool: 'select',
      role: 'floor',
      selection: null,
      view: VIEW,
      readOnly: false,
      onChange,
      onSelect,
      onViewChange: vi.fn(),
      ...overrides,
    }),
  );
  return { onChange, onSelect };
}

describe('клик по участнику группы', () => {
  it('выбирает всю группу, а по одиночной фигуре — только её', () => {
    const { onSelect } = renderCanvas(groupedScene());
    pointer('down', 3, 3);
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });
    pointer('up', 3, 3);

    pointer('down', 13, 11);
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [C_ID],
    });
  });

  it('двойной клик выбирает только элемент группы', () => {
    const { onSelect } = renderCanvas(groupedScene());
    pointer('down', 3, 3);
    pointer('up', 3, 3);
    const point = clientPoint(3, 3);
    fireEvent.doubleClick(screen.getByTestId('scene-canvas'), {
      clientX: point.left,
      clientY: point.top,
    });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID],
    });
    expect(screen.getByTestId('scene-shape-editor')).toBeInTheDocument();
  });

  it('Ctrl/Cmd+клик выбирает только элемент, не разворачивая группу', () => {
    const { onSelect } = renderCanvas(groupedScene());
    pointer('down', 3, 3, { ctrlKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID],
    });
    pointer('up', 3, 3);

    pointer('down', 3, 3, { metaKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID],
    });
  });
});

describe('Shift+клик и рамка с группами', () => {
  it('Shift переключает группу целиком, Ctrl+Shift — только участника', () => {
    const first = renderCanvas(groupedScene());
    pointer('down', 3, 3, { shiftKey: true });
    expect(first.onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });

    cleanup();
    const second = renderCanvas(groupedScene(), {
      selection: { kind: 'primitive', ids: [A_ID, B_ID] },
    });
    pointer('down', 3, 3, { shiftKey: true });
    expect(second.onSelect).toHaveBeenLastCalledWith(null);

    cleanup();
    const third = renderCanvas(groupedScene());
    pointer('down', 3, 3, { shiftKey: true, ctrlKey: true });
    expect(third.onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID],
    });
  });

  it('Shift+клик сохраняет выбранные токены', () => {
    const { onSelect } = renderCanvas(groupedScene(), {
      selection: { kind: 'token', id: TOKEN_ID },
    });
    pointer('down', 3, 3, { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'mixed',
      primitiveIds: [A_ID, B_ID],
      tokenIds: [TOKEN_ID],
    });
  });

  it('рамка, задевшая участника, добавляет всю группу', () => {
    const { onSelect } = renderCanvas(groupedScene(), { tool: 'marquee' });
    pointer('down', 1.5, 1.5);
    pointer('move', 5, 5);
    pointer('up', 5, 5);
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [A_ID, B_ID],
    });
  });

  it('Shift-рамка добавляет группу к токену, Alt-рамка вычитает группу', () => {
    const { onSelect } = renderCanvas(groupedScene(), {
      tool: 'marquee',
      selection: { kind: 'token', id: TOKEN_ID },
    });
    pointer('down', 1.5, 1.5);
    pointer('move', 5, 5);
    pointer('up', 5, 5, { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'mixed',
      primitiveIds: [A_ID, B_ID],
      tokenIds: [TOKEN_ID],
    });

    cleanup();
    const second = renderCanvas(groupedScene(), {
      tool: 'marquee',
      selection: { kind: 'primitive', ids: [A_ID, B_ID, C_ID] },
    });
    pointer('down', 1.5, 1.5);
    pointer('move', 5, 5);
    pointer('up', 5, 5, { altKey: true });
    expect(second.onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [C_ID],
    });
  });
});

describe('drag по участнику и ручки масштаба', () => {
  it('перетаскивание участника двигает всю группу одним onChange', () => {
    const { onChange } = renderCanvas(groupedScene());
    pointer('down', 3, 3);
    pointer('move', 5, 3);
    pointer('up', 5, 3);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    const moved = Object.fromEntries(
      next.primitives.map((primitive) => [
        primitive.id,
        primitive.kind === 'rect' ? primitive.x : null,
      ]),
    );
    expect(moved[A_ID]).toBe(4);
    expect(moved[B_ID]).toBe(8);
    expect(moved[C_ID]).toBe(12);
  });

  it('рамка и ручки есть у rect и полной группы; у кривой — ручки вершин; у одиночного участника — нет', () => {
    const base = groupedScene();
    const path = makePath(
      TEST_SCENE_GRID,
      [
        { x: 16, y: 12 },
        { x: 18, y: 13 },
      ],
      { role: 'wall', closed: false },
    );
    const withPath = addPrimitive(base, path);

    // Полная группа: мировой AABB, 4 угла и поворот; рамка вместо selection.
    renderCanvas(base, {
      selection: { kind: 'primitive', ids: [A_ID, B_ID] },
    });
    expect(screen.getAllByTestId('scene-transform-frame')).toHaveLength(1);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 320,80 320,160 80,160');
    expect(screen.getAllByTestId('scene-resize-handle')).toHaveLength(4);
    expect(screen.getAllByTestId('scene-rotate-handle')).toHaveLength(1);
    expect(screen.queryAllByTestId('primitive-selection')).toHaveLength(0);

    // Одиночная фигура вне группы (rect) получает ориентированную рамку.
    cleanup();
    renderCanvas(withPath, {
      selection: { kind: 'primitive', ids: [C_ID] },
    });
    expect(screen.getAllByTestId('scene-resize-handle')).toHaveLength(4);
    expect(screen.queryAllByTestId('primitive-selection')).toHaveLength(0);

    // Кривая (polygon/polyline/path/arc) — только ручки вершин, без рамки.
    cleanup();
    renderCanvas(withPath, {
      selection: { kind: 'primitive', ids: [path.id] },
    });
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
    // makePath из двух точек — кубика C: 2 якоря + 2 контрольные точки.
    expect(screen.getAllByTestId('scene-vertex-handle')).toHaveLength(4);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);

    // Одиночный участник группы (Ctrl+клик) ручек не получает.
    cleanup();
    renderCanvas(base, {
      selection: { kind: 'primitive', ids: [A_ID] },
    });
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-rotate-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);
  });
});

describe('контекстное меню группы', () => {
  it('ПКМ по выделению открывает Group/Ungroup и вызывает действия контроллера', () => {
    const onGroupSelection = vi.fn();
    const onUngroupSelection = vi.fn();
    renderCanvas(groupedScene(false), {
      onGroupSelection,
      onUngroupSelection,
      selection: { kind: 'primitive', ids: [A_ID, B_ID] },
    });
    const point = clientPoint(3, 3);
    fireEvent.contextMenu(screen.getByTestId('scene-canvas'), {
      clientX: point.left,
      clientY: point.top,
    });
    const group = screen.getByTestId('scene-context-menu-group');
    expect(group).toBeEnabled();
    expect(screen.queryByTestId('scene-context-menu-ungroup')).toBeNull();
    fireEvent.click(group);
    expect(onGroupSelection).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('scene-context-menu')).toBeNull();

    cleanup();
    renderCanvas(groupedScene(), {
      onGroupSelection,
      onUngroupSelection,
      selection: { kind: 'primitive', ids: [A_ID, B_ID] },
    });
    const second = clientPoint(3, 3);
    fireEvent.contextMenu(screen.getByTestId('scene-canvas'), {
      clientX: second.left,
      clientY: second.top,
    });
    expect(screen.getByTestId('scene-context-menu-group')).toBeDisabled();
    fireEvent.click(screen.getByTestId('scene-context-menu-ungroup'));
    expect(onUngroupSelection).toHaveBeenCalledTimes(1);
  });
});
