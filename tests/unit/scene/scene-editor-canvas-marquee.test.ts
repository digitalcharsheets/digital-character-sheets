// @vitest-environment jsdom
import { createElement } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  CANVAS_PADDING,
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import {
  addPrimitive,
  addToken,
  makeRect,
  makeToken,
  SCENE_CELL_PX,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS MARQUEE ───────────────────────────────────────
 * Рамка в канвасе: сырой (без снапа) старт под курсором, отдельный инструмент
 * «Рамка» поверх фигур/токенов, Shift/Alt при отпускании, отсутствие
 * контекстного меню/долгого тапа в «Рамке», а также опции новых меток и
 * токенов из второй строки тулбара.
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

const RECT_ID = 'sp_AAAAAAAAAA';
const TOKEN_ID = 'tk_AAAAAAAAAA';

function objectsScene(): SceneRecord {
  const rect = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: RECT_ID,
  };
  const token = {
    ...makeToken(TEST_SCENE_GRID, { x: 8, y: 8 }, { label: 'Guard' }),
    id: TOKEN_ID,
  };
  return addToken(addPrimitive(makeTestScene(), rect), token);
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

function clientPoint(
  cellX: number,
  cellY: number,
  view: SceneView = VIEW,
): { left: number; top: number } {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, view);
}

