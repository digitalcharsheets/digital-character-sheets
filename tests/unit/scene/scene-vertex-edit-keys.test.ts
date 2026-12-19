// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import {
  pointerAt,
  renderTransformCanvas,
  stubTransformCanvas,
  transformClientPoint,
} from '@tests/support/scene-transform-canvas';
import {
  addLateKeySpy,
  handleButton,
  pressKey,
} from '@tests/support/scene-vertex-canvas';
import {
  arcScene,
  pathScene,
  polygonPoints,
  polygonScene,
  triangleScene,
} from '@tests/support/scene-vertex-edit';
import { A, select } from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE VERTEX EDIT KEYS ─────────────────────────────────────
 * Клавиатура и двойной клик ручек: стрелки (0.5 / Shift 2.5), Delete и
 * Backspace выбранной ручки (включая минимумы и контрольные `C`), Esc на
 * сфокусированной ручке, двойной клик по ребру (add) и защита от конфликта
 * с шорткатами редактора: обработанные ручкой клавиши не доходят до
 * слушателя, зарегистрированного позже (как шорткаты родителя), а без
 * выбранной ручки — доходят.
 */

/** Выбрать ручку кликом (down+up без сдвига). */
function clickHandle(x: number, y: number): void {
  pointerAt('down', x, y);
  pointerAt('up', x, y);
}

function doubleClickAt(x: number, y: number): void {
  const point = transformClientPoint(x, y);
  fireEvent.doubleClick(screen.getByTestId('scene-canvas'), {
    clientX: point.left,
    clientY: point.top,
  });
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

describe('стрелки: шаг 0.5, Shift — 2.5', () => {
  it('выбранная ручка двигается локально, а шорткат переноса не срабатывает', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    clickHandle(2, 2);
    spy.events.length = 0;

    pressKey('ArrowRight');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(polygonPoints(onChange.mock.calls[0][0] as SceneRecord)[0]).toEqual({
      x: 2.5,
      y: 2,
    });
    expect(spy.events).toHaveLength(0);

    pressKey('ArrowDown', { shiftKey: true });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(polygonPoints(onChange.mock.calls[1][0] as SceneRecord)[0]).toEqual({
      x: 2,
      y: 4.5,
    });
    expect(spy.events).toHaveLength(0);
    spy.stop();
  });

  it('path: стрелки сдвигают якорь off-grid на 0.5', () => {
    const { onChange } = renderTransformCanvas(pathScene(), {
      selection: select(A),
    });
    clickHandle(2, 6);
    pressKey('ArrowUp');
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    expect(shape.contours[0].start).toEqual({ x: 2, y: 5.5 });
  });

  it('без выбранной ручки стрелка доходит до шортката (перенос выделения)', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    pressKey('ArrowRight');
    expect(onChange).not.toHaveBeenCalled();
    expect(spy.events).toHaveLength(1);
    spy.stop();
  });
});

