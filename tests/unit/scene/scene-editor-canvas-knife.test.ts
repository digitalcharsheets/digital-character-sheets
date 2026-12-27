// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addPrimitive,
  addToken,
  makeEllipse,
  makeRect,
  makeToken,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import { toastMock } from '@tests/support/scene-knife-canvas-mocks';
import {
  knifeClientPoint as clientPoint,
  knifePointerDown as pointerDown,
  knifePointerDrag as pointerDrag,
  renderKnife,
  stubKnifeCanvas,
} from '@tests/support/scene-knife-harness';

/**
 * ─── LANDMARK: SCENE CANVAS KNIFE ─────────────────────────────────────────
 * Инструмент «Нож» в режиме «Разрезать»: протяжка рисует линию разреза по
 * сырым мировым координатам; при отпускании режутся выбранные замкнутые
 * фигуры (стены — на открытые части), иначе все пересечённые; обе части
 * остаются и выделяются. Круг/эллипс (заливка или стена) режется на точные
 * дуги `arc`, а не на polygon/ломаные. Пустой разрез даёт тост
 * `scenes.knifeNothing`, клик без протяжки — ничего; токены не двигаются, а
 * ПКМ/меню в ноже отключены.
 * Действия идут через настоящий `useSceneSelectionActions`, поэтому
 * проверяется вся цепочка до ядра. Режим «Окно» — в соседнем файле.
 */

const RECT_A = {
  ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 8, y: 8 }, 'floor')!,
  id: 'sp_AAAAAAAAAA',
};
const RECT_B = {
  ...makeRect(TEST_SCENE_GRID, { x: 8, y: 2 }, { x: 12, y: 6 }, 'wall')!,
  wallMode: 'line' as const,
  id: 'sp_BBBBBBBBBB',
};
const GUARD = {
  ...makeToken(TEST_SCENE_GRID, { x: 4, y: 4 }, { label: 'Guard' }),
  id: 'tk_AAAAAAAAAA',
};
const CIRCLE_FILL = {
  ...makeEllipse(TEST_SCENE_GRID, { x: 5, y: 5 }, { x: 11, y: 11 }, 'water')!,
  id: 'sp_CCCCCCCCCC',
};
const CIRCLE_WALL = {
  ...makeEllipse(TEST_SCENE_GRID, { x: 5, y: 5 }, { x: 11, y: 11 }, 'wall')!,
  wallMode: 'line' as const,
  id: 'sp_WWWWWWWWWA',
};

beforeEach(() => {
  stubKnifeCanvas();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

  it('без выделения режутся все пересечённые фигуры: пол — на полигоны, стена — на открытые части', () => {
    renderKnife(addPrimitive(addPrimitive(makeTestScene(), RECT_A), RECT_B));
    pointerDrag([4, 1], [10, 7]);
    // Пол (rect) делится на два polygon-полигона, стена (rect role=wall) —
    // на две открытые polyline-части: стена не превращается в заливку.
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(2);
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

  it('split: заполненный круг режется на две закрытые дуги (arc), обе выделены', () => {
    renderKnife(addPrimitive(makeTestScene(), CIRCLE_FILL));
    pointerDrag([2, 8], [14, 8]);
    // Круг-заливка → две closed arc; 32-угольника и polygon-блоков нет.
    expect(
      document.querySelectorAll('[data-primitive-kind="arc"]'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-primitive-kind="ellipse"]'),
    ).toHaveLength(0);
    expect(
      document.querySelectorAll('[data-primitive-kind="polygon"]'),
    ).toHaveLength(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('split: круглая стена режется на две открытые дуги (arc)', () => {
    renderKnife(addPrimitive(makeTestScene(), CIRCLE_WALL));
    pointerDrag([2, 8], [14, 8]);
    expect(
      document.querySelectorAll('[data-primitive-kind="arc"]'),
    ).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-primitive-kind="ellipse"]'),
    ).toHaveLength(0);
    expect(
      document.querySelectorAll('[data-primitive-kind="polyline"]'),
    ).toHaveLength(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(2);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('не двигает токены и не открывает контекстное меню', () => {
    renderKnife(addToken(makeTestScene(), GUARD));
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
