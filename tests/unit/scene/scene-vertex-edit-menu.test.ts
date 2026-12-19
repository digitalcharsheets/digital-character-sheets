// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SceneRecord } from '@/lib/scene';

import {
  arcPrimitive,
  rectPrimitive,
} from '@tests/support/scene-affine-fixtures';
import {
  pointerAt,
  renderTransformCanvas,
  stubTransformCanvas,
  transformClientPoint,
} from '@tests/support/scene-transform-canvas';
import { handleButton } from '@tests/support/scene-vertex-canvas';
import {
  arcPathScene,
  blockedArcPathScene,
  maxPointsPolygonScene,
  polygonScene,
} from '@tests/support/scene-vertex-edit';
import { A, sceneWith, select } from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE VERTEX EDIT MENU ─────────────────────────────────────
 * Контекстное меню правки вершин в канвасе: «Добавить вершину» (по точке
 * ПКМ, по кнопке `⋯` — от центра габаритов), «Удалить вершину» только с
 * выбранной ручкой, подменю «Флаги дуги» для `A`-сегментов `path` с
 * `aria-checked` и `disabled` по недоступным переключателям; у arc/rect
 * vertex-пунктов нет. Доступность считается `vertexMenuState` из ops.
 */

function rightClickAt(x: number, y: number): void {
  const point = transformClientPoint(x, y);
  fireEvent.contextMenu(screen.getByTestId('scene-canvas'), {
    clientX: point.left,
    clientY: point.top,
  });
}

