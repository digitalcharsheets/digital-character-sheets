// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import {
  polygonPrimitive,
  rectPrimitive,
  ROTATE_30,
} from '@tests/support/scene-affine-fixtures';
import {
  pointerAt,
  pressEscape,
  renderTransformCanvas,
  stubTransformCanvas,
  transformClientPoint,
} from '@tests/support/scene-transform-canvas';
import {
  addLateKeySpy,
  handleButton,
  handleButtons,
  handlePosition,
} from '@tests/support/scene-vertex-canvas';
import {
  arcScene,
  pathScene,
  polygonScene,
} from '@tests/support/scene-vertex-edit';
import { A, B, sceneWith, select } from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE VERTEX EDIT CANVAS ───────────────────────────────────
 * Ручки вершин в канвасе: разметка/подписи оверлея, отсутствие transform-
 * ручек у vertex-видов, drag с живым превью и одним `onChange`, отмена по
 * Esc/pointercancel, выбор ручки, матрица, тач-радиус и гейты readOnly/
 * группы/мультивыбора. Клавиатура (стрелки/Delete/двойной клик) — в
 * `scene-vertex-edit-keys`.
 */

const GROUP_ID = 'grp_AAAAAAAAAA';

function screenPoint(x: number, y: number): { left: number; top: number } {
  return transformClientPoint(x, y);
}

function expectHandleAt(handleId: string, x: number, y: number): void {
  const point = screenPoint(x, y);
  const actual = handlePosition(handleId);
  expect(actual.left).toBeCloseTo(point.left, 1);
  expect(actual.top).toBeCloseTo(point.top, 1);
}

