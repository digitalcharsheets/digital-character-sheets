import { describe, expect, it } from 'vitest';

import {
  applyMatrix,
  makeEllipse,
  makeLabel,
  makePolyline,
  primitiveWorldBounds,
  resizeTarget,
  transformTarget,
  type ResizeCorner,
  type ScenePathPrimitive,
  type ScenePoint,
} from '@/lib/scene';

import {
  A,
  arc,
  expectMatrix,
  expectPoint,
  LABEL,
  polygon,
  primitiveOf,
  rect,
  sceneWith,
  select,
  TRANSFORM_GRID,
} from '@tests/support/transform-ops';

/**
 * Resize одиночной фигуры: identity rect/ellipse/label идут прежним путём
 * (`resizePrimitiveInGrid`), arc/path/polygon/polyline и трансформированные
 * rect/ellipse — в локальных осях (`M' = M · S_local`), метка с матрицей —
 * равномерно вокруг мирового центра. Resize группы — в
 * `scene-transform-ops-group.test.ts`.
 */

describe('resizeTarget: identity rect/ellipse/label — прежний путь', () => {
  it('rect: снап 0.5, клэмп и минимум 0.5 без матрицы', () => {
    const scene = sceneWith(rect(A, 2, 2, 4, 3));
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: 9, y: 7 });
    expect(primitiveOf(resized, A)).toMatchObject({
      kind: 'rect',
      x: 2,
      y: 2,
      w: 7,
      h: 5,
    });
    expect(primitiveOf(resized, A).matrix).toBeUndefined();

    const tiny = resizeTarget(scene, target, 'se', { x: 2, y: 2 });
    expect(primitiveOf(tiny, A)).toMatchObject({ w: 0.5, h: 0.5 });

    const far = primitiveOf(
      resizeTarget(scene, target, 'se', { x: 40, y: 40 }),
      A,
    );
    expect(far.kind).toBe('rect');
    if (far.kind !== 'rect') return;
    expect(far.x + far.w).toBeLessThanOrEqual(TRANSFORM_GRID.cols);
    expect(far.y + far.h).toBeLessThanOrEqual(TRANSFORM_GRID.rows);
  });

  it('ellipse: прежний путь, минимум 1 клетка по диаметру', () => {
    const ellipse = makeEllipse(
      TRANSFORM_GRID,
      { x: 4, y: 4 },
      { x: 8, y: 7 },
      'floor',
    )!;
    const scene = sceneWith({ ...ellipse, id: A });
    const target = transformTarget(scene, select(A))!;
    const resized = primitiveOf(
      resizeTarget(scene, target, 'se', { x: 10, y: 9 }),
      A,
    );
    expect(resized).toMatchObject({
      kind: 'ellipse',
      cx: 7,
      cy: 6.5,
      rx: 3,
      ry: 2.5,
    });
    expect(resized.matrix).toBeUndefined();
    const tiny = primitiveOf(
      resizeTarget(scene, target, 'se', { x: 4, y: 4 }),
      A,
    );
    expect(tiny).toMatchObject({ kind: 'ellipse', rx: 0.5, ry: 0.5 });
  });

  it('label: прежний путь через size, без матрицы', () => {
    const label = makeLabel(TRANSFORM_GRID, { x: 8, y: 6 }, 'Hi');
    const scene = sceneWith({ ...label, id: LABEL });
    const target = transformTarget(scene, select(LABEL))!;
    // Стартовая диагональ рамки hypot(0.6, 0.3); точка (8.5, 6.5) даёт ×1.054.
    const resized = primitiveOf(
      resizeTarget(scene, target, 'se', { x: 8.5, y: 6.5 }),
      LABEL,
    );
    expect(resized.kind).toBe('label');
    if (resized.kind !== 'label') return;
    expect(resized.size).toBeCloseTo(1.05, 2);
    expect(resized.x).toBe(8);
    expect(resized.y).toBe(6);
    expect(resized.matrix).toBeUndefined();
  });
});

