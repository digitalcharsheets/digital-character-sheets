import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneTool,
  SceneView,
} from '@/components/scene/scene-editor-types';
import type { SceneRecord } from '@/lib/scene';

import { TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: SCENE CANVAS TEST HARNESS ──────────────────────────────────
 * Общая обвязка jsdom-тестов канваса: фиксированный прямоугольник 800×600,
 * заглушки ResizeObserver/pointer capture, перевод мировых клеток в координаты
 * окна и pointer-события. Вынесено в support, чтобы тесты групп токенов не
 * копировали boilerplate канваса (храповик `dedupe:check`).
 */

export const CANVAS_VIEW: SceneView = { zoom: 1, panX: 0, panY: 0 };
export const CANVAS_RECT = {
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

/** Заглушки DOM для канваса: вызывать в `beforeEach` теста. */
export function installCanvasDom(): void {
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
}

/** Снять DOM/моки после теста: вызывать в `afterEach`. */
export function cleanupCanvasDom(): void {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}

export function clientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, CANVAS_VIEW);
}

export function pointer(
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

export function click(
  cellX: number,
  cellY: number,
  extra: Record<string, unknown> = {},
) {
  pointer('down', cellX, cellY, extra);
  pointer('up', cellX, cellY, extra);
}

export function drag(
  from: [number, number],
  to: [number, number],
  extra: Record<string, unknown> = {},
) {
  pointer('down', from[0], from[1], extra);
  pointer('move', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra);
  pointer('move', to[0], to[1], extra);
  pointer('up', to[0], to[1], extra);
}

/** Сколько токенов подсвечено оверлеями `token-selection`. */
export function selectedTokenCount(): number {
  return screen.queryAllByTestId('token-selection').length;
}

function CanvasHarness({
  scene,
  initialSelection,
  onSelect,
  onChange,
  tool,
  onGroupSelection,
  onUngroupSelection,
}: {
  scene: SceneRecord;
  initialSelection: SceneSelection;
  onSelect: (selection: SceneSelection) => void;
  onChange: (scene: SceneRecord) => void;
  tool: SceneTool;
  onGroupSelection?: () => void;
  onUngroupSelection?: () => void;
}) {
  const [selection, setSelection] = useState<SceneSelection>(initialSelection);
  return createElement(SceneCanvas, {
    scene,
    tool,
    role: 'floor',
    selection,
    view: CANVAS_VIEW,
    readOnly: false,
    onChange,
    onSelect: (next: SceneSelection) => {
      onSelect(next);
      setSelection(next);
    },
    onViewChange: vi.fn(),
    ...(onGroupSelection ? { onGroupSelection } : {}),
    ...(onUngroupSelection ? { onUngroupSelection } : {}),
  });
}

export function renderTokenCanvas(
  scene: SceneRecord,
  options: {
    initialSelection?: SceneSelection;
    tool?: SceneTool;
    onGroupSelection?: () => void;
    onUngroupSelection?: () => void;
  } = {},
) {
  const onSelect = vi.fn();
  const onChange = vi.fn();
  render(
    createElement(CanvasHarness, {
      scene,
      initialSelection: options.initialSelection ?? null,
      onSelect,
      onChange,
      tool: options.tool ?? 'select',
      ...(options.onGroupSelection
        ? { onGroupSelection: options.onGroupSelection }
        : {}),
      ...(options.onUngroupSelection
        ? { onUngroupSelection: options.onUngroupSelection }
        : {}),
    }),
  );
  return { onSelect, onChange };
}