function selectHandle(x: number, y: number): void {
  pointerAt('down', x, y);
  pointerAt('up', x, y);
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

describe('полигон: добавить и удалить вершину из меню', () => {
  it('ПКМ по ребру: «Добавить вершину» активна и проецирует точку меню на ребро', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    rightClickAt(7.9, 4); // у правого ребра (8, 2..6)
    expect(screen.getByTestId('scene-context-menu')).toBeVisible();
    const add = screen.getByTestId('scene-context-menu-add-vertex');
    expect(add).toBeEnabled();
    expect(
      screen.getByTestId('scene-context-menu-delete-vertex'),
    ).toBeDisabled();
    expect(screen.queryByTestId('scene-context-menu-arc-flags')).toBeNull();

    fireEvent.click(add);
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    expect(shape.points).toEqual([
      { x: 2, y: 2 },
      { x: 8, y: 2 },
      { x: 8, y: 4 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ]);
    expect(screen.queryByTestId('scene-context-menu')).toBeNull();
  });

  it('«Удалить вершину» активна только с выбранной ручкой и удаляет её', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    selectHandle(8, 2); // вершина 1
    rightClickAt(5, 4);
    const remove = screen.getByTestId('scene-context-menu-delete-vertex');
    expect(remove).toBeEnabled();
    fireEvent.click(remove);
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    expect(shape.points).toEqual([
      { x: 2, y: 2 },
      { x: 8, y: 6 },
      { x: 2, y: 6 },
    ]);
    expect(handleButton('poly:0:1')?.getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('Shift+F10 (без точки ПКМ) открывает меню и добавляет вершину по центру габаритов', () => {
    const { onChange } = renderTransformCanvas(polygonScene(), {
      selection: select(A),
    });
    fireEvent.keyDown(document.body, {
      key: 'F10',
      code: 'F10',
      shiftKey: true,
    });
    expect(screen.getByTestId('scene-context-menu')).toBeVisible();
    fireEvent.click(screen.getByTestId('scene-context-menu-add-vertex'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'polygon') throw new Error('polygon');
    // Центр (5, 4) проецируется на ближайшее ребро — верхнее (5, 2).
    expect(shape.points[1]).toEqual({ x: 5, y: 2 });
  });

  it('лимит 64 точки: «Добавить вершину» выключена', () => {
    renderTransformCanvas(maxPointsPolygonScene(), {
      selection: select(A),
    });
    rightClickAt(2.75, 2.1);
    expect(screen.getByTestId('scene-context-menu-add-vertex')).toBeDisabled();
  });
});

describe('path A: подменю «Флаги дуги»', () => {
  it('переключатели largeArc/sweep: aria-checked, keepOpen и один onChange', () => {
    const { onChange } = renderTransformCanvas(arcPathScene(), {
      selection: select(A),
    });
    rightClickAt(5, 6); // L-сегмент path
    expect(screen.getByTestId('scene-context-menu-add-vertex')).toBeEnabled();
    const flags = screen.getByTestId('scene-context-menu-arc-flags');
    expect(flags).toBeVisible();
    fireEvent.click(flags);
    expect(screen.getByTestId('scene-context-menu')).toHaveTextContent(
      'scenes.arcFlags',
    );

    const large = screen.getByTestId('scene-context-menu-arc-large-0-1');
    const sweep = screen.getByTestId('scene-context-menu-arc-sweep-0-1');
    expect(large).toHaveAttribute('aria-checked', 'false');
    expect(sweep).toHaveAttribute('aria-checked', 'true');
    expect(large).toHaveTextContent('scenes.arcLargeArcSegment');
    expect(sweep).toHaveTextContent('scenes.arcSweepSegment');

    fireEvent.click(large);
    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as SceneRecord).primitives[0];
    if (shape.kind !== 'path') throw new Error('path');
    const segment = shape.contours[0].segments[1];
    if (segment.type !== 'A') throw new Error('A');
    expect(segment.largeArc).toBe(true);
    expect(segment.sweep).toBe(true);
    // keepOpen: меню и подменю остались открыты.
    expect(screen.getByTestId('scene-context-menu')).toBeVisible();
    expect(
      screen.getByTestId('scene-context-menu-arc-sweep-0-1'),
    ).toBeVisible();

    fireEvent.click(sweep);
    expect(onChange).toHaveBeenCalledTimes(2);
    const second = (onChange.mock.calls[1][0] as SceneRecord).primitives[0];
    if (second.kind !== 'path') throw new Error('path');
    const secondSegment = second.contours[0].segments[1];
    if (secondSegment.type !== 'A') throw new Error('A');
    expect(secondSegment.largeArc).toBe(false);
    expect(secondSegment.sweep).toBe(false);

    fireEvent.click(screen.getByTestId('scene-context-menu-back'));
    expect(screen.getByTestId('scene-context-menu-add-vertex')).toBeVisible();
  });

  it('недоступные переключатели (полный эллипс вне сетки) выключены', () => {
    renderTransformCanvas(blockedArcPathScene(), { selection: select(A) });
    rightClickAt(1.5, 5); // L-сегмент (2,8)–(1,2)
    fireEvent.click(screen.getByTestId('scene-context-menu-arc-flags'));
    expect(
      screen.getByTestId('scene-context-menu-arc-large-0-1'),
    ).toBeDisabled();
    expect(
      screen.getByTestId('scene-context-menu-arc-sweep-0-1'),
    ).toBeDisabled();
  });
});

describe('arc и rect: vertex-пунктов нет', () => {
  it('у arc в меню только общие/элементные действия', () => {
    renderTransformCanvas(sceneWith(arcPrimitive({ id: A })), {
      selection: select(A),
    });
    rightClickAt(11.46, 9); // точка на дуге (угол 30°)
    expect(screen.getByTestId('scene-context-menu')).toBeVisible();
    expect(screen.queryByTestId('scene-context-menu-add-vertex')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-delete-vertex')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-arc-flags')).toBeNull();
  });

  it('у rect вершины не редактируются', () => {
    renderTransformCanvas(sceneWith(rectPrimitive({ id: A })), {
      selection: select(A),
    });
    rightClickAt(7, 5);
    expect(screen.getByTestId('scene-context-menu')).toBeVisible();
    expect(screen.queryByTestId('scene-context-menu-add-vertex')).toBeNull();
    expect(screen.queryByTestId('scene-context-menu-delete-vertex')).toBeNull();
  });
});
