import { createElement } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import {
  canvasMetrics,
  clientFromCellPoint,
} from '@/components/scene/scene-canvas-math';
import type {
  SceneView,
  TransformHandle,
} from '@/components/scene/scene-editor-types';
import {
  makePath,
  multiplyMatrices,
  roundSceneMatrix,
  transformFrame,
  transformTarget,
  type SceneMatrix,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type TransformFrame,
} from '@/lib/scene';

import { TEST_SCENE_GRID } from './scene-fixtures';
import { C, sceneWith } from './transform-ops';

/**
 * ─── LANDMARK: SCENE TRANSFORM CANVAS TEST HELPERS ────────────────────────
 * Обвязка DOM-тестов жестов трансформации: подмена метрик контейнера,
 * перевод клеток в client-координаты и обратно, события указателя и
 * независимые оракулы матриц (поворот/масштаб вокруг точки по §5.8).
 * Математика в тестах считается отдельно от `ops/transform.ts`, чтобы
 * проверка ловила ошибку знака/пивота, а не повторяла реализацию.
 */

export const TRANSFORM_VIEW: SceneView = { zoom: 1, panX: 0, panY: 0 };

/** Прямоугольник контейнера для jsdom: только поля, которые читает метрика. */
function domRect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

/**
 * Подменить метрики канваса и pointer capture (jsdom их не реализует).
 * Размер контейнера нарочно не 800×600: тесты жестов считают клетки через
 * `transformClientPoint`, а не по пикселям, и не должны зависеть от раскладки.
 */
export function stubTransformCanvas(): void {
  const canvasRect = domRect(820, 620);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.testid === 'scene-canvas'
        ? canvasRect
        : domRect(0, 0);
    },
  );
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
}

/** Клетки сцены → client-координаты канваса (как их видит указатель). */
export function transformClientPoint(
  cellX: number,
  cellY: number,
): { left: number; top: number } {
  const canvas = screen.getByTestId('scene-canvas');
  const metrics = canvasMetrics(canvas, TEST_SCENE_GRID)!;
  return clientFromCellPoint({ x: cellX, y: cellY }, metrics, TRANSFORM_VIEW);
}

export interface TransformCanvasMocks {
  onChange: ReturnType<typeof vi.fn>;
  onSelect: ReturnType<typeof vi.fn>;
  onViewChange: ReturnType<typeof vi.fn>;
}

export function renderTransformCanvas(
  scene: SceneRecord,
  overrides: Partial<Parameters<typeof SceneCanvas>[0]> = {},
): TransformCanvasMocks {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const onViewChange = vi.fn();
  render(
    createElement(SceneCanvas, {
      scene,
      tool: 'select',
      role: 'floor',
      selection: null,
      view: TRANSFORM_VIEW,
      onChange,
      onSelect,
      onViewChange,
      ...overrides,
    }),
  );
  return { onChange, onSelect, onViewChange };
}

export type PointerAction = 'down' | 'move' | 'up' | 'cancel';

export interface PointerModifiers {
  shiftKey?: boolean;
  pointerType?: string;
  button?: number;
}

/** Событие указателя в клетке сцены; pointerId всегда 1. */
export function pointerAt(
  action: PointerAction,
  cellX: number,
  cellY: number,
  modifiers: PointerModifiers = {},
): void {
  const canvas = screen.getByTestId('scene-canvas');
  const client = transformClientPoint(cellX, cellY);
  const init = {
    pointerId: 1,
    pointerType: modifiers.pointerType ?? 'mouse',
    clientX: client.left,
    clientY: client.top,
    ...(modifiers.shiftKey === undefined
      ? {}
      : { shiftKey: modifiers.shiftKey }),
  };
  if (action === 'down') {
    fireEvent.pointerDown(canvas, {
      ...init,
      button: modifiers.button ?? 0,
    });
  } else if (action === 'move') {
    fireEvent.pointerMove(canvas, init);
  } else if (action === 'up') {
    fireEvent.pointerUp(canvas, init);
  } else {
    fireEvent.pointerCancel(canvas, init);
  }
}

