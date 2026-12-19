// @vitest-environment jsdom
import { createElement, useCallback, useState } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCanvas } from '@/components/scene/scene-canvas';
import type { SceneSelection } from '@/components/scene/scene-editor-types';
import { useSceneShortcuts } from '@/components/scene/use-scene-shortcuts';
import {
  primitiveWorldBounds,
  rotateTarget,
  transformTarget,
  type SceneRecord,
} from '@/lib/scene';

import {
  frameFor,
  orbit,
  pathScene,
  pointerAt,
  pressEscape,
  renderTransformCanvas,
  rotationAbout,
  stubTransformCanvas,
  TRANSFORM_VIEW,
} from '@tests/support/scene-transform-canvas';
import {
  A,
  arc,
  B,
  C,
  expectMatrix,
  primitiveOf,
  rect,
  sceneWith,
  select,
} from '@tests/support/transform-ops';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: (key: string) => key }),
}));

/**
 * ─── LANDMARK: SCENE CANVAS TRANSFORM ─────────────────────────────────────
 * Жесты трансформации в канвасе: поворот одиночной фигуры/arc/path/группы,
 * живой индикатор угла, Shift 15°, один `onChange` на жест, отмена по
 * Escape/pointercancel, matrix-aware move и защита ручек вне «Выбора».
 * Разметка оверлея и гейтинг — в `scene-editor-canvas-transform-overlay`.
 */

function rotatedRectScene(): SceneRecord {
  const base = sceneWith(rect(A, 2, 2, 2, 2));
  return rotateTarget(base, transformTarget(base, select(A))!, 90);
}