beforeEach(() => {
  stubTransformCanvas();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('оверлей ручек: разметка, подписи и отсутствие transform-ручек', () => {
  it('полигон: 4 ручки-кнопки в мировых координатах, aria/title, без рамки', () => {
    renderTransformCanvas(polygonScene(), { selection: select(A) });
    const overlay = screen.getByTestId('scene-vertex-overlay');
    expect(overlay.getAttribute('role')).toBe('group');
    expect(overlay.getAttribute('aria-label')).toBe(
      'scenes.vertexHandlesLabel',
    );
    expect(overlay.getAttribute('data-primitive-kind')).toBe('polygon');
    expect(screen.queryByTestId('scene-vertex-guides')).toBeNull();

    const handles = handleButtons();
    expect(handles).toHaveLength(4);
    expect(handles.map((item) => item.getAttribute('data-handle-id'))).toEqual([
      'poly:0:0',
      'poly:0:1',
      'poly:0:2',
      'poly:0:3',
    ]);
    for (const handle of handles) {
      expect(handle.tagName).toBe('BUTTON');
      expect(handle.getAttribute('data-handle-kind')).toBe('vertex');
      expect(handle.getAttribute('aria-pressed')).toBe('false');
      expect(handle.getAttribute('aria-label')).toBe(
        'scenes.vertexHandleVertex',
      );
      expect(handle.getAttribute('title')).toBe('scenes.vertexHandleVertex');
      expect(handle.getAttribute('tabindex')).toBeNull();
    }
    expectHandleAt('poly:0:0', 2, 2);
    expectHandleAt('poly:0:2', 8, 6);
    // Рамки/ручек трансформации у полигона нет; пунктирная рамка выделения
    // остаётся, потому что transform-оверлей её не заменяет.
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-rotate-handle')).toHaveLength(0);
    expect(screen.getAllByTestId('primitive-selection')).toHaveLength(1);
    // Пока ручка не выбрана, нижняя подсказка — прежняя (клик/рисование).
    expect(screen.getByTestId('scene-canvas-hint').textContent).toBe(
      'scenes.canvasHint',
    );
  });

  it('path: якоря и контрольные C с пунктирными направляющими', () => {
    renderTransformCanvas(pathScene(), {
      selection: select(A),
    });
    const handles = handleButtons();
    expect(handles.map((item) => item.getAttribute('data-handle-id'))).toEqual([
      'path:0:anchor:0',
      'path:0:anchor:1',
      'path:0:anchor:2',
      'path:0:control:1:c1',
      'path:0:control:1:c2',
    ]);
    expect(
      handles.map((item) => item.getAttribute('data-handle-kind')),
    ).toEqual(['anchor', 'anchor', 'anchor', 'control', 'control']);
    const guides = screen.getByTestId('scene-vertex-guides');
    expect(
      Array.from(guides.querySelectorAll('line')).map((line) =>
        line.getAttribute('data-guide-id'),
      ),
    ).toEqual(['path:0:control:1:c1', 'path:0:control:1:c2']);
    expectHandleAt('path:0:control:1:c1', 8.5, 3);
  });

  it('arc: центр, радиусы и концы; четыре направляющие от центра', () => {
    renderTransformCanvas(arcScene(), {
      selection: select(A),
    });
    const handles = handleButtons();
    expect(handles.map((item) => item.getAttribute('data-handle-id'))).toEqual([
      'arc:center',
      'arc:rx',
      'arc:ry',
      'arc:start',
      'arc:end',
    ]);
    expect(
      handles.map((item) => item.getAttribute('data-handle-kind')),
    ).toEqual([
      'arc-center',
      'arc-radius',
      'arc-radius',
      'arc-start',
      'arc-end',
    ]);
    expect(
      screen.getByTestId('scene-vertex-guides').querySelectorAll('line'),
    ).toHaveLength(4);
    expectHandleAt('arc:center', 8, 8);
    expectHandleAt('arc:rx', 12, 8);
    expectHandleAt('arc:ry', 8, 10);
  });
});

describe('drag ручки: превью, один onChange, Esc и pointercancel', () => {
  it('полигон: живое превью на ходе и один onChange на pointerup', () => {
    const scene = polygonScene();
    const { onChange, onSelect } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    pointerAt('down', 2, 2);
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe('true');
    pointerAt('move', 2.7, 2.3);
    expect(onChange).not.toHaveBeenCalled();
    // Превью: снап 0.5 → вершина в (2.5, 2.5); ручка идёт за ней.
    expectHandleAt('poly:0:0', 2.5, 2.5);

    pointerAt('move', 4.2, 2.2);
    expectHandleAt('poly:0:0', 4, 2);
    pointerAt('up', 4.2, 2.2);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    const next = onChange.mock.calls[0][0] as SceneRecord;
    const shape = next.primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    expect(shape.points[0]).toEqual({ x: 4, y: 2 });
    // Превью сброшено: без обновления пропа канвас снова показывает исходник.
    expectHandleAt('poly:0:0', 2, 2);
  });

  it('клик по ручке без сдвига: ручка выбрана, onChange не вызывается', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    pointerAt('down', 2, 2);
    pointerAt('up', 2, 2);
    expect(onChange).not.toHaveBeenCalled();
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('scene-canvas-hint').textContent).toBe(
      'scenes.vertexSelectedHint',
    );
  });

  it('Esc во время drag отменяет превью и не доходит до шортката', () => {
    const scene = polygonScene();
    const { onChange, onSelect } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    pointerAt('down', 2, 2);
    pointerAt('move', 4.2, 2.2);
    expectHandleAt('poly:0:0', 4, 2);

    pressEscape();
    expect(spy.events).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    // Превью отброшено, ручка вернулась на исходную позицию.
    expectHandleAt('poly:0:0', 2, 2);
    // Отпускание после отмены ничего не коммитит.
    pointerAt('move', 5, 2);
    pointerAt('up', 5, 2);
    expect(onChange).not.toHaveBeenCalled();
    spy.stop();
  });

  it('pointercancel отменяет drag без onChange', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    pointerAt('down', 2, 2);
    pointerAt('move', 4.2, 2.2);
    pointerAt('cancel', 4.2, 2.2);
    expect(onChange).not.toHaveBeenCalled();
    expectHandleAt('poly:0:0', 2, 2);
    pointerAt('up', 4.2, 2.2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('arc: drag ручки радиуса меняет rx, дуга остаётся дугой', () => {
    const { onChange } = renderTransformCanvas(arcScene(), {
      selection: select(A),
    });
    pointerAt('down', 12, 8);
    pointerAt('move', 13, 8);
    pointerAt('up', 13, 8);
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    expect(shape).toMatchObject({
      kind: 'arc',
      cx: 8,
      cy: 8,
      rx: 5,
      ry: 2,
      start: 30,
      end: 200,
    });
  });
});

describe('выбор ручки и Esc: приоритет над снятием выделения', () => {
  it('Esc снимает выбор ручки, а не выделение; без ручки — доходит до шортката', () => {
    const { onChange, onSelect } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    pointerAt('down', 2, 2);
    pointerAt('up', 2, 2);
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe('true');

    pressEscape();
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(spy.events).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByTestId('scene-canvas-hint').textContent).toBe(
      'scenes.canvasHint',
    );

    // Второй Esc уже не наш: его получают шорткаты (снятие выделения).
    pressEscape();
    expect(spy.events).toHaveLength(1);
    spy.stop();
  });

  it('клик по телу фигуры снимает выбор ручки, не трогая drag', () => {
    const { onSelect } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    pointerAt('down', 2, 2);
    pointerAt('up', 2, 2);
    pointerAt('down', 5, 4);
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
    pointerAt('up', 5, 4);
    expect(onSelect).toHaveBeenCalled();
  });
});

describe('matrix, тач-радиус и гейты выделения', () => {
  it('matrix: ручки в мировых координатах, drag переводится в локальные', () => {
    const scene = polygonScene({ matrix: [2, 0, 0, 0.5, 0, 0] });
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    // Локальная (2, 2) → мир (4, 1).
    expectHandleAt('poly:0:0', 4, 1);
    pointerAt('down', 4, 1);
    pointerAt('move', 5, 2);
    pointerAt('up', 5, 2);
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    // Мировая дельта (1, 1) → локальная (0.5, 2) → снап (2.5, 4).
    expect(shape.points[0]).toEqual({ x: 2.5, y: 4 });
    expect(shape.matrix).toEqual([2, 0, 0, 0.5, 0, 0]);
  });

  it('matrix-поворот: ручка не в локальной точке, а в её мировом образе', () => {
    renderTransformCanvas(polygonScene({ matrix: ROTATE_30 }), {
      selection: select(A),
    });
    const position = handlePosition('poly:0:0');
    const localPoint = screenPoint(2, 2);
    expect(
      Math.hypot(
        position.left - localPoint.left,
        position.top - localPoint.top,
      ),
    ).toBeGreaterThan(20);
  });

  it('тач-радиус 24 px берёт ручку там, где мышь (12 px) уже промахивается', () => {
    renderTransformCanvas(polygonScene(), { selection: select(A) });
    // 0.7 клетки ≈ 23 px: в тач-радиусе, но вне мышиного.
    pointerAt('down', 2.7, 2, { pointerType: 'touch' });
    pointerAt('up', 2.7, 2, { pointerType: 'touch' });
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe('true');

    cleanup();
    document.body.innerHTML = '';
    renderTransformCanvas(polygonScene(), { selection: select(A) });
    pointerAt('down', 2.7, 2, { pointerType: 'mouse' });
    pointerAt('up', 2.7, 2, { pointerType: 'mouse' });
    expect(handleButton('poly:0:0')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('readOnly, мультивыбор и полная группа — без ручек вершин', () => {
    renderTransformCanvas(polygonScene(), {
      selection: select(A),
      readOnly: true,
    });
    expect(screen.queryAllByTestId('scene-vertex-handle')).toHaveLength(0);
    cleanup();

    renderTransformCanvas(
      sceneWith(
        polygonPrimitive({ id: A, holes: [] }),
        rectPrimitive({ id: B }),
      ),
      { selection: select(A, B) },
    );
    expect(screen.queryAllByTestId('scene-vertex-handle')).toHaveLength(0);
    cleanup();

    const grouped = sceneWith(
      polygonPrimitive({ id: A, holes: [], groupId: GROUP_ID }),
      { ...rectPrimitive({ id: B }), groupId: GROUP_ID },
    );
    renderTransformCanvas(grouped, { selection: select(A, B) });
    expect(screen.queryAllByTestId('scene-vertex-handle')).toHaveLength(0);
    expect(screen.getAllByTestId('scene-transform-frame')).toHaveLength(1);
  });

  it('одиночный участник группы (Ctrl/Cmd) получает ручки вершин', () => {
    const grouped = sceneWith(
      polygonPrimitive({ id: A, holes: [], groupId: GROUP_ID }),
      { ...rectPrimitive({ id: B }), groupId: GROUP_ID },
    );
    renderTransformCanvas(grouped, { selection: select(A) });
    expect(screen.getAllByTestId('scene-vertex-handle')).toHaveLength(4);
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
  });
});
