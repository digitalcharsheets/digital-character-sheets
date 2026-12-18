import { expect } from 'vitest';

import {
  applyMatrix,
  clampSceneToGrid,
  duplicatePrimitives,
  labelLocalBounds,
  linearSvd,
  marqueeSelection,
  movePrimitivesInGrid,
  primitiveAtPoint,
  primitiveBounds,
  primitiveContainsPoint,
  primitiveMoveBounds,
  primitiveWorldBounds,
  primitiveWorldCanvasBounds,
  primitiveWorldContainsPoint,
  primitiveWorldMoveBounds,
  resizePrimitiveInGrid,
  segmentEnd,
  segmentStart,
  selectionBounds,
  toCurveContours,
  toWorldContours,
  toWorldSegments,
  translatePrimitive,
  translateSelectionInGrid,
  type CurveArc,
  type CurveContour,
  type SceneMatrix,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  arcPoint,
  arcPrimitive,
  DEG,
  ellipsePrimitive,
  expectedWorldArcPoint,
  labelPrimitive,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  REFLECT_DIAG,
  REFLECT_X,
  ROTATE_30,
  ROTATE_90,
  SKEW_X,
} from '@tests/support/scene-affine-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Сценарии проверки мировой геометрии для `scene-affine-geometry.test.ts`.
 * Вынесены в support (как `expect*`-хелперы data-upgrade), чтобы тестовый
 * файл оставался в лимите 400 строк, а проверки читались по смыслу.
 */

export function sceneOf(...primitives: ScenePrimitive[]): SceneRecord {
  return makeTestScene({ primitives });
}

export function mapped(matrix: SceneMatrix, x: number, y: number): ScenePoint {
  return applyMatrix(matrix, { x, y });
}

export function expectPointClose(
  actual: ScenePoint,
  expected: ScenePoint,
  digits = 7,
): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

export function worldArcPoint(arc: CurveArc, u: number): ScenePoint {
  return arcPoint(arc, arc.start + (arc.end - arc.start) * u);
}

export function localArcOf(primitive: ScenePrimitive, index: number): CurveArc {
  const segments = toWorldSegments(primitive);
  const segment = segments[index];
  if (!segment || segment.kind !== 'A') throw new Error('ожидалась дуга A');
  return segment;
}

/** Цепочка контура непрерывна: конец сегмента совпадает с началом следующего. */
export function expectConnected(contour: CurveContour): void {
  for (let index = 1; index < contour.segments.length; index += 1) {
    expectPointClose(
      segmentStart(contour.segments[index]),
      segmentEnd(contour.segments[index - 1]),
    );
  }
  if (contour.closed && contour.segments.length > 0) {
    expectPointClose(
      segmentStart(contour.segments[0]),
      segmentEnd(contour.segments[contour.segments.length - 1]),
    );
  }
}

/** Ожидаемый AABB эллипса `(cx, cy, rx, ry)` под матрицей — SVD полуосей. */
function expectedEllipseBounds(
  matrix: SceneMatrix,
  rx = 3,
  ry = 3,
  cx = 8,
  cy = 8,
): { x: number; y: number; w: number; h: number } {
  const [a, b, c, d] = matrix;
  const svd = linearSvd(a * rx, c * ry, b * rx, d * ry);
  const phi = svd.rotation * DEG;
  const halfW = Math.hypot(
    svd.sigma1 * Math.cos(phi),
    svd.sigma2 * Math.sin(phi),
  );
  const halfH = Math.hypot(
    svd.sigma1 * Math.sin(phi),
    svd.sigma2 * Math.cos(phi),
  );
  const center = mapped(matrix, cx, cy);
  return {
    x: center.x - halfW,
    y: center.y - halfH,
    w: halfW * 2,
    h: halfH * 2,
  };
}

function expectEllipseWorldBounds(
  bounds: { x: number; y: number; w: number; h: number },
  matrix: SceneMatrix,
): void {
  const expected = expectedEllipseBounds(matrix);
  expect(bounds.x).toBeCloseTo(expected.x, 8);
  expect(bounds.y).toBeCloseTo(expected.y, 8);
  expect(bounds.w).toBeCloseTo(expected.w, 8);
  expect(bounds.h).toBeCloseTo(expected.h, 8);
}

