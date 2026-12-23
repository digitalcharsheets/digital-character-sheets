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
import type { SceneRecord, SceneToken } from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE EDITOR CANVAS OCCLUSION ──────────────────────────────
 * Интерактивная часть режима перекрытий в редакторе: hover поднимает
 * верхний токен (focused), режим доходит до SceneSvg, чистый клик
 * перебирает перекрытую стопку, Alt идёт дальше, Shift и drag стопку не
 * перебирают. Отдельный файл, чтобы `scene-editor-canvas.test.ts` оставался
 * в пределах лимита строк.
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

function token(
  id: string,
  x: number,
  y: number,
  size: 1 | 2 | 3 = 1,
): SceneToken {
  return {
    id,
    kind: 'enemy',
    label: id,
    x,
    y,
    size,
    visible: true,
    showHp: false,
  };
}

/** Три перекрытых токена; порядок массива совпадает с глубиной flat-рендера. */
const BACK = token('tk_back', 4, 4);
const MID = token('tk_mid', 4.5, 4);
const FRONT = token('tk_front', 4, 4.5);
const ALONE = token('tk_alone', 12, 10, 2);
/** Точка внутри всех трёх перекрытых токенов. */
const STACK_POINT = { x: 4.75, y: 4.75 };
const STACK_SCENE = makeTestScene({
  id: 'sc_STACK00001',
  tokens: [BACK, MID, FRONT, ALONE],
});

function clientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, VIEW);
}

function clickCell(
  cellX: number,
  cellY: number,
  extra: Record<string, unknown> = {},
) {
  const canvas = screen.getByTestId('scene-canvas');
  const point = clientPoint(cellX, cellY);
  fireEvent.pointerDown(canvas, {
    button: 0,
    buttons: 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
    ...extra,
  });
  fireEvent.pointerUp(canvas, {
    button: 0,
    buttons: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
  });
}

function moveCell(cellX: number, cellY: number) {
  const point = clientPoint(cellX, cellY);
  fireEvent.pointerMove(screen.getByTestId('scene-canvas'), {
    buttons: 0,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
  });
}

function StatefulCanvas({
  scene,
  readOnly = false,
  occlusionMode,
  onChange = () => undefined,
}: {
  scene: SceneRecord;
  readOnly?: boolean;
  occlusionMode?: 'tactical' | 'cinematic';
  onChange?: (scene: SceneRecord) => void;
}) {
  const [selection, setSelection] = useState<SceneSelection>(null);
  return createElement(
    'div',
    null,
    createElement(
      'output',
      { 'data-testid': 'selection-state' },
      selection === null
        ? 'none'
        : selection.kind === 'token'
          ? selection.id
          : selection.kind,
    ),
    createElement(SceneCanvas, {
      scene,
      tool: 'select',
      role: 'floor',
      selection,
      view: VIEW,
      readOnly,
      occlusionMode,
      onChange,
      onSelect: setSelection,
      onViewChange: vi.fn(),
    }),
  );
}

function selected(): string {
  return screen.getByTestId('selection-state').textContent ?? '';
}

function focusedIds(): string | null {
  return (
    document
      .querySelector('[data-testid="display-scene"]')
      ?.getAttribute('data-focused-token-ids') ?? null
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

describe('SceneCanvas: hover поднимает токен и пробрасывает режим', () => {
  it('наведение фокусирует верхний токен, пустое место и уход снимают фокус', () => {
    render(createElement(StatefulCanvas, { scene: STACK_SCENE }));
    expect(
      screen.getByTestId('scene-canvas').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(
      document
        .querySelector('[data-testid="display-scene"]')
        ?.getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(focusedIds()).toBeNull();

    moveCell(4.5, 5);
    expect(focusedIds()).toBe('tk_front');
    expect(
      document
        .querySelector('[data-token-id="tk_front"]')
        ?.getAttribute('data-focused'),
    ).toBe('true');

    moveCell(20, 20);
    expect(focusedIds()).toBeNull();
    expect(
      document
        .querySelector('[data-token-id="tk_front"]')
        ?.getAttribute('data-focused'),
    ).toBeNull();

    moveCell(4.5, 5);
    expect(focusedIds()).toBe('tk_front');
    fireEvent.pointerLeave(screen.getByTestId('scene-canvas'), {
      buttons: 0,
    });
    expect(focusedIds()).toBeNull();
  });

  it('режим cinematic доходит до корня канваса и SceneSvg', () => {
    render(
      createElement(StatefulCanvas, {
        scene: STACK_SCENE,
        occlusionMode: 'cinematic',
      }),
    );
    expect(
      screen.getByTestId('scene-canvas').getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
    expect(
      document
        .querySelector('[data-testid="display-scene"]')
        ?.getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
    moveCell(4.5, 5);
    expect(focusedIds()).toBe('tk_front');
  });

  it('read-only просмотр hover не включает', () => {
    render(
      createElement(StatefulCanvas, { scene: STACK_SCENE, readOnly: true }),
    );
    moveCell(4.5, 5);
    expect(focusedIds()).toBeNull();
  });
});

describe('SceneCanvas: клик по стопке перебирает токены', () => {
  it('обычный клик перебирает три перекрытых токена по кругу', () => {
    render(createElement(StatefulCanvas, { scene: STACK_SCENE }));

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
    expect(focusedIds()).toBe('tk_front');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_mid');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_back');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
  });

  it('Alt+клик всегда идёт к следующему токену стопки', () => {
    render(createElement(StatefulCanvas, { scene: STACK_SCENE }));

    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_mid');
    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_back');
    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_front');
    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_mid');
  });

  it('одиночный токен выбирается повторно, пустое место снимает выбор', () => {
    render(createElement(StatefulCanvas, { scene: STACK_SCENE }));

    clickCell(13, 11);
    expect(selected()).toBe('tk_alone');
    clickCell(13, 11);
    expect(selected()).toBe('tk_alone');

    clickCell(20, 20);
    expect(selected()).toBe('none');
  });

  it('Shift-клик добавляет/убирает токен и не перебирает стопку', () => {
    render(createElement(StatefulCanvas, { scene: STACK_SCENE }));

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
    clickCell(STACK_POINT.x, STACK_POINT.y, { shiftKey: true });
    expect(selected()).toBe('none');
    clickCell(STACK_POINT.x, STACK_POINT.y, { shiftKey: true });
    expect(selected()).toBe('tk_front');
  });

  it('drag не перебирает стопку и двигает выбранный токен', () => {
    const onChange = vi.fn();
    render(createElement(StatefulCanvas, { scene: STACK_SCENE, onChange }));
    const canvas = screen.getByTestId('scene-canvas');
    const start = clientPoint(STACK_POINT.x, STACK_POINT.y);
    const target = clientPoint(8, 8);
    fireEvent.pointerDown(canvas, {
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: start.left,
      clientY: start.top,
    });
    fireEvent.pointerMove(canvas, {
      buttons: 1,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: target.left,
      clientY: target.top,
    });
    fireEvent.pointerUp(canvas, {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: target.left,
      clientY: target.top,
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    // Drag идёт по сырой точке и снапится на четверть-сетку токенов (0.25):
    // старт 4.75/4.75 → цель 8/8 дают сдвиг 3.25 к (4, 4.5) → 7.25/7.75.
    expect(moved.tokens.find((item) => item.id === 'tk_front')).toMatchObject({
      x: 7.25,
      y: 7.75,
    });
    expect(selected()).toBe('tk_front');
  });
});