describe("resizeTarget: одиночные локальные оси (M' = M · S_local)", () => {
  const unitSquare = () => sceneWith(polygon(A, 2, 2, 4, 3));
  /** Метка «Hi» в (8,6) с матрицей равномерного масштаба ×2 вокруг якоря. */
  const scaledLabelScene = () =>
    sceneWith({
      ...makeLabel(TRANSFORM_GRID, { x: 8, y: 6 }, 'Hi'),
      id: LABEL,
      matrix: [2, 0, 0, 2, -8, -6],
    });

  it('polygon identity: S_local вокруг противоположного угла', () => {
    const scene = unitSquare();
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: 10, y: 8 });
    expectMatrix(primitiveOf(resized, A).matrix, [2, 0, 0, 2, -2, -2]);
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expect(bounds.x).toBeCloseTo(2, 6);
    expect(bounds.y).toBeCloseTo(2, 6);
    expect(bounds.w).toBeCloseTo(8, 6);
    expect(bounds.h).toBeCloseTo(6, 6);
    // Локальная геометрия не переписана.
    expect(primitiveOf(resized, A)).toMatchObject({
      kind: 'polygon',
      points: [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 6, y: 5 },
        { x: 2, y: 5 },
      ],
    });
  });

  it('Shift (uniform): один f по оси с большим отклонением |ratio − 1|', () => {
    const scene = unitSquare();
    const target = transformTarget(scene, select(A))!;
    // Сырые отношения: sx = 2, sy = 1.8333 → f = 2 по X.
    const resized = resizeTarget(
      scene,
      target,
      'se',
      { x: 10, y: 7.5 },
      { uniform: true },
    );
    expectMatrix(primitiveOf(resized, A).matrix, [2, 0, 0, 2, -2, -2]);
  });

  it('отрицательное/нулевое отношение прижимается к минимуму без flip', () => {
    const scene = unitSquare();
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: -10, y: -10 });
    expectMatrix(
      primitiveOf(resized, A).matrix,
      [0.125, 0, 0, 0.166667, 1.75, 1.666666],
    );
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    // Матрица округляется до 1e-6, поэтому границы — с допуском 1e-5.
    expect(bounds.x).toBeCloseTo(2, 5);
    expect(bounds.y).toBeCloseTo(2, 5);
    expect(bounds.w).toBeCloseTo(0.5, 5);
    expect(bounds.h).toBeCloseTo(0.5, 5);
  });

  it('polyline identity: якорь — противоположный угол, матрица появляется', () => {
    const line = makePolyline(
      [
        { x: 4, y: 10 },
        { x: 8, y: 12 },
      ],
      'wall',
    );
    const scene = sceneWith({ ...line, id: A });
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'nw', { x: 2, y: 8 });
    expectMatrix(primitiveOf(resized, A).matrix, [1.5, 0, 0, 2, -4, -12]);
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expectPoint({ x: bounds.x, y: bounds.y }, 2, 8);
    expect(bounds.w).toBeCloseTo(6, 6);
    expect(bounds.h).toBeCloseTo(4, 6);
  });

  it('arc identity: локальные оси, дуга остаётся дугой', () => {
    const scene = sceneWith(arc(A, 6, 6, 2, 1.5));
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: 10, y: 9 });
    expectMatrix(primitiveOf(resized, A).matrix, [1.5, 0, 0, 2, -2, -6]);
    expect(primitiveOf(resized, A).kind).toBe('arc');
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expectPoint({ x: bounds.x, y: bounds.y }, 4, 6);
    expect(bounds.w).toBeCloseTo(6, 6);
    expect(bounds.h).toBeCloseTo(3, 6);
  });

  it('path identity: локальные оси', () => {
    // Прямые сегменты L, чтобы localBounds был ровно 3..7 × 3..6.
    const path: ScenePathPrimitive = {
      id: A,
      kind: 'path',
      role: 'wall',
      opacity: 1,
      fillRule: 'evenodd',
      width: 0.24,
      contours: [
        {
          closed: false,
          start: { x: 3, y: 3 },
          segments: [
            { type: 'L', x: 7, y: 3 },
            { type: 'L', x: 7, y: 6 },
          ],
        },
      ],
    };
    const scene = sceneWith(path);
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: 11, y: 9 });
    expectMatrix(primitiveOf(resized, A).matrix, [2, 0, 0, 2, -3, -3]);
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expectPoint({ x: bounds.x, y: bounds.y }, 3, 3);
    expect(bounds.w).toBeCloseTo(8, 6);
    expect(bounds.h).toBeCloseTo(6, 6);
  });

  it("трансформированный rect: якорь в мире закреплён, M' = M · S_local", () => {
    // rect (2,2,4,3), повёрнут на 90° вокруг центра (4,3.5).
    const scene = sceneWith(rect(A, 2, 2, 4, 3, [0, 1, -1, 0, 7.5, -0.5]));
    const target = transformTarget(scene, select(A))!;
    // Локальная точка (10, 6.5) → мир (1, 9.5); sx = 2, sy = 1.5.
    const resized = resizeTarget(scene, target, 'se', { x: 1, y: 9.5 });
    expectMatrix(primitiveOf(resized, A).matrix, [0, 2, -1.5, 0, 8.5, -2.5]);
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expectPoint({ x: bounds.x, y: bounds.y }, 1, 1.5);
    expect(bounds.w).toBeCloseTo(4.5, 6);
    expect(bounds.h).toBeCloseTo(8, 6);
    // Закреплённый угол nw (2,2) остался в мире (5.5, 1.5).
    const anchorWorld = applyMatrix(primitiveOf(resized, A).matrix!, {
      x: 2,
      y: 2,
    });
    expectPoint(anchorWorld, 5.5, 1.5);
    // Локальная геометрия не изменилась.
    expect(primitiveOf(resized, A)).toMatchObject({ x: 2, y: 2, w: 4, h: 3 });
  });

  it('трансформированный ellipse: минимум 1 клетка по локальным осям', () => {
    const ellipse = makeEllipse(
      TRANSFORM_GRID,
      { x: 2, y: 2.5 },
      { x: 6, y: 5.5 },
      'floor',
    )!;
    const scene = sceneWith({
      ...ellipse,
      id: A,
      matrix: [1, 0, 0, 1, 0.5, 0],
    });
    const target = transformTarget(scene, select(A))!;
    const resized = resizeTarget(scene, target, 'se', { x: 2.5, y: 2.5 });
    const bounds = primitiveWorldBounds(primitiveOf(resized, A));
    expect(bounds.w).toBeCloseTo(1, 5);
    expect(bounds.h).toBeCloseTo(1, 5);
    expect(bounds.x).toBeCloseTo(2.5, 5);
    expect(bounds.y).toBeCloseTo(2.5, 5);
  });

  it('label с матрицей: равномерный масштаб вокруг мирового центра', () => {
    const scene = scaledLabelScene();
    const target = transformTarget(scene, select(LABEL))!;
    // Стартовый угол se в мире: (9.2, 6.6); |C→угол| = hypot(1.2, 0.6);
    // точка (10.4, 7.2) вдвое дальше — f = 2.
    const resized = resizeTarget(scene, target, 'se', { x: 10.4, y: 7.2 });
    expectMatrix(primitiveOf(resized, LABEL).matrix, [4, 0, 0, 4, -24, -18]);
    // Якорь метки (M·(8,6)) остался в (8,6), центр мира не сдвинулся.
    const bounds = primitiveWorldBounds(primitiveOf(resized, LABEL));
    expectPoint(
      { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 },
      8,
      6,
    );
    expect(bounds.w).toBeCloseTo(4.8, 6);
    expect(bounds.h).toBeCloseTo(2.4, 6);
  });

  it('label с матрицей: f прижимается к положительному минимуму', () => {
    const scene = scaledLabelScene();
    const target = transformTarget(scene, select(LABEL))!;
    // Курсор в центре: f → 0, но клэмп σ2 = 0.01 даёт f = 0.005.
    const tiny = primitiveOf(
      resizeTarget(scene, target, 'se', { x: 8, y: 6 }),
      LABEL,
    ).matrix!;
    expect(tiny[0]).toBeCloseTo(0.01, 6);
    expect(tiny[3]).toBeCloseTo(0.01, 6);
    expect(tiny[0] * tiny[3]).toBeGreaterThan(0);
    // Курсор далеко: f ограничен σ1 = 100 (f = 50), якорь метки остаётся в
    // центре, поэтому мир метки не выходит за холст (текст не ограничен).
    const far = resizeTarget(scene, target, 'se', { x: 88, y: 6 });
    expect(far).not.toBe(scene);
    expectMatrix(primitiveOf(far, LABEL).matrix, [100, 0, 0, 100, -792, -594]);
    const anchor = applyMatrix(primitiveOf(far, LABEL).matrix!, { x: 8, y: 6 });
    expectPoint(anchor, 8, 6);
  });

  it('выход за холст, нечисловая точка и исходный угол — исходная сцена', () => {
    const scene = sceneWith(polygon(A, 8, 6, 4, 3));
    const target = transformTarget(scene, select(A))!;
    expect(resizeTarget(scene, target, 'se', { x: 30, y: 20 })).toBe(scene);
    expect(resizeTarget(scene, target, 'se', { x: Number.NaN, y: 5 })).toBe(
      scene,
    );
    // Без изменений (курсор в исходном углу) — та же сцена.
    expect(resizeTarget(scene, target, 'se', { x: 12, y: 9 })).toBe(scene);
  });
});

