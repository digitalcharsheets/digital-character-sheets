// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  makeEllipse,
  makeLabel,
  makePolygon,
  makePolyline,
  transformTarget,
  type SceneRecord,
} from '@/lib/scene';

import { TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import {
  frameFor,
  pathScene,
  pointerAt,
  renderTransformCanvas,
  rotationAbout,
  scaleAbout,
  stubTransformCanvas,
} from '@tests/support/scene-transform-canvas';
import {
  A,
  arc,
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
 * ─── LANDMARK: SCENE CANVAS TRANSFORM RESIZE ──────────────────────────────
 * Масштаб ручками в канвасе: identity rect/ellipse/label идут прежним путём
 * (`resizePrimitiveInGrid`: снап 0.5, клэмп, `size` метки), трансформированная
 * фигура и кривые (polygon/polyline/arc/path) — в локальных осях
 * `M' = M ∘ S_local` с закреплённым противоположным углом; метка с матрицей
 * масштабируется равномерно вокруг мирового центра. Группа — в соседнем
 * `scene-editor-canvas-transform-resize-group`.
 */

beforeEach(() => {
  stubTransformCanvas();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const labelAt = (x: number, y: number, text = 'Метка'): SceneRecord =>
  sceneWith({
    ...makeLabel(TEST_SCENE_GRID, { x, y }, text, { size: 1 }),
    id: A,
  });

describe('SceneCanvas: resize identity-фигур (прежний путь)', () => {
  it('rect: снап 0.5, противоположный угол закреплён, matrix не появляется', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    pointerAt('down', 6, 6);
    pointerAt('move', 8, 8);
    // Рамка идёт за превью: 2…8 × 2…8.
    expect(
      screen.getByTestId('scene-transform-frame').getAttribute('points'),
    ).toBe('80,80 320,80 320,320 80,320');
    pointerAt('up', 8, 8);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    expect(next).toMatchObject({ x: 2, y: 2, w: 6, h: 6 });
    expect(next.matrix).toBeUndefined();
  });

  it('rect: клэмп по холсту и минимальный размер 0.5 клетки', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 4));
    const first = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 6, 6);
    pointerAt('move', 100, 100);
    pointerAt('up', 100, 100);
    const clamped = primitiveOf(
      first.onChange.mock.calls[0][0] as SceneRecord,
      A,
    );
    expect(clamped).toMatchObject({ x: 2, y: 2, w: 22, h: 14 });
    expect(clamped.kind === 'rect' ? clamped.x + clamped.w : null).toBe(24);
    expect(clamped.kind === 'rect' ? clamped.y + clamped.h : null).toBe(16);
    cleanup();

    const second = renderTransformCanvas(scene, { selection: select(A) });
    pointerAt('down', 6, 6);
    pointerAt('move', 2.2, 2.2);
    pointerAt('up', 2.2, 2.2);
    expect(
      primitiveOf(second.onChange.mock.calls[0][0] as SceneRecord, A),
    ).toMatchObject({ x: 2, y: 2, w: 0.5, h: 0.5 });
  });

  it('ellipse: тянется через габаритную рамку, полуоси — половина сторон', () => {
    const scene = sceneWith({
      ...makeEllipse(TEST_SCENE_GRID, { x: 3, y: 3 }, { x: 7, y: 7 }, 'water')!,
      id: A,
    });
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    pointerAt('down', 7, 7);
    pointerAt('move', 9, 9);
    pointerAt('up', 9, 9);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    expect(next).toMatchObject({ cx: 6, cy: 6, rx: 3, ry: 3 });
    expect(next.matrix).toBeUndefined();
  });

  it('label: угол меняет size вокруг центра, локальные x/y не двигаются', () => {
    const scene = labelAt(5, 5);
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    // Угол se рамки метки; сдвиг на вектор от центра до угла удваивает size.
    const start = frame.corners.se;
    const target = { x: start.x + 0.75, y: start.y + 0.3 };
    pointerAt('down', start.x, start.y);
    pointerAt('move', target.x, target.y);
    pointerAt('up', target.x, target.y);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    expect(next).toMatchObject({
      kind: 'label',
      x: 5,
      y: 5,
      text: 'Метка',
      size: 2,
    });
    expect(next.matrix).toBeUndefined();
  });
});

