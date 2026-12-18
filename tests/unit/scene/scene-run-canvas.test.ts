// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneSelection,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { SceneMemberVitalsProvider } from '@/components/scene/scene-member-vitals';
import { SceneRunCanvas } from '@/components/scene/scene-run-canvas';
import type {
  SceneMemberVitals,
  SceneRecord,
  SceneRenderModel,
  SceneToken,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * `SceneSvg` подменён лёгким маркером: тест проверяет, что канвас ведения
 * пробрасывает hover/режим/выделение в рендер, не завися от вёрстки SVG.
 */
vi.mock('@/components/scene/scene-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneSvg: ({
      scene,
      selectedTokenIds,
      hoveredTokenId,
      occlusionMode,
    }: {
      scene: SceneRenderModel;
      selectedTokenIds?: string[];
      hoveredTokenId?: string | null;
      occlusionMode?: string;
    }) =>
      h('div', {
        'data-testid': 'scene-svg-mock',
        'data-hovered': hoveredTokenId ?? '',
        'data-mode': occlusionMode ?? '',
        'data-selected': (selectedTokenIds ?? []).join(','),
        'data-hp': scene.tokens
          .map((token) => {
            const hp = token.presentation.hp;
            return hp
              ? `${token.id}:${hp.tone}:${hp.ratio.toFixed(2)}`
              : `${token.id}:-`;
          })
          .join(','),
      }),
  };
});

/**
 * ─── LANDMARK: SCENE RUN CANVAS ───────────────────────────────────────────
 * Канвас экрана ведения: hover поднимает верхний токен, чистый клик
 * перебирает перекрытую стопку, Alt всегда идёт дальше, drag тянет
 * выбранный токен и стопку не перебирает, пустое место снимает выбор.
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

const BACK = token('tk_back', 4, 4);
const MID = token('tk_mid', 4.5, 4);
const FRONT = token('tk_front', 4, 4.5);
const ALONE = token('tk_alone', 12, 10, 2);
/** Точка внутри всех трёх перекрытых токенов. */
const STACK_POINT = { x: 4.75, y: 4.75 };
/** Точка внутри одиночного токена 2×2. */
const ALONE_POINT = { x: 13, y: 11 };

function makeScene(tokens: SceneToken[] = [BACK, MID, FRONT]): SceneRecord {
  return makeTestScene({ tokens });
}

function clientPoint(cellX: number, cellY: number) {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, VIEW);
}

function pointer(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  point: { left: number; top: number },
  extra: Record<string, unknown> = {},
) {
  fireEvent[type](screen.getByTestId('scene-canvas'), {
    button: 0,
    buttons: type === 'pointerUp' ? 0 : 1,
    pointerId: 1,
    pointerType: 'mouse',
    clientX: point.left,
    clientY: point.top,
    ...extra,
  });
}

function clickCell(
  cellX: number,
  cellY: number,
  extra: Record<string, unknown> = {},
) {
  const point = clientPoint(cellX, cellY);
  pointer('pointerDown', point, extra);
  pointer('pointerUp', point);
}

function selected(): string {
  return screen.getByTestId('selected').textContent ?? '';
}

function svg() {
  return screen.getByTestId('scene-svg-mock');
}