/** Точки мировой дуги на долях `u` совпадают с образом `M·p(t)` и концами. */
function expectArcImagePoints(
  world: CurveArc,
  matrix: SceneMatrix,
  startDeg: number,
  endDeg: number,
  mirrored: boolean,
): void {
  const localSpec = { cx: 8, cy: 8, rx: 4, ry: 2, rotation: 0 };
  const startPoint = {
    x: 8 + 4 * Math.cos(startDeg * DEG),
    y: 8 + 2 * Math.sin(startDeg * DEG),
  };
  const endPoint = {
    x: 8 + 4 * Math.cos(endDeg * DEG),
    y: 8 + 2 * Math.sin(endDeg * DEG),
  };
  expectPointClose(
    worldArcPoint(world, 0),
    mapped(
      matrix,
      (mirrored ? endPoint : startPoint).x,
      (mirrored ? endPoint : startPoint).y,
    ),
  );
  expectPointClose(
    worldArcPoint(world, 1),
    mapped(
      matrix,
      (mirrored ? startPoint : endPoint).x,
      (mirrored ? startPoint : endPoint).y,
    ),
  );
  for (let step = 0; step <= 10; step += 1) {
    expectPointClose(
      worldArcPoint(world, step / 10),
      expectedWorldArcPoint(
        localSpec,
        startDeg * DEG,
        endDeg * DEG,
        matrix,
        step / 10,
      ),
    );
  }
}

/** Все семь видов под матрицей: контуры/сегменты — образ локальной геометрии. */
export function expectAllKindsUnderMatrix(matrix: SceneMatrix): void {
  const rect = toWorldContours(rectPrimitive({ matrix }));
  expect(rect).toHaveLength(1);
  expect(rect[0].closed).toBe(true);
  expect(rect[0].segments.map((segment) => segment.kind)).toEqual([
    'L',
    'L',
    'L',
    'L',
  ]);
  const corners = [
    mapped(matrix, 4, 4),
    mapped(matrix, 10, 4),
    mapped(matrix, 10, 7),
    mapped(matrix, 4, 7),
  ];
  rect[0].segments.forEach((segment, index) => {
    if (segment.kind !== 'L') throw new Error('L ожидалась');
    expectPointClose(segment.a, corners[index]);
    expectPointClose(segment.b, corners[(index + 1) % 4]);
  });
  expectConnected(rect[0]);

  // Эллипс: одна замкнутая пара дуг; AABB — SVD образа полуосей.
  const ellipsePrim = ellipsePrimitive({ matrix });
  const ellipse = toWorldContours(ellipsePrim);
  expect(ellipse).toHaveLength(1);
  expect(ellipse[0].closed).toBe(true);
  expect(ellipse[0].segments.map((segment) => segment.kind)).toEqual([
    'A',
    'A',
  ]);
  expectEllipseWorldBounds(primitiveWorldBounds(ellipsePrim), matrix);

  // Дуга: один контур, положительный sweep; точки — образ M·p(t).
  const arcPrim = arcPrimitive({ matrix });
  const arcContours = toWorldContours(arcPrim);
  expect(arcContours).toHaveLength(1);
  expect(arcContours[0].closed).toBe(false);
  expect(arcContours[0].segments).toHaveLength(1);
  const worldArc = localArcOf(arcPrim, 0);
  expect(worldArc.end - worldArc.start).toBeCloseTo(170 * DEG, 9);
  for (const u of [0, 0.25, 0.5, 0.75, 1]) {
    expectPointClose(
      worldArcPoint(worldArc, u),
      expectedWorldArcPoint(
        { cx: 8, cy: 8, rx: 4, ry: 2, rotation: 0 },
        30 * DEG,
        200 * DEG,
        matrix,
        u,
      ),
    );
  }

  // path L/C: концы и все контрольные точки — образ; цепочка непрерывна.
  const pathPrim = pathPrimitive({ matrix });
  const pathContours = toWorldContours(pathPrim);
  expect(pathContours).toHaveLength(1);
  expect(pathContours[0].closed).toBe(false);
  expect(pathContours[0].segments.map((segment) => segment.kind)).toEqual([
    'L',
    'C',
  ]);
  const [line, cubic] = pathContours[0].segments;
  if (line.kind !== 'L' || cubic.kind !== 'C') throw new Error('L/C');
  expectPointClose(line.a, mapped(matrix, 2, 6));
  expectPointClose(line.b, mapped(matrix, 8, 6));
  expectPointClose(cubic.p0, mapped(matrix, 8, 6));
  expectPointClose(cubic.c1, mapped(matrix, 8.5, 3));
  expectPointClose(cubic.c2, mapped(matrix, 10, 3));
  expectPointClose(cubic.p3, mapped(matrix, 11, 6));
  expectConnected(pathContours[0]);

  // polygon (+дырка) и polyline.
  const polygon = toWorldContours(polygonPrimitive({ matrix }));
  expect(polygon).toHaveLength(2);
  expect(polygon.map((contour) => contour.closed)).toEqual([true, true]);
  const outer = polygon[0].segments;
  expect(outer).toHaveLength(4);
  outer.forEach((segment, index) => {
    if (segment.kind !== 'L') throw new Error('L ожидалась');
    const local = [
      [2, 2],
      [8, 2],
      [8, 6],
      [2, 6],
    ][index];
    expectPointClose(segment.a, mapped(matrix, local[0], local[1]));
  });
  const hole = polygon[1].segments;
  expect(hole).toHaveLength(4);
  if (hole[0].kind !== 'L') throw new Error('L ожидалась');
  expectPointClose(hole[0].a, mapped(matrix, 4, 3));

  const polyline = toWorldContours(polylinePrimitive({ matrix }));
  expect(polyline).toHaveLength(1);
  expect(polyline[0].closed).toBe(false);
  if (polyline[0].segments[0].kind !== 'L') throw new Error('L');
  expectPointClose(polyline[0].segments[0].a, mapped(matrix, 2, 2));
  expectPointClose(polyline[0].segments[0].b, mapped(matrix, 8, 6));

  // Метка контуров не даёт.
  expect(toWorldContours(labelPrimitive({ matrix }))).toEqual([]);
  expect(toWorldSegments(labelPrimitive({ matrix }))).toEqual([]);
}