describe('SceneCanvas: resize в локальных осях (M′ = M ∘ S_local)', () => {
  it('повёрнутый rect: масштаб вдоль локальных осей, угол закреплён', () => {
    const scene = sceneWith(
      rect(A, 2, 2, 4, 4, rotationAbout({ x: 4, y: 4 }, 90)),
    );
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    // ne локального bbox — мировая точка (6, 6); тянем её в (8, 6).
    const start = frame.corners.ne;
    expect(start).toEqual({ x: 6, y: 6 });
    pointerAt('down', start.x, start.y);
    pointerAt('move', 8, 6);
    pointerAt('up', 8, 6);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    // S_local: sx=1, sy=1.5 вокруг локального sw (2, 6); M' = M ∘ S_local.
    expectMatrix(next.matrix, [0, 1, -1.5, 0, 11, 0]);
    expect(next).toMatchObject({ x: 2, y: 2, w: 4, h: 4 });
  });

  it('polygon: identity-полигон получает matrix, вершины не меняются', () => {
    const points = [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ];
    const polygon = { ...makePolygon(points, 'floor'), id: A };
    const scene = sceneWith(polygon);
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.corners.se;
    expect(start).toEqual({ x: 6, y: 5 });
    pointerAt('down', start.x, start.y);
    pointerAt('move', 10, 5);
    pointerAt('up', 10, 5);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    // S_local вокруг nw (2, 2): sx=2, sy=1 → matrix = [2,0,0,1,-2,0].
    expectMatrix(next.matrix, [2, 0, 0, 1, -2, 0]);
    expect(next).toMatchObject({ kind: 'polygon', points });
  });

  it('polyline: локальные оси, противоположный угол остаётся на месте', () => {
    const points = [
      { x: 2, y: 2 },
      { x: 6, y: 4 },
    ];
    const polyline = { ...makePolyline(points, 'wall'), id: A };
    const scene = sceneWith(polyline);
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.corners.nw;
    expect(start).toEqual({ x: 2, y: 2 });
    pointerAt('down', start.x, start.y);
    pointerAt('move', 0, 2);
    pointerAt('up', 0, 2);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    // S_local вокруг se (6, 4): sx=1.5, sy=1 → matrix = [1.5,0,0,1,-3,0].
    expectMatrix(next.matrix, [1.5, 0, 0, 1, -3, 0]);
    expect(next).toMatchObject({ kind: 'polyline', points });
  });

  it('arc: дуга масштабируется в локальных осях, параметры дуги прежние', () => {
    const scene = sceneWith(arc(A, 7, 7, 2, 2, 0, 180));
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.corners.se;
    expect(start).toEqual({ x: 9, y: 9 });
    pointerAt('down', start.x, start.y);
    pointerAt('move', 11, 10);
    pointerAt('up', 11, 10);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    // S_local вокруг nw (5, 7): sx=sy=1.5 → [1.5,0,0,1.5,-2.5,-3.5].
    expectMatrix(next.matrix, [1.5, 0, 0, 1.5, -2.5, -3.5]);
    expect(next).toMatchObject({
      kind: 'arc',
      cx: 7,
      cy: 7,
      rx: 2,
      ry: 2,
      start: 0,
      end: 180,
      width: 0.24,
    });
  });

  it('path: контуры прежние, matrix — локальный масштаб вокруг противоположного угла', () => {
    const scene = pathScene();
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(C),
    });
    const frame = frameFor(scene, select(C));
    const start = frame.corners.se;
    pointerAt('down', start.x, start.y);
    pointerAt('move', start.x + 2, start.y + 1);
    pointerAt('up', start.x + 2, start.y + 1);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, C);
    const original = primitiveOf(scene, C);
    // Оракул: worldPoint = start + (2, 1); identity ⇒ localPoint = worldPoint.
    const target = transformTarget(scene, select(C));
    if (!target || target.kind !== 'single') throw new Error('single expected');
    const local = target.localBounds;
    const anchor = { x: local.x, y: local.y };
    const dragged = { x: local.x + local.w, y: local.y + local.h };
    const sx = (start.x + 2 - anchor.x) / (dragged.x - anchor.x);
    const sy = (start.y + 1 - anchor.y) / (dragged.y - anchor.y);
    expectMatrix(next.matrix, scaleAbout(anchor, sx, sy));
    if (next.kind !== 'path' || original.kind !== 'path')
      throw new Error('path');
    expect(next.contours).toEqual(original.contours);
  });

  it('label с матрицей: равномерный масштаб вокруг мирового центра', () => {
    // Метка в (5, 5) с масштабом ×2 вокруг того же центра: мир 3.5…6.5 × 4.4…5.6.
    const scene = sceneWith({
      ...makeLabel(TEST_SCENE_GRID, { x: 5, y: 5 }, 'Метка', { size: 1 }),
      id: A,
      matrix: [2, 0, 0, 2, -5, -5],
    });
    const { onChange } = renderTransformCanvas(scene, {
      selection: select(A),
    });
    const frame = frameFor(scene, select(A));
    const start = frame.corners.se;
    pointerAt('down', start.x, start.y);
    // Сдвиг на вектор (1.5, 0.6) удваивает расстояние до центра (5, 5).
    pointerAt('move', start.x + 1.5, start.y + 0.6);
    pointerAt('up', start.x + 1.5, start.y + 0.6);
    expect(onChange).toHaveBeenCalledTimes(1);
    const next = primitiveOf(onChange.mock.calls[0][0] as SceneRecord, A);
    // f=2: D = [2,0,0,2,-5,-5]; M' = D ∘ M = [4,0,0,4,-15,-15].
    expectMatrix(next.matrix, [4, 0, 0, 4, -15, -15]);
    expect(next).toMatchObject({
      kind: 'label',
      x: 5,
      y: 5,
      text: 'Метка',
      size: 1,
    });
  });
});