function pointer(
  type: 'down' | 'move' | 'up',
  cellX: number,
  cellY: number,
  extra: Record<string, unknown> = {},
  view: SceneView = VIEW,
) {
  const canvas = screen.getByTestId('scene-canvas');
  const point = clientPoint(cellX, cellY, view);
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

function drag(
  from: [number, number],
  to: [number, number],
  upExtra: Record<string, unknown> = {},
) {
  pointer('down', from[0], from[1]);
  pointer('move', to[0], to[1]);
  pointer('up', to[0], to[1], upExtra);
}

function marqueeRectStyle() {
  const element = screen.getByTestId('scene-marquee');
  return {
    left: parseFloat(element.style.left),
    top: parseFloat(element.style.top),
    width: parseFloat(element.style.width),
    height: parseFloat(element.style.height),
  };
}

/**
 * Ожидаемые координаты рамки внутри трансформированного inner-div:
 * сетка вписана с `fit`/letterbox, поэтому `left = (offsetX - pad) + cell*40*fit`;
 * zoom/pan применяет родительский transform и в style не входит.
 */
function innerMarqueePoint(
  cellX: number,
  cellY: number,
): { left: number; top: number; fit: number } {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return {
    left:
      metrics.offsetX - CANVAS_PADDING + cellX * SCENE_CELL_PX * metrics.fit,
    top: metrics.offsetY - CANVAS_PADDING + cellY * SCENE_CELL_PX * metrics.fit,
    fit: metrics.fit,
  };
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('рамка в «Выборе»: сырой старт под курсором', () => {
  it('старт и текущая точка не снапятся и не зависят от зума/панорамы', () => {
    const view = { zoom: 1.5, panX: 32, panY: -18 };
    const { onSelect } = renderCanvas(objectsScene(), { view });
    // Фикстура 24×16 в контейнере 800×600 вписывается с fit<1 и letterbox:
    // без поправки на fit/offset рамка уезжала бы от курсора.
    const origin = innerMarqueePoint(1.25, 1.75);
    expect(origin.fit).toBeLessThan(1);
    // Старт на пустом месте (левее фигуры): в «Выборе» объект под курсором
    // начал бы перетаскивание, а не рамку.
    const start = clientPoint(1.25, 1.75, view);
    fireEvent.pointerDown(screen.getByTestId('scene-canvas'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: start.left,
      clientY: start.top,
    });
    // Снап сдвинул бы старт к 1.5/2.0; старые координаты без fit — к
    // (50, 70) вместо (40.2, 85.0), то есть мимо курсора.
    expect(marqueeRectStyle()).toMatchObject({
      left: expect.closeTo(origin.left, 2),
      top: expect.closeTo(origin.top, 2),
      width: 0,
      height: 0,
    });

    const end = clientPoint(5.75, 4.25, view);
    fireEvent.pointerMove(screen.getByTestId('scene-canvas'), {
      buttons: 1,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: end.left,
      clientY: end.top,
    });
    expect(marqueeRectStyle().width).toBeCloseTo(
      4.5 * SCENE_CELL_PX * origin.fit,
      2,
    );
    expect(marqueeRectStyle().height).toBeCloseTo(
      2.5 * SCENE_CELL_PX * origin.fit,
      2,
    );

    fireEvent.pointerUp(screen.getByTestId('scene-canvas'), {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: end.left,
      clientY: end.top,
    });
    expect(screen.queryByTestId('scene-marquee')).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [RECT_ID],
    });
  });

  it('в «Выборе» рамка по-прежнему заменяет выделение без модификаторов', () => {
    const current: SceneSelection = { kind: 'token', id: TOKEN_ID };
    const { onSelect } = renderCanvas(objectsScene(), { selection: current });
    drag([1.5, 1.5], [5, 5], { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith({
      kind: 'primitive',
      ids: [RECT_ID],
    });
  });
});

describe('инструмент «Рамка»', () => {
  it('тянется поверх токена, не двигает и не выбирает его до отпускания', () => {
    const { onChange, onSelect } = renderCanvas(objectsScene(), {
      tool: 'marquee',
    });
    const canvas = screen.getByTestId('scene-canvas');
    expect(canvas.className).toContain('cursor-crosshair');

    pointer('down', 8.5, 8.5);
    expect(screen.getByTestId('scene-marquee')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();

    pointer('move', 9.25, 9.25);
    pointer('up', 9.25, 9.25);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({ kind: 'token', id: TOKEN_ID });
  });

  it('рамка поверх фигуры и токена даёт mixed-выделение', () => {
    const { onSelect, onChange } = renderCanvas(objectsScene(), {
      tool: 'marquee',
    });
    drag([1.5, 1.5], [9.5, 9.5]);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'mixed',
      primitiveIds: [RECT_ID],
      tokenIds: [TOKEN_ID],
    });
  });

  it('Shift при отпускании добавляет попавшее к текущему выделению', () => {
    const current: SceneSelection = { kind: 'primitive', ids: [RECT_ID] };
    const { onSelect } = renderCanvas(objectsScene(), {
      tool: 'marquee',
      selection: current,
    });
    drag([7.5, 7.5], [9.5, 9.5], { shiftKey: true });
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'mixed',
      primitiveIds: [RECT_ID],
      tokenIds: [TOKEN_ID],
    });
  });

  it('Alt при отпускании вычитает попавшее и сохраняет вид остатка', () => {
    const current: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [RECT_ID],
      tokenIds: [TOKEN_ID],
    };
    const { onSelect } = renderCanvas(objectsScene(), {
      tool: 'marquee',
      selection: current,
    });
    // Рамка захватывает только фигуру: остаётся один токен — kind token.
    drag([1.5, 1.5], [5, 5], { altKey: true });
    expect(onSelect).toHaveBeenCalledWith({ kind: 'token', id: TOKEN_ID });
  });

  it('пустая рамка: без модификаторов снимает выделение, Shift/Alt сохраняют', () => {
    const current: SceneSelection = { kind: 'token', id: TOKEN_ID };
    const { onSelect } = renderCanvas(objectsScene(), {
      tool: 'marquee',
      selection: current,
    });
    drag([20, 12], [22, 14]);
    expect(onSelect).toHaveBeenLastCalledWith(null);

    drag([20, 12], [22, 14], { shiftKey: true });
    expect(onSelect).toHaveBeenLastCalledWith(current);

    drag([20, 12], [22, 14], { altKey: true });
    expect(onSelect).toHaveBeenLastCalledWith(current);
  });

  it('не открывает контекстное меню и не армит долгий тап', () => {
    renderCanvas(objectsScene(), {
      tool: 'marquee',
      selection: { kind: 'token', id: TOKEN_ID },
    });
    const canvas = screen.getByTestId('scene-canvas');
    expect(screen.queryByTestId('scene-context-menu-trigger')).toBeNull();
    const point = clientPoint(8.5, 8.5);
    fireEvent.contextMenu(canvas, { clientX: point.left, clientY: point.top });
    expect(screen.queryByTestId('scene-context-menu')).toBeNull();

    vi.useFakeTimers();
    fireEvent.pointerDown(canvas, {
      button: 0,
      buttons: 1,
      pointerId: 2,
      pointerType: 'touch',
      clientX: point.left,
      clientY: point.top,
    });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(screen.queryByTestId('scene-context-menu')).toBeNull();
    fireEvent.pointerUp(canvas, {
      button: 0,
      buttons: 0,
      pointerId: 2,
      pointerType: 'touch',
      clientX: point.left,
      clientY: point.top,
    });
  });
});