/** Строгие дуги: largeArc (290°), sweep, отражение (start — образ конца). */
export function expectStrictArcTransforms(): void {
  for (const matrix of [ROTATE_30, SKEW_X]) {
    const world = localArcOf(arcPrimitive({ start: 10, end: 300, matrix }), 0);
    expect(world.end).toBeGreaterThan(world.start);
    expect(world.end - world.start).toBeCloseTo(290 * DEG, 9);
    expect(world.end - world.start).toBeGreaterThan(Math.PI);
    expectArcImagePoints(world, matrix, 10, 300, false);
  }
  // Отражение: положительный sweep, start — образ конца, end — образ начала.
  const skewReflect: SceneMatrix = [-1, 0, -0.5, 1, 12, 0];
  for (const matrix of [REFLECT_X, REFLECT_DIAG, skewReflect]) {
    const world = localArcOf(arcPrimitive({ start: 10, end: 300, matrix }), 0);
    expect(world.end).toBeGreaterThan(world.start);
    expect(world.end - world.start).toBeCloseTo(290 * DEG, 9);
    expectArcImagePoints(world, matrix, 10, 300, true);
  }
}

/**
 * Замкнутая дуга: контур связный (хорда замыкает дугу), заливка и hit в мире.
 * При отражении контур разворачивается целиком: порядок `[L, A]`, хорда идёт
 * от образа начала дуги к образу конца, а дуга — от конца к началу; при
 * `det>0` порядок `[A, L]` и хорда — от конца к началу.
 */
export function expectClosedArcWorld(): void {
  for (const matrix of [SKEW_X, REFLECT_X]) {
    const reflected = matrix[0] * matrix[3] - matrix[1] * matrix[2] < 0;
    const prim = arcPrimitive({
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: true,
      width: undefined,
      matrix,
    });
    const contours = toWorldContours(prim);
    expect(contours).toHaveLength(1);
    expect(contours[0].closed).toBe(true);
    expectConnected(contours[0]);
    expect(contours[0].segments.map((segment) => segment.kind)).toEqual(
      reflected ? ['L', 'A'] : ['A', 'L'],
    );
    const chordIndex = reflected ? 0 : 1;
    const chord = contours[0].segments[chordIndex];
    if (chord.kind !== 'L') throw new Error('хорда L ожидалась');
    // Локальная дуга 0→180°: начало (12, 8), конец (4, 8); хорда локально
    // идёт от конца к началу. При отражении контур развёрнут, поэтому хорда
    // идёт от образа начала к образу конца.
    expectPointClose(chord.a, mapped(matrix, reflected ? 12 : 4, 8));
    expectPointClose(chord.b, mapped(matrix, reflected ? 4 : 12, 8));
    // Полукруг ниже хорды: (8, 10) внутри, (8, 6) снаружи.
    expect(primitiveWorldContainsPoint(prim, mapped(matrix, 8, 10))).toBe(true);
    expect(primitiveWorldContainsPoint(prim, mapped(matrix, 8, 6))).toBe(false);
    const bounds = primitiveWorldBounds(prim);
    // SKEW_X: x' = x + 0.5·y полукруга (8+4cosθ, 8+4sinθ) → 12 + 4cosθ + 2sinθ,
    // экстремумы 12 ± √20; REFLECT_X: x' = 12 − x → 0..8.
    if (matrix === SKEW_X) {
      // x' = 12 + 4cosθ + 2sinθ: максимум 12 + √20 при θ≈26.565°, минимум на
      // конце θ=180° (x'=8), поэтому ширина 4 + √20.
      expect(bounds.x).toBeCloseTo(8, 6);
      expect(bounds.y).toBeCloseTo(8, 6);
      expect(bounds.w).toBeCloseTo(4 + Math.hypot(4, 2), 6);
      expect(bounds.h).toBeCloseTo(4, 6);
    } else {
      expect(bounds.x).toBeCloseTo(0, 6);
      expect(bounds.y).toBeCloseTo(8, 6);
      expect(bounds.w).toBeCloseTo(8, 6);
      expect(bounds.h).toBeCloseTo(4, 6);
    }
  }
}