function groupedScene(): SceneRecord {
  const groupId = 'grp_AAAAAAAAAA';
  return sceneWith(
    rect(A, 2, 2, 2, 2),
    { ...rect(B, 6, 2, 2, 2), groupId },
    { ...rect(C, 8, 2, 2, 2), groupId },
  );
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

describe('SceneCanvas: поворот', () => {
  it('одиночный rect на 90°: живой индикатор, ориентированная рамка и один onChange', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const { onChange, onSelect } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const selection = select(A);
    const frame = frameFor(scene, selection);
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 90);

    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    expect(screen.getByTestId('scene-transform-angle').textContent).toBe('90°');
    // Рамка повернулась вместе с фигурой: углы идут образами локальных.
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('160,80 160,160 80,160 80,80');
    const liveCircle = screen
      .getByTestId('scene-rotate-handle')
      .querySelector('circle')!;
    expect(Number(liveCircle.getAttribute('cx'))).toBeCloseTo(184, 3);
    expect(Number(liveCircle.getAttribute('cy'))).toBeCloseTo(120, 3);

    pointerAt('up', target.x, target.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    // Жест за ручку не меняет выделение.
    expect(onSelect).not.toHaveBeenCalled();
    const next = onChange.mock.calls[0][0] as SceneRecord;
    expectMatrix(primitiveOf(next, A).matrix, [0, 1, -1, 0, 6, 0]);
    expect(primitiveOf(next, A)).toMatchObject({ x: 2, y: 2, w: 2, h: 2 });
    expect(screen.queryByTestId('scene-transform-angle')).toBeNull();
  });

  it('поворот arc в группе: локальная дуга не меняется, матрица — вокруг центра группы', () => {
    // Одиночная дуга получает ручки вершин, а не поворот; поворот дуги как
    // участника полной группы остаётся доступен ручкой и проверяется здесь.
    const groupId = 'grp_AAAAAAAAAA';
    const scene = sceneWith(
      { ...arc(A, 7, 7, 2, 2, 0, 180), groupId },
      { ...rect(B, 2, 2, 2, 2), groupId },
    );
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A, B),
    });
    const frame = frameFor(scene, select(A, B));
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 90);
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    pointerAt('up', target.x, target.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    expect(next).toMatchObject({
      kind: 'arc',
      cx: 7,
      cy: 7,
      rx: 2,
      ry: 2,
      start: 0,
      end: 180,
      closed: false,
      width: 0.24,
      groupId,
    });
    expectMatrix(next.matrix, rotationAbout(frame.center, 90));
  });

  it('поворот path в группе: контуры не меняются, матрица — вокруг центра группы', () => {
    const groupId = 'grp_AAAAAAAAAA';
    const base = pathScene();
    // Прямоугольник под кривой: центр группы (16, 6), поворот на 90°
    // оставляет обе фигуры внутри холста 24×16.
    const scene = sceneWith(
      ...base.primitives.map((primitive) => ({ ...primitive, groupId })),
      { ...rect(B, 14, 8, 2, 2), groupId },
    );
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(C, B),
    });
    const frame = frameFor(scene, select(C, B));
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 90);
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    pointerAt('up', target.x, target.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, C);
    const original = primitiveOf(scene, C);
    expectMatrix(next.matrix, rotationAbout(frame.center, 90));
    if (next.kind !== 'path' || original.kind !== 'path')
      throw new Error('path');
    expect(next.contours).toEqual(original.contours);
  });

  it('Shift держит шаг 15° от начала жеста: 22° → 15°, 32° → 30°', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.rotateHandle;
    const at22 = orbit(frame.center, start, 22);
    const at32 = orbit(frame.center, start, 32);
    pointerAt('down', start.x, start.y);
    pointerAt('move', at22.x, at22.y, { shiftKey: true });
    expect(screen.getByTestId('scene-transform-angle').textContent).toBe('15°');
    pointerAt('move', at32.x, at32.y, { shiftKey: true });
    expect(screen.getByTestId('scene-transform-angle').textContent).toBe('30°');
    pointerAt('up', at32.x, at32.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    expectMatrix(
      primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A).matrix,
      rotationAbout(frame.center, 30),
    );
  });

  it('группа: M_i′ = D ∘ M_i, groupId сохранён, один onChange', () => {
    const scene = groupedScene();
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(B, C),
    });
    const frame = frameFor(scene, select(B, C));
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 90);
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    // Группа 6…10 × 2…4, центр (8, 3): после 90° мировой AABB 7…9 × 1…5.
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('280,40 360,40 360,200 280,200');
    pointerAt('up', target.x, target.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as SceneRecord;
    for (const id of [B, C]) {
      const primitive = primitiveOf(next, id);
      expectMatrix(primitive.matrix, [0, 1, -1, 0, 11, -5]);
      expect(primitive.groupId).toBe('grp_AAAAAAAAAA');
      expect(primitive).toMatchObject({ kind: 'rect', w: 2, h: 2 });
    }
    expect(primitiveWorldBounds(primitiveOf(next, B))).toMatchObject({
      x: 7,
      y: 1,
      w: 2,
      h: 2,
    });
  });

  it('Escape отменяет жест и не даёт шорткату снять выделение', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const onChange = vi.fn();
    render(createElement(ShortcutHost, { scene, onChange }));
    const frame = frameFor(scene, select(A));
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 30);
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    expect(screen.getByTestId('scene-transform-angle')).toBeTruthy();

    pressEscape();
    expect(screen.queryByTestId('scene-transform-angle')).toBeNull();
    // Шорткат Esc не сработал: выделение и ручки на месте.
    expect(screen.getAllByTestId('scene-resize-handle')).toHaveLength(4);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 160,80 160,160 80,160');
    // Отпускание после отмены ничего не пишет.
    pointerAt('move', target.x + 1, target.y);
    pointerAt('up', target.x + 1, target.y);
    expect(onChange).not.toHaveBeenCalled();

    // Второй Esc уже без жеста доходит до шортката и снимает выделение.
    pressEscape();
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('scene-transform-frame')).toHaveLength(0);
  });

  it('pointercancel отменяет поворот без onChange и возвращает рамку', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.rotateHandle;
    const target = orbit(frame.center, start, 30);
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    expect(screen.getByTestId('scene-transform-angle')).toBeTruthy();
    pointerAt('cancel', target.x, target.y);
    expect(screen.queryByTestId('scene-transform-angle')).toBeNull();
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 160,80 160,160 80,160');
    pointerAt('up', target.x, target.y);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('SceneCanvas: move и защита ручек', () => {
  it('move повёрнутой фигуры сдвигает матрицу (e/f), не трогая локальную геометрию', () => {
    const scene = rotatedRectScene();
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    pointerAt('down', 3, 3);
    pointerAt('move', 5, 3);
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('240,80 240,160 160,160 160,80');
    pointerAt('up', 5, 3);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    expectMatrix(next.matrix, [0, 1, -1, 0, 8, 0]);
    expect(next).toMatchObject({ x: 2, y: 2, w: 2, h: 2 });
  });

  it('«Рамка» не перехватывает клик по углу, где в «Выборе» была бы ручка', () => {
    const scene = sceneWith(rect(A, 2, 2, 2, 2));
    const { onChange, onSelect } = renderTransformCanvas(scene, {
      selection: select(A),
      tool: 'marquee',
    });
    expect(screen.queryAllByTestId('scene-resize-handle')).toHaveLength(0);
    pointerAt('down', 2, 2);
    pointerAt('move', 5, 5);
    pointerAt('up', 5, 5);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenLastCalledWith(select(A));
  });
});

const noop = () => undefined;

/** Родитель с настоящими шорткатами редактора: проверяет порядок Escape. */
function ShortcutHost({
  scene,
  onChange,
}: {
  scene: SceneRecord;
  onChange: (next: SceneRecord) => void;
}) {
  const [selection, setSelection] = useState<SceneSelection>(select(A));
  const onSelect = useCallback(
    (next: SceneSelection) => setSelection(next),
    [],
  );
  useSceneShortcuts({
    readOnly: false,
    saveNow: noop,
    undoEdit: noop,
    redoEdit: noop,
    mutate: noop,
    deleteSelection: noop,
    copySelection: noop,
    pasteClipboard: noop,
    duplicateSelection: noop,
    selectAll: noop,
    groupSelection: noop,
    ungroupSelection: noop,
    setTool: noop,
    tool: 'select',
    scene,
    selection,
    setSelection,
  });
  return createElement(SceneCanvas, {
    scene,
    tool: 'select',
    role: 'floor',
    selection,
    view: TRANSFORM_VIEW,
    onChange,
    onSelect,
    onViewChange: noop,
  });
}
