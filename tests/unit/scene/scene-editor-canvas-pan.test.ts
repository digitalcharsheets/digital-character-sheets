// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clampPan,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { addToken, makeToken, type SceneRecord } from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS PAN ───────────────────────────────────────────
 * Панорама read-only просмотра: `panOnDrag` включает перетаскивание карты с
 * любой точки (включая токен), не выбирая и не двигая сцену. Редактор с тем
 * же пропом ведёт себя как раньше, а на вписанном масштабе жест не двигает
 * карту. Кламп и колесо остаются общими с редактором.
 */

const BASE_VIEW: SceneView = { zoom: 1.25, panX: 0, panY: 0 };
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

const TOKEN = {
  ...makeToken(TEST_SCENE_GRID, { x: 4, y: 4 }, { label: 'Mira', kind: 'pc' }),
  id: 'tk_AAAAAAAAAA',
};
const SCENE: SceneRecord = addToken(
  makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'Viewer' }),
  TOKEN,
);

const setPointerCapture = vi.fn(() => undefined);

function canvas(): HTMLElement {
  return screen.getByTestId('scene-canvas');
}

function metrics() {
  return canvasMetrics(canvas(), TEST_SCENE_GRID)!;
}

function clientPoint(
  cellX: number,
  cellY: number,
  view: SceneView = BASE_VIEW,
) {
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics(), view);
}

function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  target: Element,
  at: { left: number; top: number },
  extra: Record<string, unknown> = {},
) {
  fireEvent[type](target, {
    button: 0,
    buttons: type === 'pointerUp' ? 0 : 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: at.left,
    clientY: at.top,
    ...extra,
  });
}

function drag(
  from: { left: number; top: number },
  dx: number,
  dy: number,
  extra: Record<string, unknown> = {},
) {
  pointer('pointerDown', canvas(), from, extra);
  const to = { left: from.left + dx, top: from.top + dy };
  pointer('pointerMove', canvas(), to, extra);
  pointer('pointerUp', canvas(), to, extra);
}