/** path A: локальный rotation, sweep=false (разворот контура) и смешанные дуги. */
export function expectPathArcTransforms(): void {
  const rotated = pathPrimitive({
    contours: [
      {
        closed: false,
        start: { x: 8, y: 12 },
        segments: [
          {
            type: 'A',
            rx: 3,
            ry: 2,
            rotation: 30,
            largeArc: false,
            sweep: true,
            x: 11,
            y: 12,
          },
        ],
      },
    ],
  });
  const localRotated = localArcOf(rotated, 0);
  for (const matrix of [ROTATE_30, SKEW_X, REFLECT_X]) {
    const prim = { ...rotated, matrix };
    const contours = toWorldContours(prim);
    expect(contours).toHaveLength(1);
    expectConnected(contours[0]);
    const world = localArcOf(prim, 0);
    expect(world.end).toBeGreaterThan(world.start);
    for (const u of [0, 0.3, 0.6, 1]) {
      expectPointClose(
        worldArcPoint(world, u),
        expectedWorldArcPoint(
          {
            cx: localRotated.cx,
            cy: localRotated.cy,
            rx: localRotated.rx,
            ry: localRotated.ry,
            rotation: localRotated.rotation,
          },
          localRotated.start,
          localRotated.end,
          matrix,
          u,
        ),
      );
    }
  }

  // sweep=false: локальный обход отрицательный; под det>0 контур
  // разворачивается, чтобы положительный sweep стыковался с L.
  const negative = pathPrimitive({
    contours: [
      {
        closed: false,
        start: { x: 6, y: 12 },
        segments: [
          { type: 'L', x: 8, y: 12 },
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: false,
            x: 10,
            y: 12,
          },
        ],
      },
    ],
  });
  const localNegative = localArcOf(negative, 1);
  expect(localNegative.end).toBeLessThan(localNegative.start);
  const reversedPrim = { ...negative, matrix: ROTATE_30 };
  const reversed = toWorldContours(reversedPrim);
  expect(reversed).toHaveLength(1);
  expect(reversed[0].segments.map((segment) => segment.kind)).toEqual([
    'A',
    'L',
  ]);
  expectConnected(reversed[0]);
  const worldNegative = localArcOf(reversedPrim, 0);
  expect(worldNegative.end).toBeGreaterThan(worldNegative.start);
  for (const u of [0, 0.5, 1]) {
    expectPointClose(
      worldArcPoint(worldNegative, u),
      expectedWorldArcPoint(
        {
          cx: localNegative.cx,
          cy: localNegative.cy,
          rx: localNegative.rx,
          ry: localNegative.ry,
          rotation: localNegative.rotation,
        },
        localNegative.start,
        localNegative.end,
        ROTATE_30,
        u,
      ),
    );
  }
  const tail = reversed[0].segments[1];
  if (tail.kind !== 'L') throw new Error('L ожидалась');
  expectPointClose(tail.a, mapped(ROTATE_30, 8, 12));
  expectPointClose(tail.b, mapped(ROTATE_30, 6, 12));

  // Смешанные направления: цепочка сохраняется, знак обхода образа — тоже.
  const mixed = pathPrimitive({
    contours: [
      {
        closed: false,
        start: { x: 8, y: 12 },
        segments: [
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 10,
            y: 12,
          },
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: false,
            x: 12,
            y: 12,
          },
        ],
      },
    ],
  });
  const localFirst = localArcOf(mixed, 0);
  const localSecond = localArcOf(mixed, 1);
  const mixedWorld = toWorldContours({ ...mixed, matrix: ROTATE_30 });
  expect(mixedWorld[0].segments).toHaveLength(2);
  expectConnected(mixedWorld[0]);
  const first = mixedWorld[0].segments[0];
  const second = mixedWorld[0].segments[1];
  if (first.kind !== 'A' || second.kind !== 'A') throw new Error('A');
  expect(first.end).toBeGreaterThan(first.start);
  expect(second.end).toBeLessThan(second.start);
  for (const u of [0, 0.5, 1]) {
    expectPointClose(
      worldArcPoint(first, u),
      expectedWorldArcPoint(
        {
          cx: localFirst.cx,
          cy: localFirst.cy,
          rx: localFirst.rx,
          ry: localFirst.ry,
          rotation: localFirst.rotation,
        },
        localFirst.start,
        localFirst.end,
        ROTATE_30,
        u,
      ),
    );
    // Смешанный контур идёт в порядке образа (signed): у второй дуги sweep
    // отрицательный, параметр увеличивается от локального начала к концу.
    const localT =
      localSecond.start + (localSecond.end - localSecond.start) * u;
    const localPoint = arcPoint(
      {
        cx: localSecond.cx,
        cy: localSecond.cy,
        rx: localSecond.rx,
        ry: localSecond.ry,
        rotation: localSecond.rotation,
      },
      localT,
    );
    expectPointClose(
      worldArcPoint(second, u),
      mapped(ROTATE_30, localPoint.x, localPoint.y),
    );
  }
}

