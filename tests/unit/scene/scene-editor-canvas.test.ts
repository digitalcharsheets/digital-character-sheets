// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clampPan,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import {
  addToken,
  makeToken,
  toRenderModelFromRecord,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * Канвас в jsdom: метрики контейнера подменяются прямоугольником 800×600,
 * указатель и клавиатура идут через настоящие DOM-события.
 */

const VIEW = { zoom: 1, panX: 0, panY: 0 };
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

function sceneWithToken(label = 'Mira'): SceneRecord {
  return addToken(
    makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'A' }),
    makeToken(TEST_SCENE_GRID, { x: 2, y: 2 }, { label, kind: 'pc' }),
  );
}

function clientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, VIEW);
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
      readOnly: true,
      onChange,
      onSelect,
      onViewChange: vi.fn(),
      ...overrides,
    }),
  );
  return { onChange, onSelect };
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
  // jsdom не реализует pointer capture; обработчики жеста вызывают его.
  Element.prototype.setPointerCapture = vi.fn(() => undefined);
  Element.prototype.releasePointerCapture = vi.fn(() => undefined);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SceneCanvas: renderModel для read-only просмотра', () => {
  it('с переданным renderModel рисует его цвет/инициалы и HP-кольцо', () => {
    const scene = {
      ...sceneWithToken('Mira'),
    };
    const base = toRenderModelFromRecord(scene, {});
    const custom = {
      ...base,
      tokens: base.tokens.map((token) => ({
        ...token,
        showHp: true,
        presentation: {
          color: '#123456',
          initials: 'ZZ',
          hp: { ratio: 0.5, tone: 'mid' as const },
        },
      })),
    };
    renderCanvas(scene, { readOnly: true, renderModel: custom });
    const token = document.querySelector('[data-token-id]')!;
    expect(token.querySelector('circle')?.getAttribute('fill')).toBe('#123456');
    expect(token.textContent).toContain('ZZ');
    expect(
      document.querySelector('[data-testid="token-hp-ring"]'),
    ).not.toBeNull();
  });

  it('без renderModel read-only канвас собирает модель из записи', () => {
    const scene = sceneWithToken('Mira');
    renderCanvas(scene, { readOnly: true });
    const token = document.querySelector('[data-token-id]')!;
    expect(token.querySelector('circle')?.getAttribute('fill')).not.toBe(
      '#123456',
    );
    expect(document.querySelector('[data-testid="token-hp-ring"]')).toBeNull();
  });
});

describe('SceneCanvas: жест не помечает сцену грязной без сдвига', () => {
  it('клик по токену с дрожанием указателя в той же клетке не вызывает onChange', () => {
    const scene = sceneWithToken();
    const { onChange } = renderCanvas(scene, {
      readOnly: false,
      tool: 'select',
    });
    const canvas = screen.getByTestId('scene-canvas');
    const start = clientPoint(2.5, 2.5);
    fireEvent.pointerDown(canvas, {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: start.left,
      clientY: start.top,
    });
    const jitter = clientPoint(2.6, 2.6);
    fireEvent.pointerMove(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: jitter.left,
      clientY: jitter.top,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: jitter.left,
      clientY: jitter.top,
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('перетаскивание токена в другую клетку вызывает onChange один раз', () => {
    const scene = sceneWithToken();
    const { onChange } = renderCanvas(scene, {
      readOnly: false,
      tool: 'select',
    });
    const canvas = screen.getByTestId('scene-canvas');
    const start = clientPoint(2.5, 2.5);
    fireEvent.pointerDown(canvas, {
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: start.left,
      clientY: start.top,
    });
    const target = clientPoint(4.5, 4.5);
    fireEvent.pointerMove(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: target.left,
      clientY: target.top,
    });
    fireEvent.pointerUp(canvas, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: target.left,
      clientY: target.top,
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    expect(moved.tokens[0]).toMatchObject({ x: 4, y: 4 });
  });
});

describe('SceneCanvas: контур полигона и поля ввода', () => {
  it('Backspace/Enter в поле инспектора не забирают точки и не завершают контур', () => {
    const scene = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'A' });
    const { onChange } = renderCanvas(scene, {
      readOnly: false,
      tool: 'polygon',
    });
    const canvas = screen.getByTestId('scene-canvas');
    for (const [x, y] of [
      [2.5, 2.5],
      [6.5, 2.5],
      [6.5, 6.5],
    ]) {
      const point = clientPoint(x, y);
      fireEvent.pointerDown(canvas, {
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
        clientX: point.left,
        clientY: point.top,
      });
    }
    const done = screen.getByTestId('scene-polygon-done');
    expect(done).toBeEnabled();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'Backspace', code: 'Backspace' });
    expect(screen.getByTestId('scene-polygon-done')).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(screen.getByTestId('scene-polygon-done')).toBeEnabled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SceneCanvas: восстановленная камера поджимается по контейнеру', () => {
  it('панорама за пределами карты поджимается один раз после измерения', () => {
    const scene = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'A' });
    const onViewChange = vi.fn();
    const restored = { zoom: 1, panX: 5000, panY: -5000 };
    renderCanvas(scene, { readOnly: false, view: restored, onViewChange });

    const metrics = canvasMetrics(
      screen.getByTestId('scene-canvas'),
      TEST_SCENE_GRID,
    )!;
    const expected = clampPan(restored, metrics, TEST_SCENE_GRID);

    expect(expected.panX).toBeLessThan(restored.panX);
    expect(expected.panY).toBeGreaterThan(restored.panY);
    expect(onViewChange).toHaveBeenCalledTimes(1);
    expect(onViewChange).toHaveBeenCalledWith(expected);
  });

  it('вид в пределах карты не вызывает лишних обновлений', () => {
    const scene = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'A' });
    const onViewChange = vi.fn();
    renderCanvas(scene, { readOnly: false, onViewChange });

    expect(onViewChange).not.toHaveBeenCalled();
  });
});
