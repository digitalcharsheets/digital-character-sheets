// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { useSceneSelectionActions } from '@/components/scene/use-scene-selection-actions';
import {
  addPrimitive,
  addToken,
  makeRect,
  makeToken,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

const { toastMock } = vi.hoisted(() => ({ toastMock: vi.fn() }));
vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS KNIFE ─────────────────────────────────────────
 * Инструмент «Нож»: протяжка рисует линию разреза по сырым мировым
 * координатам; при отпускании режутся выбранные замкнутые фигуры, иначе все
 * пересечённые; обе части остаются и выделяются. Пустой разрез даёт тост
 * `scenes.knifeNothing`, клик без протяжки — ничего; токены не двигаются, а
 * ПКМ/меню в ноже отключены. Действия идут через настоящий
 * `useSceneSelectionActions`, поэтому проверяется вся цепочка до ядра.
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
  toastMock.mockReset();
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

function pointerDown(cellX: number, cellY: number) {
  const point = clientPoint(cellX, cellY);
  fireEvent.pointerDown(screen.getByTestId('scene-canvas'), {
    button: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
  });
}

function pointerDrag(
  from: [number, number],
  to: [number, number],
  options: { release?: boolean } = {},
) {
  const canvas = screen.getByTestId('scene-canvas');
  const start = clientPoint(from[0], from[1]);
  const end = clientPoint(to[0], to[1]);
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

const RECT_A = {
  ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 8, y: 8 }, 'floor')!,
  id: 'sp_AAAAAAAAAA',
};
const RECT_B = {
  ...makeRect(TEST_SCENE_GRID, { x: 8, y: 2 }, { x: 12, y: 6 }, 'wall')!,
  id: 'sp_BBBBBBBBBB',
};

function KnifeHarness({
  scene: initial,
  initialSelection = null,
}: {
  scene: SceneRecord;
  initialSelection?: SceneSelection;
}) {
  const [scene, setScene] = useState(initial);
  const [selection, setSelection] = useState<SceneSelection>(initialSelection);
  const actions = useSceneSelectionActions({
    scene,
    selection,
    setSelection,
    mutate: setScene,
  });
  return createElement(SceneCanvas, {
    scene,
    tool: 'knife',
    role: 'floor',
    selection,
    view: VIEW,
    readOnly: false,
    onChange: setScene,
    onSelect: setSelection,
    onViewChange: vi.fn(),
    onKnife: actions.applyKnife,
  });
}

function renderKnife(
  scene: SceneRecord,
  initialSelection: SceneSelection = null,
) {
  render(createElement(KnifeHarness, { scene, initialSelection }));
}

describe('нож: разрез и выделение частей', () => {
  it('протяжка рисует линию и режет пересечённую фигуру на две части', () => {
    renderKnife(addPrimitive(makeTestScene(), RECT_A));
    const canvas = screen.getByTestId('scene-canvas');
    expect(canvas.className).toContain('cursor-crosshair');

    const { during, start, end } = pointerDrag([5, 0.5], [5, 9.5]);
    expect(during).not.toBeNull();
    expect(parseFloat(during!.getAttribute('x1') ?? '')).toBeCloseTo(
      start.left,
      1,
    );
    expect(parseFloat(during!.getAttribute('y1') ?? '')).toBeCloseTo(
      start.top,
      1,
    );
    expect(parseFloat(during!.getAttribute('x2') ?? '')).toBeCloseTo(
      end.left,
      1,
    );
    expect(parseFloat(during!.getAttribute('y2') ?? '')).toBeCloseTo(
      end.top,
      1,
    );

    expect(screen.queryByTestId('scene-knife-line')).toBeNull();
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(0);
    // Обе части остаются и обе выделены.
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
  });

  it('выбранная замкнутая фигура режется, даже если линия задела соседнюю', () => {
    renderKnife(addPrimitive(addPrimitive(makeTestScene(), RECT_A), RECT_B), {
      kind: 'primitive',
      ids: [RECT_A.id],
    });
    pointerDrag([4, 1], [10, 7]);
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
  });

  it('без выделения режутся все пересечённые фигуры', () => {
    renderKnife(addPrimitive(addPrimitive(makeTestScene(), RECT_A), RECT_B));
    pointerDrag([4, 1], [10, 7]);
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(4);
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(4);
  });

  it('пустой разрез: тост knifeNothing, сцена и выделение не меняются', () => {
    renderKnife(addPrimitive(makeTestScene(), RECT_A));
    pointerDrag([10, 10], [12, 12]);
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
    expect(screen.queryAllByTestId('primitive-selection')).toHaveLength(0);
  });

  it('клик без протяжки не режет и не показывает тост', () => {
    renderKnife(addPrimitive(makeTestScene(), RECT_A));
    pointerDown(5, 5);
    fireEvent.pointerUp(screen.getByTestId('scene-canvas'), {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: 'mouse',
    });
    expect(toastMock).not.toHaveBeenCalled();
    expect(
      document.querySelectorAll('[data-primitive-kind="rect"]'),
    ).toHaveLength(1);
  });

  it('не двигает токены и не открывает контекстное меню', () => {
    const token = {
      ...makeToken(TEST_SCENE_GRID, { x: 4, y: 4 }, { label: 'Guard' }),
      id: 'tk_AAAAAAAAAA',
    };
    renderKnife(addToken(makeTestScene(), token));
    const canvas = screen.getByTestId('scene-canvas');
    pointerDrag([3, 3], [6, 6]);
    expect(toastMock).toHaveBeenCalledWith({ title: 'scenes.knifeNothing' });
    expect(document.querySelectorAll('[data-token-id]')).toHaveLength(1);
    expect(canvas).not.toHaveAttribute('data-polygon-active');

    const point = clientPoint(4.5, 4.5);
    fireEvent.contextMenu(canvas, {
      clientX: point.left,
      clientY: point.top,
    });
    expect(screen.queryByTestId('scene-context-menu')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-trigger')).toBeNull();
  });
});