/** Escape на `document.body` — доходит до window-capture, как в редакторе. */
export function pressEscape(): void {
  fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
}

/** Цель и рамка для выделения; бросает, если ручек по контракту нет. */
export function frameFor(
  scene: SceneRecord,
  selection: SceneSelection,
): TransformFrame {
  const target = transformTarget(scene, selection);
  if (!target) throw new Error('transformTarget: нет цели для выделения');
  return transformFrame(target);
}

/** Точка рамки для ручки: угол или ручка поворота. */
export function handlePoint(
  frame: TransformFrame,
  handle: TransformHandle,
): ScenePoint {
  return handle === 'rotate' ? frame.rotateHandle : frame.corners[handle];
}

/** Повернуть точку вокруг pivot на `degrees` (положительное — по часовой). */
export function orbit(
  pivot: ScenePoint,
  point: ScenePoint,
  degrees: number,
): ScenePoint {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - pivot.x;
  const dy = point.y - pivot.y;
  return {
    x: pivot.x + dx * cos - dy * sin,
    y: pivot.y + dx * sin + dy * cos,
  };
}

/**
 * Округление до 1e-6, как в `roundSceneMatrix` ядра. Линейную часть ядро
 * (`aroundPivot`) округляет до расчёта переноса, поэтому оракулы делают так
 * же: иначе на границе округления перенос расходится на 1e-6.
 */
function round06(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * `D = T(center) · R(degrees) · T(−center)` по §5.8 (хранение [a,b,c,d,e,f]).
 */
export function rotationAbout(
  center: ScenePoint,
  degrees: number,
): SceneMatrix {
  const radians = (degrees * Math.PI) / 180;
  const a = round06(Math.cos(radians));
  const b = round06(Math.sin(radians));
  const c = round06(-Math.sin(radians));
  const d = round06(Math.cos(radians));
  return roundSceneMatrix([
    a,
    b,
    c,
    d,
    center.x - (a * center.x + c * center.y),
    center.y - (b * center.x + d * center.y),
  ]);
}

/**
 * `D = T(anchor) · diag(sx, sy) · T(−anchor)` по §5.8: линейная часть
 * округляется, перенос — нет. Ядро (`aroundPivot`) возвращает такой D до
 * умножения на матрицу участника и округляет уже результат `D ∘ M_i`;
 * поэтому для композиции нужен именно этот вариант.
 */
export function scaleAboutMatrix(
  anchor: ScenePoint,
  sx: number,
  sy: number,
): SceneMatrix {
  const rx = round06(sx);
  const ry = round06(sy);
  return [rx, 0, 0, ry, anchor.x - rx * anchor.x, anchor.y - ry * anchor.y];
}

/** `D = T(anchor) · diag(sx, sy) · T(−anchor)` в округлённой записи. */
export function scaleAbout(
  anchor: ScenePoint,
  sx: number,
  sy: number,
): SceneMatrix {
  return roundSceneMatrix(scaleAboutMatrix(anchor, sx, sy));
}

/** `left ∘ right` с округлением 1e-6, как на границе записи. */
export function compose(left: SceneMatrix, right: SceneMatrix): SceneMatrix {
  return roundSceneMatrix(multiplyMatrices(left, right));
}

/** Округлённая запись матрицы (как `roundSceneMatrix` ядра). */
export function roundMatrix(matrix: SceneMatrix): SceneMatrix {
  return roundSceneMatrix(matrix);
}

/**
 * Сцена с одной открытой ломаной-кривой (`path`, id `C`): общая фикстура
 * тестов поворота и масштаба path, чтобы не дублировать `makePath`.
 */
export function pathScene(): SceneRecord {
  return sceneWith({
    ...makePath(
      TEST_SCENE_GRID,
      [
        { x: 14, y: 2 },
        { x: 16, y: 3 },
        { x: 18, y: 2 },
      ],
      { role: 'wall', closed: false },
    ),
    id: C,
  });
}
