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
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type { SceneView } from '@/components/scene/scene-editor-types';
import type { ScenePathPrimitive, SceneRecord } from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS CURVE ─────────────────────────────────────────
 * Инструмент «Кривая»: опорные точки кликами, замкнутый по умолчанию контур
 * (переключатель из второй строки), завершение «Готово»/Enter/двойным кликом
 * и кликом по первой точке, отмена Escape и Backspace, сброс при смене
 * инструмента. Превью и опорные точки идут через `makePath`/overlay.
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

function pointerDown(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  const point = clientFromCellPoint({ x: cellX, y: cellY }, metrics, VIEW);
  fireEvent.pointerDown(canvas, {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
  });
}

function renderCanvas(
  overrides: Partial<Parameters<typeof SceneCanvas>[0]> = {},
) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const rendered = render(
    createElement(SceneCanvas, {
      scene: makeTestScene(),
      tool: 'curve',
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
  return { onChange, onSelect, ...rendered };
}

describe('кривая: опорные точки и завершение', () => {
  it('замкнутая по умолчанию: три точки, «Готово», overlay и path', () => {
    const { onChange, onSelect } = renderCanvas({ role: 'wall' });
    const canvas = screen.getByTestId('scene-canvas');
    const done = () => screen.getByTestId('scene-polygon-done');

    pointerDown(3, 3);
    expect(canvas).toHaveAttribute('data-polygon-active', 'true');
    expect(screen.getAllByTestId('scene-contour-point')).toHaveLength(1);
    expect(done()).toBeDisabled();

    pointerDown(6, 3);
    pointerDown(6, 6);
    expect(screen.getAllByTestId('scene-contour-point')).toHaveLength(3);
    expect(screen.getByTestId('scene-contour-closing')).toBeInTheDocument();
    expect(done()).toBeEnabled();
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(done());
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(next.primitives).toHaveLength(1);
    const closed = next.primitives[0] as ScenePathPrimitive;
    expect(closed).toMatchObject({
      kind: 'path',
      role: 'wall',
      fillRule: 'evenodd',
    });
    expect(closed).not.toHaveProperty('closed');
    expect(closed).not.toHaveProperty('points');
    expect(closed).not.toHaveProperty('width');
    expect(closed.contours).toHaveLength(1);
    expect(closed.contours[0]).toMatchObject({
      closed: true,
      start: { x: 3, y: 3 },
    });
    expect(closed.contours[0].segments.map(({ type }) => type)).toEqual([
      'C',
      'C',
      'C',
    ]);
    // Замкнутый Catmull-Rom возвращается в старт последним C-сегментом.
    expect(closed.contours[0].segments[2]).toMatchObject({ x: 3, y: 3 });
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [next.primitives[0].id],
    });
    expect(canvas).not.toHaveAttribute('data-polygon-active');
    expect(screen.queryByTestId('scene-contour-overlay')).toBeNull();
  });

  it('открытая кривая: две точки, Enter, без замыкания и лишних точек', () => {
    const { onChange, onSelect } = renderCanvas({ curveClosed: false });
    pointerDown(3, 3);
    expect(screen.getByTestId('scene-polygon-done')).toBeDisabled();
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    });
    expect(onChange).not.toHaveBeenCalled();

    pointerDown(7, 4);
    expect(screen.getByTestId('scene-polygon-done')).toBeEnabled();
    expect(screen.queryByTestId('scene-contour-closing')).toBeNull();
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    const open = next.primitives[0] as ScenePathPrimitive;
    expect(open).toMatchObject({
      kind: 'path',
      role: 'floor',
      fillRule: 'evenodd',
      width: 0.24,
    });
    expect(open).not.toHaveProperty('closed');
    expect(open).not.toHaveProperty('points');
    expect(open.contours).toHaveLength(1);
    expect(open.contours[0]).toMatchObject({
      closed: false,
      start: { x: 3, y: 3 },
    });
    expect(open.contours[0].segments).toHaveLength(1);
    expect(open.contours[0].segments[0]).toMatchObject({
      type: 'C',
      x: 7,
      y: 4,
    });
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [next.primitives[0].id],
    });
  });

  it('двойной клик завершает, Escape отменяет, Backspace убирает точку', () => {
    const { onChange } = renderCanvas();
    const canvas = screen.getByTestId('scene-canvas');

    pointerDown(2, 2);
    pointerDown(5, 2);
    pointerDown(5, 5);
    fireEvent.doubleClick(canvas);
    expect(onChange).toHaveBeenCalledTimes(1);
    const doubleClicked = (onChange.mock.calls[0][0] as SceneRecord)
      .primitives[0] as ScenePathPrimitive;
    expect(doubleClicked).toMatchObject({ kind: 'path', fillRule: 'evenodd' });
    expect(doubleClicked.contours[0].closed).toBe(true);

    pointerDown(2, 2);
    pointerDown(5, 2);
    let escape!: KeyboardEvent;
    act(() => {
      escape = new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(escape);
    });
    expect(escape.defaultPrevented).toBe(true);
    expect(screen.queryByTestId('scene-contour-overlay')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);

    pointerDown(2, 2);
    pointerDown(5, 2);
    pointerDown(5, 5);
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Backspace', code: 'Backspace' });
    });
    expect(screen.getAllByTestId('scene-contour-point')).toHaveLength(2);
    expect(screen.getByTestId('scene-polygon-done')).toBeDisabled();

    // Клик по первой точке замыкает контур, не добавляя лишнюю точку.
    pointerDown(5, 5);
    pointerDown(2, 2);
    expect(onChange).toHaveBeenCalledTimes(2);
    const second = onChange.mock.calls[1][0] as SceneRecord;
    const secondPath = second.primitives[0] as ScenePathPrimitive;
    expect(secondPath).toMatchObject({ kind: 'path', fillRule: 'evenodd' });
    expect(secondPath.contours[0]).toMatchObject({ closed: true });
    expect(secondPath.contours[0].segments).toHaveLength(3);
  });

  it('смена инструмента сбрасывает начатый контур', () => {
    const { rerender } = renderCanvas();
    pointerDown(3, 3);
    expect(screen.getByTestId('scene-contour-overlay')).toBeInTheDocument();
    rerender(
      createElement(SceneCanvas, {
        scene: makeTestScene(),
        tool: 'line',
        role: 'floor',
        selection: null,
        view: VIEW,
        readOnly: false,
        onChange: vi.fn(),
        onSelect: vi.fn(),
        onViewChange: vi.fn(),
      }),
    );
    expect(screen.queryByTestId('scene-contour-overlay')).toBeNull();
    expect(screen.getByTestId('scene-canvas')).not.toHaveAttribute(
      'data-polygon-active',
    );
  });

  it('полигон и линия после выноса контура ведут себя как раньше', () => {
    const polygon = renderCanvas({ tool: 'polygon' });
    pointerDown(2, 2);
    pointerDown(5, 2);
    pointerDown(5, 5);
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    });
    expect(
      (polygon.onChange.mock.calls[0][0] as SceneRecord).primitives[0],
    ).toMatchObject({ kind: 'polygon' });
    cleanup();

    const line = renderCanvas({ tool: 'line' });
    pointerDown(2, 2);
    pointerDown(6, 2);
    expect(screen.getByTestId('scene-polygon-done')).toBeEnabled();
    fireEvent.click(screen.getByTestId('scene-polygon-done'));
    expect(
      (line.onChange.mock.calls[0][0] as SceneRecord).primitives[0],
    ).toMatchObject({ kind: 'polyline' });
  });
});