describe('resizeTarget: якорь — противоположный угол', () => {
  it('для каждого corner противоположный угол закреплён, масштаб 2×', () => {
    const scene = sceneWith(polygon(A, 6, 6, 4, 3));
    const target = transformTarget(scene, select(A))!;
    const corners: Record<ResizeCorner, ScenePoint> = {
      nw: { x: 6, y: 6 },
      ne: { x: 10, y: 6 },
      se: { x: 10, y: 9 },
      sw: { x: 6, y: 9 },
    };
    const anchorOf: Record<ResizeCorner, ResizeCorner> = {
      nw: 'se',
      ne: 'sw',
      se: 'nw',
      sw: 'ne',
    };
    for (const corner of Object.keys(corners) as ResizeCorner[]) {
      const cornerLocal = corners[corner];
      const anchorLocal = corners[anchorOf[corner]];
      // Точка вдвое дальше от якоря по обеим осям: sx = sy = 2.
      const worldPoint = {
        x: 2 * cornerLocal.x - anchorLocal.x,
        y: 2 * cornerLocal.y - anchorLocal.y,
      };
      const resized = resizeTarget(scene, target, corner, worldPoint);
      const matrix = primitiveOf(resized, A).matrix!;
      // Якорь остался на месте в мире, перетаскиваемый угол — в worldPoint.
      const anchorWorld = applyMatrix(matrix, anchorLocal);
      expectPoint(anchorWorld, anchorLocal.x, anchorLocal.y);
      const draggedWorld = applyMatrix(matrix, cornerLocal);
      expectPoint(draggedWorld, worldPoint.x, worldPoint.y);
      const bounds = primitiveWorldBounds(primitiveOf(resized, A));
      expect(bounds.w).toBeCloseTo(8, 6);
      expect(bounds.h).toBeCloseTo(6, 6);
    }
  });
});