describe('Delete/Backspace: удаление выбранной ручки', () => {
  it('Delete удаляет вершину одним onChange; шорткат не удаляет фигуру', () => {
    const { onChange, onSelect } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    clickHandle(8, 2); // вершина 1
    spy.events.length = 0;

    pressKey('Delete');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(polygonPoints(onChange.mock.calls[0][0] as SceneRecord)).toEqual([
      { x: 2, y: 2 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(spy.events).toHaveLength(0);
    // Ручка исчезла/сдвинулась — выбор сброшен.
    expect(handleButton('poly:0:1')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
    spy.stop();
  });

  it('Backspace удаляет выбранную контрольную точку C (сегмент становится L)', () => {
    const { onChange } = renderTransformCanvas(pathScene(), {
      selection: select(A),
    });
    clickHandle(8.5, 3); // c1 кубики
    pressKey('Backspace', { code: 'Backspace' });
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    expect(shape.contours[0].segments[1].type).toBe('L');
  });

  it('минимум полигона и arc: Delete — no-op и не уходит шорткату', () => {
    const triangle = triangleScene();
    const { onChange } = renderTransformCanvas(triangle, {
      selection: select(A),
    });
    const spy = addLateKeySpy();
    clickHandle(2, 6);
    spy.events.length = 0;
    pressKey('Delete');
    expect(onChange).not.toHaveBeenCalled();
    // Событие погашено: иначе Delete удалил бы треугольник целиком.
    expect(spy.events).toHaveLength(0);
    spy.stop();

    cleanup();
    document.body.innerHTML = '';
    const arcRender = renderTransformCanvas(arcScene(), {
      selection: select(A),
    });
    const arcSpy = addLateKeySpy();
    clickHandle(8, 8); // центр дуги
    arcSpy.events.length = 0;
    pressKey('Delete');
    expect(arcRender.onChange).not.toHaveBeenCalled();
    expect(arcSpy.events).toHaveLength(0);
    arcSpy.stop();
  });
});

describe('двойной клик по ребру: добавление вершины', () => {
  it('ребро полигона добавляет вершину одним onChange', () => {
    const { onChange, onSelect } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    doubleClickAt(5, 2); // середина ребра (2,2)–(8,2)
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(polygonPoints(onChange.mock.calls[0][0] as SceneRecord)).toEqual([
      { x: 2, y: 2 },
      { x: 5, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('далеко от рёбер и по ручке вершина не добавляется', () => {
    const { onChange, onSelect } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    doubleClickAt(5, 4); // центр полигона: до рёбер 2 клетки
    expect(onChange).not.toHaveBeenCalled();
    // Двойной клик по телу выбирает фигуру как раньше, но вершину не добавляет.
    expect(onSelect).toHaveBeenCalledTimes(1);
    onSelect.mockClear();
    // Двойной клик по ручке поглощается и не пересоздаёт выделение.
    const handle = transformClientPoint(2, 2);
    fireEvent.doubleClick(screen.getByTestId('scene-canvas'), {
      clientX: handle.left,
      clientY: handle.top,
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('path: двойной клик по L-сегменту добавляет якорь', () => {
    const { onChange } = renderTransformCanvas(pathScene(), {
      selection: select(A),
    });
    doubleClickAt(5, 6); // L-сегмент (2,6)–(8,6)
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    expect(shape.contours[0].segments).toHaveLength(3);
  });
});

describe('a11y и guard: фокус ручки, поля и открытое меню', () => {
  it('фокус на ручке выбирает её; Esc на ручке снимает выбор', () => {
    renderTransformCanvas(polygonScene(), { selection: select(A) });
    const spy = addLateKeySpy();
    const handle = handleButton('poly:0:1')!;
    fireEvent.focus(handle);
    expect(handle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('scene-canvas-hint').textContent).toBe(
      'scenes.vertexSelectedHint',
    );
    // Enter/клик по кнопке-ручке — тот же выбор (клавиатурная активация).
    fireEvent.click(handleButton('poly:0:2')!);
    expect(handleButton('poly:0:2')?.getAttribute('aria-pressed')).toBe('true');

    fireEvent.keyDown(handleButton('poly:0:2')!, {
      key: 'Escape',
      code: 'Escape',
    });
    expect(handleButton('poly:0:2')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(spy.events).toHaveLength(0);
    spy.stop();
  });

  it('открытое меню и поле ввода забирают клавиши ручки себе', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    clickHandle(2, 2);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    const spy = addLateKeySpy();
    fireEvent.keyDown(input, { key: 'Delete', code: 'Delete', bubbles: true });
    fireEvent.keyDown(input, {
      key: 'ArrowRight',
      code: 'ArrowRight',
      bubbles: true,
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(spy.events).toHaveLength(2);
    input.remove();

    const menu = document.createElement('div');
    menu.setAttribute('data-scene-context-menu', '');
    document.body.appendChild(menu);
    spy.events.length = 0;
    pressKey('Delete');
    expect(onChange).not.toHaveBeenCalled();
    expect(spy.events).toHaveLength(1);
    menu.remove();
    spy.stop();
  });
});
