// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  canvasMetrics,
  clampPan,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type { SceneView } from '@/components/scene/scene-editor-types';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { addToken, makeToken, type SceneRecord } from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE VIEWER PAN ───────────────────────────────────────────
 * Полноэкранный просмотр целиком, с настоящим `SceneCanvas`: после зума
 * перетаскивание мышью по карте (в том числе поверх токена) двигает камеру,
 * не меняет масштаб, не выбирает и не двигает сцену и не закрывает просмотр.
 * «Вписать» возвращает 100%, кнопки уменьшения поджимают панораму, а на
 * 100% перетаскивание безопасно ничего не делает.
 */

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

const SCENE: SceneRecord = addToken(
  makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'Viewer' }),
  {
    ...makeToken(
      TEST_SCENE_GRID,
      { x: 4, y: 4 },
      { label: 'Mira', kind: 'pc' },
    ),
    id: 'tk_AAAAAAAAAA',
  },
);

const TOKEN_CENTER = { x: 4.5, y: 4.5 };

function canvas(): HTMLElement {
  return screen.getByTestId('scene-canvas');
}

function viewer(): HTMLElement {
  return screen.getByTestId('scene-viewer');
}

function zoom(): number {
  return Number(canvas().getAttribute('data-zoom'));
}

function pan(): { x: number; y: number } {
  const [x, y] = (canvas().getAttribute('data-pan') ?? '')
    .split(',')
    .map(Number);
  return { x, y };
}

function mapTransform(): string {
  return (canvas().firstElementChild as HTMLElement).style.transform;
}

function tokenPoint(view: SceneView): { left: number; top: number } {
  return clientFromCellPoint(
    TOKEN_CENTER,
    canvasMetrics(canvas(), TEST_SCENE_GRID)!,
    view,
  );
}

function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  target: Element,
  at: { left: number; top: number },
) {
  fireEvent[type](target, {
    button: 0,
    buttons: type === 'pointerUp' ? 0 : 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: at.left,
    clientY: at.top,
  });
}

function drag(
  start: { left: number; top: number },
  dx: number,
  dy: number,
  target: Element = canvas(),
) {
  pointer('pointerDown', target, start);
  pointer('pointerMove', canvas(), {
    left: start.left + dx,
    top: start.top + dy,
  });
  pointer('pointerUp', canvas(), {
    left: start.left + dx,
    top: start.top + dy,
  });
}

function renderViewer() {
  const onClose = vi.fn();
  render(createElement(SceneViewer, { scene: SCENE, onClose }));
  return { onClose };
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  // Рамка просмотра и канвас совпадают по размеру, поэтому подменяем
  // прямоугольник для всех элементов: по нему считают и канвас, и кнопки зума.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    CANVAS_RECT,
  );
  Element.prototype.setPointerCapture = vi.fn(() => undefined);
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SceneViewer: панорама после зума', () => {
  it('drag поверх токена двигает карту, не меняет zoom и не закрывает просмотр', () => {
    const { onClose } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomIn' }));
    expect(zoom()).toBe(1.25);
    expect(screen.getByText('125%')).toBeTruthy();

    const start = tokenPoint({ zoom: 1.25, panX: 0, panY: 0 });
    const token = canvas().querySelector('[data-token-id]')!;
    drag(start, 60, 40, token);

    expect(pan()).toEqual({ x: 60, y: 40 });
    expect(zoom()).toBe(1.25);
    expect(screen.getByText('125%')).toBeTruthy();
    expect(mapTransform()).toBe('translate(60px, 40px) scale(1.25)');
    expect(viewer()).toBeTruthy();
    expect(canvas().querySelector('[data-token-id]')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Клавиатура и закрытие после панорамирования работают как раньше.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('«Вписать» возвращает 100% и исходную позицию карты', () => {
    const { onClose } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomIn' }));
    drag({ left: 400, top: 300 }, 60, 40);
    expect(pan()).toEqual({ x: 60, y: 40 });
    expect(zoom()).toBe(1.25);

    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomFit' }));
    expect(zoom()).toBe(1);
    expect(pan()).toEqual({ x: 0, y: 0 });
    expect(screen.getByText('100%')).toBeTruthy();
    expect(mapTransform()).toBe('translate(0px, 0px) scale(1)');
    expect(viewer()).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('на 100% перетаскивание ничего не двигает и не ломает просмотр', () => {
    const { onClose } = renderViewer();
    expect(zoom()).toBe(1);
    drag(tokenPoint({ zoom: 1, panX: 0, panY: 0 }), 60, 40);
    drag({ left: 400, top: 300 }, -80, 50);

    expect(zoom()).toBe(1);
    expect(pan()).toEqual({ x: 0, y: 0 });
    expect(mapTransform()).toBe('translate(0px, 0px) scale(1)');
    expect(viewer()).toBeTruthy();
    expect(canvas().querySelector('[data-token-id]')).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('уменьшение кнопками поджимает панораму, а на 100% центрирует карту', () => {
    const { onClose } = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomIn' }));
    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomIn' }));
    expect(zoom()).toBe(1.5625);

    // Тянем далеко: кламп не даёт утащить карту за край.
    drag({ left: 400, top: 300 }, 1000, 800);
    const metrics = canvasMetrics(canvas(), TEST_SCENE_GRID)!;
    const atZoom = (value: number, x: number, y: number) =>
      clampPan({ zoom: value, panX: x, panY: y }, metrics, TEST_SCENE_GRID);
    const clampedAt = atZoom(1.5625, 1000, 800);
    expect(pan()).toEqual({ x: clampedAt.panX, y: clampedAt.panY });

    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomOut' }));
    expect(zoom()).toBe(1.25);
    const clampedBack = atZoom(1.25, clampedAt.panX, clampedAt.panY);
    expect(pan()).toEqual({ x: clampedBack.panX, y: clampedBack.panY });

    fireEvent.click(screen.getByRole('button', { name: 'scenes.zoomOut' }));
    expect(zoom()).toBe(1);
    expect(pan()).toEqual({ x: 0, y: 0 });
    expect(screen.getByText('100%')).toBeTruthy();
    expect(viewer()).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