function ScenePanHarness({
  scene,
  initialView = BASE_VIEW,
  readOnly = true,
  panOnDrag = true,
  wheelZoom = false,
  onChange = () => undefined,
  onSelect = () => undefined,
  onViewChange = () => undefined,
}: {
  scene: SceneRecord;
  initialView?: SceneView;
  readOnly?: boolean;
  panOnDrag?: boolean;
  wheelZoom?: boolean;
  onChange?: (scene: SceneRecord) => void;
  onSelect?: (selection: SceneSelection) => void;
  onViewChange?: (view: SceneView) => void;
}) {
  const [view, setView] = useState<SceneView>(initialView);
  const [selection, setSelection] = useState<SceneSelection>(null);
  return createElement(SceneCanvas, {
    scene,
    tool: 'select',
    role: 'floor',
    selection,
    view,
    readOnly,
    panOnDrag,
    wheelZoom,
    onChange,
    onSelect: (next: SceneSelection) => {
      setSelection(next);
      onSelect(next);
    },
    onViewChange: (next: SceneView) => {
      setView(next);
      onViewChange(next);
    },
  });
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
  setPointerCapture.mockClear();
  // jsdom не реализует pointer capture; обработчики жеста вызывают его.
  Element.prototype.setPointerCapture = setPointerCapture;
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SceneCanvas: панорама read-only просмотра', () => {
  it('перетаскивание поверх токена двигает карту, не выбирая и не двигая его', () => {
    const viewSpy = vi.fn();
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        onChange,
        onSelect,
        onViewChange: viewSpy,
      }),
    );
    const start = clientPoint(4.5, 4.5);
    const token = document.querySelector('[data-token-id]')!;
    pointer('pointerDown', token, start);
    expect(setPointerCapture).toHaveBeenCalledWith(1);
    const end = { left: start.left + 60, top: start.top + 40 };
    pointer('pointerMove', canvas(), end);
    pointer('pointerUp', canvas(), end);
    expect(canvas().getAttribute('data-pan')).toBe('60,40');
    expect(canvas().getAttribute('data-zoom')).toBe('1.25');
    expect(viewSpy).toHaveBeenLastCalledWith({
      zoom: 1.25,
      panX: 60,
      panY: 40,
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(document.querySelector('[data-token-id]')).not.toBeNull();
    // После отпускания указатель больше не тянет карту.
    pointer(
      'pointerMove',
      canvas(),
      { left: end.left + 30, top: end.top + 30 },
      {
        buttons: 0,
      },
    );
    expect(canvas().getAttribute('data-pan')).toBe('60,40');
  });

  it('перетаскивание по фону панорамирует и поджимается по границе', () => {
    const viewSpy = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        onViewChange: viewSpy,
      }),
    );
    const start = clientPoint(20, 12);
    drag(start, 5000, -5000);
    const expected = clampPan(
      { zoom: 1.25, panX: 5000, panY: -5000 },
      metrics(),
      TEST_SCENE_GRID,
    );
    expect(expected.panX).toBeLessThan(5000);
    expect(expected.panY).toBeGreaterThan(-5000);
    expect(viewSpy).toHaveBeenLastCalledWith(expected);
    expect(canvas().getAttribute('data-pan')).toBe(
      `${expected.panX},${expected.panY}`,
    );
  });

  it('touch-перетаскивание в read-only панорамирует', () => {
    const viewSpy = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        onViewChange: viewSpy,
      }),
    );
    const start = clientPoint(12, 8);
    drag(start, -30, 20, { pointerId: 7, pointerType: 'touch' });
    expect(viewSpy).toHaveBeenLastCalledWith({
      zoom: 1.25,
      panX: -30,
      panY: 20,
    });
    expect(canvas().getAttribute('data-pan')).toBe('-30,20');
  });

  it('на 100% и меньше перетаскивание не двигает карту', () => {
    for (const zoom of [1, 0.8]) {
      cleanup();
      const viewSpy = vi.fn();
      const view: SceneView = { zoom, panX: 0, panY: 0 };
      render(
        createElement(ScenePanHarness, {
          scene: SCENE,
          initialView: view,
          onViewChange: viewSpy,
        }),
      );
      drag(clientPoint(12, 8, view), 60, 40);
      expect(viewSpy).not.toHaveBeenCalled();
      expect(canvas().getAttribute('data-pan')).toBe('0,0');
      expect(canvas().getAttribute('data-zoom')).toBe(String(zoom));
    }
  });

  it('readOnly без panOnDrag по-прежнему не панорамируется', () => {
    const viewSpy = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        panOnDrag: false,
        onViewChange: viewSpy,
      }),
    );
    expect(canvas().className).toContain('pointer-events-none');
    drag(clientPoint(12, 8), 60, 40);
    expect(viewSpy).not.toHaveBeenCalled();
    expect(canvas().getAttribute('data-pan')).toBe('0,0');
  });

  it('в редакторе panOnDrag не перехватывает жест: токен двигается, панорамы нет', () => {
    const viewSpy = vi.fn();
    const onChange = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        readOnly: false,
        panOnDrag: true,
        onChange,
        onViewChange: viewSpy,
      }),
    );
    const start = clientPoint(4.5, 4.5);
    const target = clientPoint(6.5, 6.5);
    const token = document.querySelector('[data-token-id]')!;
    pointer('pointerDown', token, start);
    pointer('pointerMove', canvas(), target);
    pointer('pointerUp', canvas(), target);
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens[0]).toMatchObject({ x: 6, y: 6 });
    expect(viewSpy).not.toHaveBeenCalled();
  });

  it('колесо продолжает зумить, а на вписанном масштабе центрирует карту', () => {
    const viewSpy = vi.fn();
    render(
      createElement(ScenePanHarness, {
        scene: SCENE,
        wheelZoom: true,
        initialView: { zoom: 1.25, panX: 100, panY: 50 },
        onViewChange: viewSpy,
      }),
    );
    const at = { clientX: 400, clientY: 300 };
    fireEvent.wheel(canvas(), { ...at, deltaY: -120 });
    expect(Number(canvas().getAttribute('data-zoom'))).toBeCloseTo(
      1.25 * 1.15,
      5,
    );
    // Два шага вниз ещё держат масштаб выше 100%: панорама остаётся.
    fireEvent.wheel(canvas(), { ...at, deltaY: 120 });
    fireEvent.wheel(canvas(), { ...at, deltaY: 120 });
    expect(Number(canvas().getAttribute('data-zoom'))).toBeCloseTo(
      1.25 / 1.15,
      5,
    );
    expect(canvas().getAttribute('data-pan')).not.toBe('0,0');
    // Третий шаг уводит масштаб ниже 100%: карта центрируется.
    fireEvent.wheel(canvas(), { ...at, deltaY: 120 });
    expect(Number(canvas().getAttribute('data-zoom'))).toBeCloseTo(
      1.25 / 1.15 / 1.15,
      5,
    );
    expect(Number(canvas().getAttribute('data-zoom'))).toBeLessThan(1);
    expect(canvas().getAttribute('data-pan')).toBe('0,0');
    expect(viewSpy).toHaveBeenCalledTimes(4);
  });
});
