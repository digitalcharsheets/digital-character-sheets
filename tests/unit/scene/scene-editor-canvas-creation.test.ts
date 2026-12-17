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
import type { SceneRecord } from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS CREATION ──────────────────────────────────────
 * Создание объектов канвасом по опциям второй строки тулбара: метка берёт
 * размер/прозрачность, токен — вид/размер; PC создаётся несвязанным и с
 * `showHp`, враг — со скрытым HP по умолчанию.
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

function renderCanvas(
  overrides: Partial<Parameters<typeof SceneCanvas>[0]> = {},
) {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  render(
    createElement(SceneCanvas, {
      scene: makeTestScene(),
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

function clickCell(cellX: number, cellY: number) {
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

describe('опции новых меток и токенов', () => {
  it('метка создаётся с размером и прозрачностью из тулбара', () => {
    const { onChange, onSelect } = renderCanvas({
      tool: 'label',
      labelSize: 0.75,
      labelOpacity: 0.5,
    });
    clickCell(3.25, 4.25);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(next.primitives).toHaveLength(1);
    expect(next.primitives[0]).toMatchObject({
      kind: 'label',
      x: 3.5,
      y: 4.5,
      size: 0.75,
      opacity: 0.5,
      text: 'scenes.toolLabel',
    });
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'primitive',
      ids: [next.primitives[0].id],
    });
  });

  it('метка по умолчанию — размер 1 и непрозрачность 100%', () => {
    const { onChange } = renderCanvas({ tool: 'label' });
    clickCell(3.25, 4.25);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(next.primitives[0]).toMatchObject({ size: 1, opacity: 1 });
  });

  it('PC-токен создаётся несвязанным, с showHp и выбранным размером', () => {
    const { onChange, onSelect } = renderCanvas({
      tool: 'token',
      tokenKind: 'pc',
      tokenSize: 2,
    });
    clickCell(5, 5);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(next.tokens).toHaveLength(1);
    expect(next.tokens[0]).toMatchObject({
      kind: 'pc',
      size: 2,
      x: 5,
      y: 5,
      showHp: true,
      label: 'scenes.toolToken',
    });
    expect(next.tokens[0]).not.toHaveProperty('memberId');
    expect(next.tokens[0]).not.toHaveProperty('characterId');
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'token',
      id: next.tokens[0].id,
    });
  });

  it('враг создаётся с выбранным размером и скрытым HP по умолчанию', () => {
    const { onChange } = renderCanvas({
      tool: 'token',
      tokenKind: 'enemy',
      tokenSize: 3,
    });
    clickCell(20, 12);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expect(next.tokens[0]).toMatchObject({
      kind: 'enemy',
      size: 3,
      showHp: false,
      x: 20,
      y: 12,
    });
  });
});
