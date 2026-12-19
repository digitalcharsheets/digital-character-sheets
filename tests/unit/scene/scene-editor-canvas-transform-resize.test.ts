// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeEllipse, makeLabel, type SceneRecord } from '@/lib/scene';

import {
  arcPrimitive,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
} from '@tests/support/scene-affine-fixtures';
import { TEST_SCENE_GRID } from '@tests/support/scene-fixtures';
import {
  frameFor,
  pointerAt,
  renderTransformCanvas,
  rotationAbout,
  stubTransformCanvas,
} from '@tests/support/scene-transform-canvas';
import {
  A,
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
 * фигура — в локальных осях `M' = M ∘ S_local` с закреплённым противоположным
 * углом; метка с матрицей масштабируется равномерно вокруг мирового центра.
 * У polygon/polyline/arc/path ручек масштаба нет — их заменяют ручки вершин.
 * Группа — в соседнем `scene-editor-canvas-transform-resize-group`.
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

  it('polygon/polyline/arc/path: ручки вершин вместо resize-ручек трансформации', () => {
    // У vertex-видов resize/rotate-ручек нет: их заменяют ручки вершин
    // (полигон с дыркой — 8, ломаная — 2, path с C — 3 якоря + 2 контроля,
    // дуга — центр, rx/ry и два конца). Числовой масштаб остаётся в
    // инспекторе, а математика локальных осей покрыта `scene-transform-ops`.
    const cases = [
      {
        label: 'polygon',
        primitive: polygonPrimitive({ id: A }),
        handles: 8,
        guides: 0,
      },
      {
        label: 'polyline',
        primitive: polylinePrimitive({ id: A }),
        handles: 2,
        guides: 0,
      },
      {
        label: 'path',
        primitive: pathPrimitive({ id: A }),
        handles: 5,
        guides: 2,
      },
      {
        label: 'arc',
        primitive: arcPrimitive({ id: A }),
        handles: 5,
        guides: 4,
      },
    ];
    for (const item of cases) {
      renderTransformCanvas(sceneWith(item.primitive), {
        selection: select(A),
      });
      expect(
        screen.queryAllByTestId('scene-resize-handle'),
        item.label,
      ).toHaveLength(0);
      expect(
        screen.queryAllByTestId('scene-rotate-handle'),
        item.label,
      ).toHaveLength(0);
      expect(
        screen.queryAllByTestId('scene-transform-frame'),
        item.label,
      ).toHaveLength(0);
      expect(
        screen.getAllByTestId('scene-vertex-handle'),
        item.label,
      ).toHaveLength(item.handles);
      if (item.guides > 0) {
        expect(
          screen.getByTestId('scene-vertex-guides').querySelectorAll('line'),
          item.label,
        ).toHaveLength(item.guides);
      } else {
        expect(
          screen.queryByTestId('scene-vertex-guides'),
          item.label,
        ).toBeNull();
      }
      cleanup();
    }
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