function Harness({
  scene,
  occlusionMode,
  readOnly = false,
  onChange = () => undefined,
  memberVitals,
}: {
  scene: SceneRecord;
  occlusionMode?: 'tactical' | 'cinematic';
  readOnly?: boolean;
  onChange?: (scene: SceneRecord) => void;
  memberVitals?: SceneMemberVitals;
}) {
  const [selection, setSelection] = useState<SceneSelection>(null);
  const [view, setView] = useState<SceneView>(VIEW);
  const canvas = createElement(SceneRunCanvas, {
    scene,
    selection,
    view,
    readOnly,
    occlusionMode,
    onChange,
    onSelect: setSelection,
    onViewChange: setView,
  });
  return createElement(
    'div',
    null,
    createElement(
      'output',
      { 'data-testid': 'selected' },
      selection === null
        ? 'none'
        : selection.kind === 'token'
          ? selection.id
          : 'group',
    ),
    memberVitals
      ? createElement(SceneMemberVitalsProvider, { memberVitals }, canvas)
      : canvas,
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

describe('SceneRunCanvas: hover и режим перекрытий', () => {
  it('передаёт режим в SceneSvg и на корень; по умолчанию тактический', () => {
    render(createElement(Harness, { scene: makeScene() }));
    expect(svg().getAttribute('data-mode')).toBe('tactical');
    expect(
      screen.getByTestId('scene-canvas').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');

    cleanup();
    render(
      createElement(Harness, {
        scene: makeScene(),
        occlusionMode: 'cinematic',
      }),
    );
    expect(svg().getAttribute('data-mode')).toBe('cinematic');
    expect(
      screen.getByTestId('scene-canvas').getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
  });

  it('наведение на стопку поднимает верхний токен, уход с карты очищает hover', () => {
    render(createElement(Harness, { scene: makeScene() }));
    expect(svg().getAttribute('data-hovered')).toBe('');

    const over = clientPoint(4.5, 5);
    pointer('pointerMove', over);
    expect(svg().getAttribute('data-hovered')).toBe('tk_front');

    const empty = clientPoint(20, 20);
    pointer('pointerMove', empty);
    expect(svg().getAttribute('data-hovered')).toBe('');

    pointer('pointerMove', over);
    expect(svg().getAttribute('data-hovered')).toBe('tk_front');
    fireEvent.pointerLeave(screen.getByTestId('scene-canvas'), {
      buttons: 0,
    });
    expect(svg().getAttribute('data-hovered')).toBe('');
  });

  it('read-only канвас не реагирует на наведение и клик', () => {
    render(createElement(Harness, { scene: makeScene(), readOnly: true }));
    pointer('pointerMove', clientPoint(4.5, 5));
    expect(svg().getAttribute('data-hovered')).toBe('');
    clickCell(4.75, 4.75);
    expect(selected()).toBe('none');
  });
});

describe('SceneRunCanvas: клик по стопке', () => {
  it('обычный клик перебирает три перекрытых токена по кругу', () => {
    render(createElement(Harness, { scene: makeScene() }));

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
    expect(svg().getAttribute('data-selected')).toBe('tk_front');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_mid');
    expect(svg().getAttribute('data-selected')).toBe('tk_mid');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_back');

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
  });

  it('Alt+клик всегда выбирает следующий токен стопки', () => {
    render(createElement(Harness, { scene: makeScene() }));

    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_mid');
    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_back');
    clickCell(STACK_POINT.x, STACK_POINT.y, { altKey: true });
    expect(selected()).toBe('tk_front');
  });

  it('одиночный токен выбирается повторно, пустое место снимает выбор', () => {
    render(createElement(Harness, { scene: makeScene([ALONE]) }));

    clickCell(ALONE_POINT.x, ALONE_POINT.y);
    expect(selected()).toBe('tk_alone');
    clickCell(ALONE_POINT.x, ALONE_POINT.y);
    expect(selected()).toBe('tk_alone');

    clickCell(20, 20);
    expect(selected()).toBe('none');
  });

  it('перетаскивание не перебирает стопку и двигает выбранный токен', () => {
    const onChange = vi.fn();
    render(createElement(Harness, { scene: makeScene(), onChange }));

    const start = clientPoint(STACK_POINT.x, STACK_POINT.y);
    const target = clientPoint(8, 8);
    pointer('pointerDown', start);
    pointer('pointerMove', target);
    pointer('pointerUp', target);

    expect(onChange).toHaveBeenCalledTimes(1);
    const moved = onChange.mock.calls[0][0] as SceneRecord;
    const front = moved.tokens.find((item) => item.id === 'tk_front')!;
    expect(front.x).toBeGreaterThan(STACK_POINT.x + 1);
    expect(front.y).toBeGreaterThan(STACK_POINT.y + 1);
    // После drag выбран тот же токен, а не следующий по стопке.
    expect(selected()).toBe('tk_front');
  });

  it('Shift+клик не перебирает стопку и оставляет toggle-выбор', () => {
    render(createElement(Harness, { scene: makeScene() }));

    clickCell(STACK_POINT.x, STACK_POINT.y);
    expect(selected()).toBe('tk_front');
    clickCell(STACK_POINT.x, STACK_POINT.y, { shiftKey: true });
    expect(selected()).toBe('none');
    clickCell(STACK_POINT.x, STACK_POINT.y, { shiftKey: true });
    expect(selected()).toBe('tk_front');
  });
});

describe('SceneRunCanvas: живые HP листа', () => {
  const linked = (overrides: Partial<SceneToken> = {}): SceneToken => ({
    ...token('tk_live', 4, 4),
    kind: 'pc',
    label: 'Mira Voss',
    characterId: 'ch_1',
    showHp: true,
    manualVitals: { current: 5, max: 10 },
    ...overrides,
  });
  const manual = (): SceneToken => ({
    ...token('tk_manual', 6, 4),
    showHp: true,
    manualVitals: { current: 1, max: 10 },
  });

  it('связанный токен с showHp получает HP листа из контекста', () => {
    render(
      createElement(Harness, {
        scene: makeScene([linked()]),
        memberVitals: { ch_1: { current: 38, max: 45 } },
      }),
    );
    expect(svg().getAttribute('data-hp')).toBe('tk_live:high:0.84');
  });

  it('showHp:false и отсутствие провайдера оставляют токен без кольца', () => {
    render(
      createElement(Harness, {
        scene: makeScene([linked({ id: 'tk_off', showHp: false })]),
        memberVitals: { ch_1: { current: 38, max: 45 } },
      }),
    );
    expect(svg().getAttribute('data-hp')).toBe('tk_off:-');
    cleanup();
    render(createElement(Harness, { scene: makeScene([linked()]) }));
    expect(svg().getAttribute('data-hp')).toBe('tk_live:-');
  });

  it('лист недоступен — fallback на ручные виталии; несвязанный не изменился', () => {
    render(
      createElement(Harness, {
        scene: makeScene([linked({ id: 'tk_fallback' }), manual()]),
        memberVitals: {},
      }),
    );
    expect(svg().getAttribute('data-hp')).toBe(
      'tk_fallback:mid:0.50,tk_manual:low:0.10',
    );
  });
});