/** Мировые bounds/hit: rect, ellipse, polygon+holes, polyline, path, arc, label. */
export function expectWorldBoundsAndHit(): void {
  const rotated = rectPrimitive({ matrix: ROTATE_90 });
  expect(primitiveBounds(rotated)).toEqual({ x: 8, y: 5, w: 3, h: 6 });
  expect(primitiveWorldBounds(rotated)).toEqual({ x: 8, y: 5, w: 3, h: 6 });
  expect(primitiveWorldContainsPoint(rotated, { x: 9.5, y: 8 })).toBe(true);
  expect(primitiveWorldContainsPoint(rotated, { x: 7.4, y: 8 })).toBe(false);
  // Пример контракта: rect 6×3 вокруг (7, 5.5) на 90°.
  const contract = rectPrimitive({ matrix: [0, 1, -1, 0, 12.5, -1.5] });
  expect(primitiveWorldBounds(contract)).toEqual({
    x: 5.5,
    y: 2.5,
    w: 3,
    h: 6,
  });
  // Identity: прежние локальные значения (включая допуск прямоугольника).
  const plain = rectPrimitive();
  expect(primitiveBounds(plain)).toEqual({ x: 4, y: 4, w: 6, h: 3 });
  expect(primitiveContainsPoint(plain, { x: 10.2, y: 7.2 })).toBe(true);
  expect(primitiveContainsPoint(plain, { x: 10.4, y: 7.4 })).toBe(false);

  // Ellipse под skew: bounds по SVD, hit по эллипсу, а не по AABB.
  const ellipse = ellipsePrimitive({ matrix: SKEW_X });
  const center = mapped(SKEW_X, 8, 8);
  expectEllipseWorldBounds(primitiveWorldBounds(ellipse), SKEW_X);
  expect(primitiveWorldContainsPoint(ellipse, center)).toBe(true);
  expect(primitiveWorldContainsPoint(ellipse, mapped(SKEW_X, 10.7, 8))).toBe(
    true,
  );
  expect(primitiveWorldContainsPoint(ellipse, mapped(SKEW_X, 11.2, 8))).toBe(
    true,
  );
  expect(primitiveWorldContainsPoint(ellipse, mapped(SKEW_X, 12, 8))).toBe(
    false,
  );
  // Внутри мирового AABB, но вне эллипса: hit не сводится к рамке.
  expect(primitiveWorldContainsPoint(ellipse, mapped(SKEW_X, 10.9, 5.1))).toBe(
    false,
  );

  // Polygon с дыркой под отражением: evenodd и допуск у контура.
  const polygon = polygonPrimitive({ matrix: REFLECT_X });
  expect(primitiveWorldBounds(polygon)).toEqual({ x: 4, y: 2, w: 6, h: 4 });
  expect(primitiveWorldContainsPoint(polygon, mapped(REFLECT_X, 3, 4))).toBe(
    true,
  );
  expect(primitiveWorldContainsPoint(polygon, mapped(REFLECT_X, 5, 4))).toBe(
    false,
  );
  expect(primitiveWorldContainsPoint(polygon, mapped(REFLECT_X, 8.2, 4))).toBe(
    true,
  );
  expect(primitiveWorldContainsPoint(polygon, mapped(REFLECT_X, 8.5, 4))).toBe(
    false,
  );

  // Polyline: расстояние до мировых сегментов ≤ tolerance, без width/2.
  const line = polylinePrimitive({ matrix: ROTATE_30 });
  const lineA = mapped(ROTATE_30, 2, 2);
  const lineB = mapped(ROTATE_30, 8, 6);
  const mid = { x: (lineA.x + lineB.x) / 2, y: (lineA.y + lineB.y) / 2 };
  const length = Math.hypot(lineB.x - lineA.x, lineB.y - lineA.y);
  const normal = {
    x: -(lineB.y - lineA.y) / length,
    y: (lineB.x - lineA.x) / length,
  };
  const at = (offset: number) => ({
    x: mid.x + normal.x * offset,
    y: mid.y + normal.y * offset,
  });
  expect(primitiveWorldContainsPoint(line, mid)).toBe(true);
  expect(primitiveWorldContainsPoint(line, at(0.2))).toBe(true);
  expect(primitiveWorldContainsPoint(line, at(0.4))).toBe(false);

  // path L+C: bounds точно по сегментам (сэмплы внутри и на краю).
  const path = pathPrimitive({ matrix: ROTATE_30 });
  const bounds = primitiveWorldBounds(path);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segment of toWorldSegments(path)) {
    for (let step = 0; step <= 400; step += 1) {
      const u = step / 400;
      const point =
        segment.kind === 'L'
          ? {
              x: segment.a.x + (segment.b.x - segment.a.x) * u,
              y: segment.a.y + (segment.b.y - segment.a.y) * u,
            }
          : segment.kind === 'C'
            ? {
                x:
                  (1 - u) ** 3 * segment.p0.x +
                  3 * (1 - u) ** 2 * u * segment.c1.x +
                  3 * (1 - u) * u ** 2 * segment.c2.x +
                  u ** 3 * segment.p3.x,
                y:
                  (1 - u) ** 3 * segment.p0.y +
                  3 * (1 - u) ** 2 * u * segment.c1.y +
                  3 * (1 - u) * u ** 2 * segment.c2.y +
                  u ** 3 * segment.p3.y,
              }
            : worldArcPoint(segment, u);
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  expect(bounds.x).toBeCloseTo(minX, 2);
  expect(bounds.y).toBeCloseTo(minY, 2);
  expect(bounds.x + bounds.w).toBeCloseTo(maxX, 2);
  expect(bounds.y + bounds.h).toBeCloseTo(maxY, 2);

  // Дуга: визуальный bounds vs move bounds (полный эллипс образа).
  const arc = arcPrimitive({
    cx: 8,
    cy: 8,
    rx: 4,
    ry: 4,
    start: 180,
    end: 270,
    matrix: [1, 0, 0, 1, 14, 0],
  });
  expect(primitiveWorldBounds(arc)).toEqual({ x: 18, y: 4, w: 4, h: 4 });
  expect(primitiveWorldMoveBounds(arc)).toEqual({ x: 18, y: 4, w: 8, h: 8 });
  expect(primitiveWorldCanvasBounds(arc)).toEqual({ x: 18, y: 4, w: 4, h: 4 });
  const localArc = arcPrimitive({
    cx: 8,
    cy: 8,
    rx: 4,
    ry: 4,
    start: 180,
    end: 270,
  });
  expect(primitiveMoveBounds(localArc)).toEqual({ x: 4, y: 4, w: 8, h: 8 });

  // Label: мировая рамка с поворотом/масштабом, hit и якорь.
  const label = labelPrimitive({ text: 'Зона', size: 1.5, matrix: ROTATE_30 });
  const local = labelLocalBounds(label);
  expect(local.w).toBeCloseTo(1.92, 9);
  expect(local.h).toBeCloseTo(0.9, 9);
  const anchor = mapped(ROTATE_30, 2, 2);
  const angle = 30 * DEG;
  const halfBoxW = local.w / 2;
  const halfBoxH = local.h / 2;
  const halfX =
    Math.abs(Math.cos(angle)) * halfBoxW + Math.abs(Math.sin(angle)) * halfBoxH;
  const halfY =
    Math.abs(Math.sin(angle)) * halfBoxW + Math.abs(Math.cos(angle)) * halfBoxH;
  const labelBounds = primitiveWorldBounds(label);
  // Матрица округлена до 1e-6 → угол отличается от 30° на ~1e-6, рамка на ~1e-6.
  expect(labelBounds.x).toBeCloseTo(anchor.x - halfX, 4);
  expect(labelBounds.y).toBeCloseTo(anchor.y - halfY, 4);
  expect(labelBounds.w).toBeCloseTo(halfX * 2, 4);
  expect(labelBounds.h).toBeCloseTo(halfY * 2, 4);
  expect(primitiveWorldCanvasBounds(label)).toEqual({
    x: anchor.x,
    y: anchor.y,
    w: 0,
    h: 0,
  });
  expect(primitiveWorldMoveBounds(label)).toEqual({
    x: anchor.x,
    y: anchor.y,
    w: 0,
    h: 0,
  });
  expect(primitiveWorldContainsPoint(label, anchor)).toBe(true);
  // Hit метки — по мировой AABB-рамке (как `labelBounds`) ± допуск, а не по
  // ориентированному прямоугольнику: точка на повёрнутой рамке тоже внутри.
  const framePoint = (along: number, across: number) => ({
    x: anchor.x + Math.cos(angle) * along - Math.sin(angle) * across,
    y: anchor.y + Math.sin(angle) * along + Math.cos(angle) * across,
  });
  expect(
    primitiveWorldContainsPoint(
      label,
      framePoint(halfBoxW - 0.1, halfBoxH - 0.1),
    ),
  ).toBe(true);
  expect(
    primitiveWorldContainsPoint(label, {
      x: anchor.x + halfX + 0.2,
      y: anchor.y,
    }),
  ).toBe(true);
  expect(
    primitiveWorldContainsPoint(label, {
      x: anchor.x + halfX + 0.3,
      y: anchor.y,
    }),
  ).toBe(false);
  expect(
    primitiveWorldContainsPoint(label, {
      x: anchor.x,
      y: anchor.y + halfY + 0.2,
    }),
  ).toBe(true);
  expect(
    primitiveWorldContainsPoint(label, {
      x: anchor.x,
      y: anchor.y + halfY + 0.3,
    }),
  ).toBe(false);
  // Identity: прежние локальные рамка/якорь и hit.
  const plainLabel = labelPrimitive({ text: 'Зона', size: 1.5 });
  expect(primitiveBounds(plainLabel)).toEqual({
    x: 2 - 1.92 / 2,
    y: 2 - (0.6 * 1.5) / 2,
    w: 1.92,
    h: 0.6 * 1.5,
  });
  expect(primitiveWorldCanvasBounds(plainLabel)).toEqual({
    x: 2,
    y: 2,
    w: 0,
    h: 0,
  });
  expect(primitiveContainsPoint(plainLabel, { x: 2, y: 2 })).toBe(true);
  expect(primitiveContainsPoint(plainLabel, { x: 4, y: 2 })).toBe(false);
}

/** Matrix-aware edit/selection: translate, clamp, duplicate, marquee, группы. */
export function expectMatrixEditAndSelection(): void {
  const base = rectPrimitive({ matrix: ROTATE_90 });
  const moved = translatePrimitive(base, 1.5, -2);
  expect(moved).toMatchObject({ x: 4, y: 4, w: 6, h: 3 });
  expect(moved.matrix).toEqual([0, 1, -1, 0, 16.5, -1]);
  expect(primitiveWorldBounds(moved)).toEqual({ x: 9.5, y: 3, w: 3, h: 6 });
  const rounded = translatePrimitive(
    rectPrimitive({ matrix: [1, 0, 0, 1, 0.1, 0] }),
    0.2,
    0,
  );
  expect(rounded.matrix?.[4]).toBe(0.3);
  const dropped = translatePrimitive(
    rectPrimitive({ matrix: [1, 0, 0, 1, 2, 1] }),
    -2,
    -1,
  );
  expect(dropped).not.toHaveProperty('matrix');
  expect(dropped).toMatchObject({ x: 4, y: 4, w: 6, h: 3 });
  const plain = translatePrimitive(rectPrimitive(), 1, 2);
  expect(plain).toMatchObject({ x: 5, y: 6, w: 6, h: 3 });
  expect(plain).not.toHaveProperty('matrix');

  // clampSceneToGrid: matrix-фигура сдвигается e/f, локаль не снапится.
  const outRect = rectPrimitive({ matrix: [1, 0, 0, 1, 20, 0] });
  const clampedRect = clampSceneToGrid(sceneOf(outRect)).primitives[0];
  expect(clampedRect).toMatchObject({ x: 4, y: 4, w: 6, h: 3 });
  expect(clampedRect.matrix).toEqual([1, 0, 0, 1, 14, 0]);
  expect(primitiveWorldBounds(clampedRect)).toEqual({
    x: 18,
    y: 4,
    w: 6,
    h: 3,
  });
  const outLabel = labelPrimitive({
    x: 23,
    y: 15,
    text: 'Длинная метка',
    matrix: [1, 0, 0, 1, 2, 0],
  });
  const clampedLabel = clampSceneToGrid(sceneOf(outLabel)).primitives[0];
  expect(clampedLabel.matrix).toEqual([1, 0, 0, 1, 1, 0]);
  expect(primitiveWorldCanvasBounds(clampedLabel)).toEqual({
    x: 24,
    y: 15,
    w: 0,
    h: 0,
  });
  // Дуга: сдвиг по move bounds (полный эллипс образа), а не по видимой дуге.
  const outArc = arcPrimitive({
    cx: 8,
    cy: 8,
    rx: 4,
    ry: 4,
    start: 180,
    end: 270,
    matrix: [1, 0, 0, 1, 16, 0],
  });
  const clampedArc = clampSceneToGrid(sceneOf(outArc)).primitives[0];
  expect(clampedArc.matrix).toEqual([1, 0, 0, 1, 12, 0]);
  expect(primitiveWorldMoveBounds(clampedArc)).toEqual({
    x: 16,
    y: 4,
    w: 8,
    h: 8,
  });

  // movePrimitivesInGrid / duplicatePrimitives: мировой клэмп и matrix-копия.
  const rect = rectPrimitive({ matrix: ROTATE_90 });
  const scene = sceneOf(rect, ellipsePrimitive());
  const pushed = movePrimitivesInGrid(scene, [rect.id], 100, 100).primitives[0];
  // Мир rect {8..11 × 5..11}: сдвиг ограничен 13 по X и 5 по Y.
  expect(pushed.matrix).toEqual([0, 1, -1, 0, 28, 6]);
  expect(pushed).toMatchObject({ x: 4, y: 4, w: 6, h: 3 });
  expect(primitiveWorldBounds(pushed)).toEqual({ x: 21, y: 10, w: 3, h: 6 });
  const duplicated = duplicatePrimitives(scene, [rect.id]);
  const copy =
    duplicated.scene.primitives[duplicated.scene.primitives.length - 1];
  expect(copy.id).not.toBe(rect.id);
  expect(copy.matrix).toEqual([0, 1, -1, 0, 15.5, 1.5]);
  expect(copy).toMatchObject({ x: 4, y: 4, w: 6, h: 3 });

  // selection/marquee/translateSelection: мировые AABB, группа, mixed.
  const rotated = rectPrimitive({
    id: 'sp_0000000001',
    groupId: 'grp_0123456789',
    matrix: ROTATE_90,
  });
  const other = rectPrimitive({
    id: 'sp_0000000002',
    groupId: 'grp_0123456789',
    x: 2,
    y: 2,
    w: 2,
    h: 2,
    matrix: REFLECT_X,
  });
  const token = {
    id: 'tk_0123456789',
    kind: 'npc' as const,
    label: 'Страж',
    x: 9,
    y: 2,
    size: 1 as const,
    visible: true,
    showHp: false,
  };
  const mixedScene = makeTestScene({
    primitives: [rotated, other],
    tokens: [token],
  });
  const groupSelection = {
    kind: 'primitive' as const,
    ids: [rotated.id, other.id],
  };
  expect(selectionBounds(mixedScene, groupSelection)).toEqual({
    x: 8,
    y: 2,
    w: 3,
    h: 9,
  });
  // Marquee попадает в мировую рамку и саму повёрнутую фигуру, но не в её
  // локальный AABB (y 4..7), поэтому выбирает только rect.
  const marquee = marqueeSelection(mixedScene, {
    x: 8.5,
    y: 8.2,
    w: 1,
    h: 0.5,
  });
  expect(marquee).toEqual({ kind: 'primitive', ids: [rotated.id] });
  const mixed = {
    kind: 'mixed' as const,
    primitiveIds: [rotated.id],
    tokenIds: [token.id],
  };
  expect(selectionBounds(mixedScene, mixed)).toEqual({
    x: 8,
    y: 2,
    w: 3,
    h: 9,
  });
  const movedSelection = translateSelectionInGrid(mixedScene, mixed, 1, 1);
  expect(movedSelection.primitives[0].matrix).toEqual([0, 1, -1, 0, 16, 2]);
  expect(movedSelection.tokens[0]).toMatchObject({ x: 10, y: 3 });
  // Клэмп общего сдвига по мировым габаритам: вправо можно на 13.
  const pushedSelection = translateSelectionInGrid(mixedScene, mixed, 100, 0);
  expect(pushedSelection.primitives[0].matrix).toEqual([0, 1, -1, 0, 28, 1]);
  expect(pushedSelection.tokens[0]).toMatchObject({ x: 22, y: 2 });

  // primitiveAtPoint: верхний матричный примитив; resize не трогает matrix.
  const bottom = rectPrimitive({ id: 'sp_0000000001', matrix: ROTATE_90 });
  const top = ellipsePrimitive({ id: 'sp_0000000002', matrix: ROTATE_90 });
  const stack = sceneOf(bottom, top);
  expect(primitiveAtPoint(stack, { x: 9, y: 8 })?.id).toBe(top.id);
  expect(primitiveAtPoint(stack, { x: 1, y: 1 })).toBeNull();
  expect(resizePrimitiveInGrid(stack, bottom.id, 'se', { x: 10, y: 10 })).toBe(
    stack,
  );
}

/** Identity: мировой слой совпадает с прежними локальными значениями. */
export function expectIdentityWorldApi(): void {
  const rect = rectPrimitive();
  expect(toWorldContours(rect)).toEqual(toCurveContours(rect));
  expect(toWorldSegments(rect)).toEqual(toCurveContours(rect)[0].segments);
  expect(primitiveWorldBounds(rect)).toEqual({ x: 4, y: 4, w: 6, h: 3 });
  expect(primitiveWorldCanvasBounds(rect)).toEqual({ x: 4, y: 4, w: 6, h: 3 });
  expect(primitiveWorldMoveBounds(rect)).toEqual({ x: 4, y: 4, w: 6, h: 3 });
  const ellipse = ellipsePrimitive();
  expect(toWorldContours(ellipse)).toEqual(toCurveContours(ellipse));
  expect(primitiveWorldBounds(ellipse)).toEqual({ x: 5, y: 5, w: 6, h: 6 });
  expect(primitiveWorldContainsPoint(ellipse, { x: 8, y: 8 })).toBe(true);
  expect(primitiveWorldContainsPoint(ellipse, { x: 11.2, y: 8 })).toBe(true);
  expect(primitiveWorldContainsPoint(ellipse, { x: 11.4, y: 8 })).toBe(false);
  expect(primitiveWorldMoveBounds(arcPrimitive())).toEqual(
    primitiveMoveBounds(arcPrimitive()),
  );
}
