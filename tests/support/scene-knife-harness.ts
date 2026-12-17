import { createElement, useState } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  KnifeWindowSize,
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { useSceneSelectionActions } from '@/components/scene/use-scene-selection-actions';
import type { KnifeMode, SceneRecord } from '@/lib/scene';

import { TEST_SCENE_GRID } from './scene-fixtures';

/**
 * Общая обвязка unit-тестов ножа на настоящем `SceneCanvas`: геометрия
 * канваса, протяжка указателем и управляемый контроллер с опциями режима.
 * Моки контекста/тоста объявляются в каждом тестовом файле, потому что
 * `vi.mock` поднимается только в нём.
 */

export const KNIFE_VIEW: SceneView = { zoom: 1, panX: 0, panY: 0 };
export const KNIFE_CANVAS_RECT = {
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

/** Подставить размер канваса и заглушки указателя на время теста. */
export function stubKnifeCanvas() {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute('data-testid') === 'scene-canvas'
        ? KNIFE_CANVAS_RECT
        : ({ ...KNIFE_CANVAS_RECT, width: 0, height: 0 } as DOMRect);
    },
  );
  Element.prototype.setPointerCapture = vi.fn(() => undefined);
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
}

export function knifeClientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, KNIFE_VIEW);
}

export function knifePointerDown(cellX: number, cellY: number) {
  const point = knifeClientPoint(cellX, cellY);
  fireEvent.pointerDown(screen.getByTestId('scene-canvas'), {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
  });
}

/** Протяжка ножом от клетки к клетке; `release: false` оставляет линию висеть. */
export function knifePointerDrag(
  from: [number, number],
  to: [number, number],
  options: { release?: boolean } = {},
) {
  const canvas = screen.getByTestId('scene-canvas');
  const start = knifeClientPoint(from[0], from[1]);
  const end = knifeClientPoint(to[0], to[1]);
  fireEvent.pointerDown(canvas, {
    button: 0,
    buttons: 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: start.left,
    clientY: start.top,
  });
  fireEvent.pointerMove(canvas, {
    button: 0,
    buttons: 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: end.left,
    clientY: end.top,
  });
  const during = screen.queryByTestId('scene-knife-line');
  if (options.release !== false) {
    fireEvent.pointerUp(canvas, {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: end.left,
      clientY: end.top,
    });
  }
  return { during, start, end };
}

function KnifeHarness({
  scene: initial,
  initialSelection = null,
  knifeMode = 'split',
  knifeWindowSize = 1,
}: {
  scene: SceneRecord;
  initialSelection?: SceneSelection;
  knifeMode?: KnifeMode;
  knifeWindowSize?: KnifeWindowSize;
}) {
  const [scene, setScene] = useState(initial);
  const [selection, setSelection] = useState<SceneSelection>(initialSelection);
  const actions = useSceneSelectionActions({
    scene,
    selection,
    setSelection,
    mutate: setScene,
    knifeMode,
    knifeWindowSize,
  });
  return createElement(SceneCanvas, {
    scene,
    tool: 'knife',
    role: 'floor',
    selection,
    view: KNIFE_VIEW,
    readOnly: false,
    onChange: setScene,
    onSelect: setSelection,
    onViewChange: vi.fn(),
    onKnife: actions.applyKnife,
  });
}

/** Отрисовать редактор в режиме ножа с заданным выделением и опциями. */
export function renderKnife(
  scene: SceneRecord,
  initialSelection: SceneSelection = null,
  knifeOptions: {
    knifeMode?: KnifeMode;
    knifeWindowSize?: KnifeWindowSize;
  } = {},
) {
  render(
    createElement(KnifeHarness, {
      scene,
      initialSelection,
      ...knifeOptions,
    }),
  );
}
