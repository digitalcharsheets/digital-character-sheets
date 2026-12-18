import { expect } from 'vitest';

import {
  applyMatrix,
  booleanComponents,
  booleanOperation,
  pointInRegion,
  primitiveWorldBounds,
  svgArcCenter,
  toWorldRegion,
  type BooleanOperationResult,
  type CsgKind,
  type SceneMatrix,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { BLOB_SQUARE, cubicPath } from './boolean-result-shapes';
import { expectStrictScene, mappedArea } from './csg-mapping-shapes';
import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: AFFINE CSG TEST SUPPORT ────────────────────────────────────
 * Общие фигуры, матрицы и проверки для `scene-affine-csg*`: CSG над
 * операндами с `matrix`, результат — в мире и без матрицы. Все локальные
 * фигуры подобраны так, что их мировой образ при `MATRIX_CASES` лежит в
 * холсте 24×16 (проверено `primitiveWorldBounds`), а площади считаются
 * аналитически или через эквивариантность: если оба операнда несут одну
 * матрицу `M`, мировая площадь равна `|det M|` × локальной площади.
 *
 * Только тесты: рантайм и корпус сюда не импортируют.
 */

export const WORLD_GRID = TEST_SCENE_GRID;

export interface AffineShapeOptions {
  id: string;
  matrix?: SceneMatrix;
  role?: ScenePrimitiveRole;
  opacity?: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
}

function shapeBase(
  options: AffineShapeOptions,
): Pick<
  SceneShapePrimitive,
  | 'id'
  | 'role'
  | 'opacity'
  | 'matrix'
  | 'label'
  | 'dash'
  | 'dashSpacing'
  | 'groupId'
> {
  return {
    id: options.id,
    role: options.role ?? 'floor',
    opacity: options.opacity ?? 1,
    ...(options.matrix === undefined ? {} : { matrix: options.matrix }),
    ...(options.label === undefined ? {} : { label: options.label }),
    ...(options.dash === undefined ? {} : { dash: options.dash }),
    ...(options.dashSpacing === undefined
      ? {}
      : { dashSpacing: options.dashSpacing }),
    ...(options.groupId === undefined ? {} : { groupId: options.groupId }),
  };
}

export function sceneOf(...primitives: ScenePrimitive[]): SceneRecord {
  return makeTestScene({ primitives });
}

/** Копия операнда без матрицы — локальная геометрия для оракула. */
export function withoutMatrix<T extends ScenePrimitive>(primitive: T): T {
  const { matrix: _matrix, ...rest } = primitive;
  return rest as T;
}

/** Определитель линейной части матрицы (минус — отражение). */
export function matrixDet(matrix: SceneMatrix): number {
  return matrix[0] * matrix[3] - matrix[1] * matrix[2];
}

/** Круг `r=3` в (8, 8) — базовый операнд; под всеми матрицами влезает в холст. */
export function operandCircle(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> & {
    cx?: number;
    cy?: number;
    r?: number;
  } = {},
): SceneShapePrimitive {
  const { cx, cy, r, ...rest } = overrides;
  return {
    ...shapeBase({ id, matrix, ...rest }),
    kind: 'ellipse',
    cx: cx ?? 8,
    cy: cy ?? 8,
    rx: r ?? 3,
    ry: r ?? 3,
  };
}

/** Эллипс `(8, 8)`, rx=4, ry=2 — для эллипс−эллипс. */
export function operandEllipse(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> & {
    cx?: number;
    cy?: number;
    rx?: number;
    ry?: number;
  } = {},
): SceneShapePrimitive {
  const { cx, cy, rx, ry, ...rest } = overrides;
  return {
    ...shapeBase({ id, matrix, ...rest }),
    kind: 'ellipse',
    cx: cx ?? 8,
    cy: cy ?? 8,
    rx: rx ?? 4,
    ry: ry ?? 2,
  };
}

/** Прямоугольник на 0.5-сетке; по умолчанию `[6, 10]²` — внутри круга r=3. */
export function operandRect(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> & {
    x?: number;
    y?: number;
    w?: number;
    h?: number;
  } = {},
): SceneShapePrimitive {
  const { x, y, w, h, ...rest } = overrides;
  return {
    ...shapeBase({ id, matrix, ...rest }),
    kind: 'rect',
    x: x ?? 6,
    y: y ?? 6,
    w: w ?? 4,
    h: h ?? 4,
  };
}

/** Замкнутая осевая дуга (дуга + хорда): по умолчанию полуэллипс 0…180°. */
export function operandClosedArc(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> & {
    cx?: number;
    cy?: number;
    rx?: number;
    ry?: number;
    start?: number;
    end?: number;
  } = {},
): SceneShapePrimitive {
  const { cx, cy, rx, ry, start, end, ...rest } = overrides;
  return {
    ...shapeBase({ id, matrix, ...rest }),
    kind: 'arc',
    cx: cx ?? 8,
    cy: cy ?? 8,
    rx: rx ?? 4,
    ry: ry ?? 2,
    start: start ?? 0,
    end: end ?? 180,
    closed: true,
  };
}

/** Замкнутый C-блоб 2…8 (площадь 49.2): кубики под матрицей. */
export function operandCubicBlob(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> = {},
): ScenePathPrimitive {
  return {
    ...cubicPath(BLOB_SQUARE),
    ...shapeBase({ id, matrix, ...overrides }),
  };
}

/** Точка эллипса `C + R(rotation)·(rx cos θ, ry sin θ)`; углы — радианы. */
function ellipsePoint(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotationDeg: number,
  angleRad: number,
): ScenePoint {
  const rotation = (rotationDeg * Math.PI) / 180;
  const localX = rx * Math.cos(angleRad);
  const localY = ry * Math.sin(angleRad);
  return {
    x: cx + localX * Math.cos(rotation) - localY * Math.sin(rotation),
    y: cy + localX * Math.sin(rotation) + localY * Math.cos(rotation),
  };
}

/**
 * Замкнутый `path` из двух `A` с ненулевым `rotation` (25°): полный
 * повёрнутый эллипс `(8, 8)`, rx=3, ry=1.5. Строгий v7-путь; под матрицей
 * мировой образ — снова эллипс, но уже с композицией поворотов.
 */
export function operandRotatedArcPath(
  id: string,
  matrix: SceneMatrix,
  overrides: Partial<AffineShapeOptions> = {},
): ScenePathPrimitive {
  const cx = 8;
  const cy = 8;
  const rx = 3;
  const ry = 1.5;
  const rotation = 25;
  const start = ellipsePoint(cx, cy, rx, ry, rotation, 0);
  const middle = ellipsePoint(cx, cy, rx, ry, rotation, Math.PI);
  return {
    id,
    kind: 'path',
    role: overrides.role ?? 'water',
    opacity: overrides.opacity ?? 1,
    fillRule: 'evenodd',
    ...(matrix === undefined ? {} : { matrix }),
    contours: [
      {
        closed: true,
        start,
        segments: [
          {
            type: 'A',
            rx,
            ry,
            rotation,
            largeArc: false,
            sweep: true,
            x: middle.x,
            y: middle.y,
          },
          {
            type: 'A',
            rx,
            ry,
            rotation,
            largeArc: false,
            sweep: true,
            x: start.x,
            y: start.y,
          },
        ],
      },
    ],
  };
}

// ─── Операции ───────────────────────────────────────────────────────────────

function idsOf(operands: readonly ScenePrimitive[]): string[] {
  return operands.map((operand) => operand.id);
}

export function runBoolean(
  kind: CsgKind,
  operands: readonly ScenePrimitive[],
): BooleanOperationResult {
  return booleanOperation(sceneOf(...operands), {
    kind,
    ids: idsOf(operands),
  });
}

/** Успешная операция; при отказе — понятная ошибка теста с причиной. */
export function runBooleanOrThrow(
  kind: CsgKind,
  operands: readonly ScenePrimitive[],
): ScenePrimitive[] {
  const result = runBoolean(kind, operands);
  if (!result.ok) {
    throw new Error(`booleanOperation(${kind}) отказал: ${result.reason}`);
  }
  return result.scene.primitives;
}

/**
 * Локальная площадь той же операции без матриц: оракул для мирового
 * результата при общей матрице `M` (`|det M|` раз).
 */
export function localBooleanArea(
  kind: CsgKind,
  operands: readonly ScenePrimitive[],
): number {
  const result = booleanComponents(
    kind,
    operands.map((operand) => withoutMatrix(operand)),
  );
  if (!result.ok) {
    throw new Error(`локальный оракул отказал: ${result.reason}`);
  }
  return result.area;
}

/** Мировая площадь результата (все примитивы — замкнутые заливки). */
export function resultArea(primitives: readonly ScenePrimitive[]): number {
  return primitives.reduce(
    (sum, primitive) => sum + mappedArea(primitive as SceneShapePrimitive),
    0,
  );
}

/** Ожидаемая мировая площадь: `|det M|` × локальная площадь операции. */
export function expectedArea(
  kind: CsgKind,
  operands: readonly ScenePrimitive[],
  matrix: SceneMatrix,
): number {
  return localBooleanArea(kind, operands) * Math.abs(matrixDet(matrix));
}

// ─── Проверки результата ────────────────────────────────────────────────────

/**
 * Результат CSG обязан быть примитивами мира: `matrix` отсутствует,
 * визуальный мировой AABB внутри холста (с допуском валидатора), strict-разбор
 * сцены и PATCH проходят без послаблений.
 */
export function expectWorldResult(primitives: readonly ScenePrimitive[]): void {
  for (const primitive of primitives) {
    expect(
      primitive.matrix,
      `${primitive.id}: matrix не должна наследоваться`,
    ).toBeUndefined();
    const bounds = primitiveWorldBounds(primitive);
    expect(bounds.x, `${primitive.id}: левый край`).toBeGreaterThanOrEqual(
      -1e-4,
    );
    expect(bounds.y, `${primitive.id}: верхний край`).toBeGreaterThanOrEqual(
      -1e-4,
    );
    expect(
      bounds.x + bounds.w,
      `${primitive.id}: правый край`,
    ).toBeLessThanOrEqual(WORLD_GRID.cols + 1e-4);
    expect(
      bounds.y + bounds.h,
      `${primitive.id}: нижний край`,
    ).toBeLessThanOrEqual(WORLD_GRID.rows + 1e-4);
  }
  expectStrictScene(primitives as SceneShapePrimitive[]);
}

/**
 * Строгие кривые результата. Все `A`-сегменты `path`: `rx ≥ ry`, поворот в
 * `[0, 180)`, флаги булевы, SVG-параметры восстанавливают дугу
 * (`svgArcCenter` не null). `ellipse`/`arc` — тоже строгий вид кривой (не
 * ломаная); счётчики `polygons`/`polygonPoints` позволяют отличить
 * 32-угольник от честной дуги. Возвращает счётчики по видам сегментов.
 */
export interface StrictArcExpectation {
  /** Все результаты имеют этот вид (для однокомпонентных кейсов). */
  kind?: SceneShapePrimitive['kind'];
  minArcs?: number;
  maxArcs?: number;
  minCurves?: number;
  maxCurves?: number;
  minLines?: number;
  maxLines?: number;
  maxPolygons?: number;
  maxPolygonPoints?: number;
}

export function expectStrictArcSegments(
  primitives: readonly ScenePrimitive[],
  expected: StrictArcExpectation = {},
): {
  arcs: number;
  curves: number;
  lines: number;
  ellipses: number;
  arcPrimitives: number;
  polygons: number;
  polygonPoints: number;
} {
  let arcs = 0;
  let curves = 0;
  let lines = 0;
  let ellipses = 0;
  let arcPrimitives = 0;
  let polygons = 0;
  let polygonPoints = 0;
  for (const primitive of primitives) {
    if (primitive.kind === 'ellipse') {
      ellipses += 1;
      continue;
    }
    if (primitive.kind === 'arc') {
      arcPrimitives += 1;
      expect(primitive.closed).toBe(true);
      continue;
    }
    if (primitive.kind === 'polygon') {
      polygons += 1;
      polygonPoints +=
        primitive.points.length +
        (primitive.holes ?? []).reduce((sum, hole) => sum + hole.length, 0);
      continue;
    }
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      let previous: ScenePoint = contour.start;
      for (const segment of contour.segments) {
        if (segment.type === 'A') {
          arcs += 1;
          expect(segment.rx).toBeGreaterThanOrEqual(segment.ry);
          expect(segment.rotation).toBeGreaterThanOrEqual(0);
          expect(segment.rotation).toBeLessThan(180);
          const reconstructed = svgArcCenter(
            previous,
            segment.rx,
            segment.ry,
            segment.rotation,
            segment.largeArc,
            segment.sweep,
            { x: segment.x, y: segment.y },
          );
          expect(
            reconstructed,
            'A-сегмент должен воспроизводиться SVG-параметрами',
          ).not.toBeNull();
        } else if (segment.type === 'C') {
          curves += 1;
        } else {
          lines += 1;
        }
        previous = { x: segment.x, y: segment.y };
      }
    }
  }
  if (expected.kind !== undefined) {
    expect(
      primitives.map((primitive) => primitive.kind),
      'вид результата',
    ).toEqual(primitives.map(() => expected.kind));
  }
  if (expected.minArcs !== undefined) {
    expect(arcs, 'число A-сегментов').toBeGreaterThanOrEqual(expected.minArcs);
  }
  if (expected.maxArcs !== undefined) {
    expect(arcs, 'число A-сегментов').toBeLessThanOrEqual(expected.maxArcs);
  }
  if (expected.minCurves !== undefined) {
    expect(curves, 'число C-сегментов').toBeGreaterThanOrEqual(
      expected.minCurves,
    );
  }
  if (expected.maxCurves !== undefined) {
    expect(curves, 'число C-сегментов').toBeLessThanOrEqual(expected.maxCurves);
  }
  if (expected.minLines !== undefined) {
    expect(lines, 'число L-сегментов').toBeGreaterThanOrEqual(
      expected.minLines,
    );
  }
  if (expected.maxLines !== undefined) {
    expect(lines, 'число L-сегментов').toBeLessThanOrEqual(expected.maxLines);
  }
  if (expected.maxPolygons !== undefined) {
    expect(polygons, 'число polygon').toBeLessThanOrEqual(expected.maxPolygons);
  }
  if (expected.maxPolygonPoints !== undefined) {
    expect(polygonPoints, 'точек polygon').toBeLessThanOrEqual(
      expected.maxPolygonPoints,
    );
  }
  return {
    arcs,
    curves,
    lines,
    ellipses,
    arcPrimitives,
    polygons,
    polygonPoints,
  };
}

/**
 * Проверка «результат — та же область, что мировой образ локального
 * результата»: для набора локальных точек, далёких от границы, членство в
 * мировом результате (`M·p`) совпадает с членством в локальном результате.
 * Сравнение идёт по точной evenodd-области (`pointInRegion`), без допуска
 * выбора, поэтому точки в тестах берутся заведомо в глубине фигур.
 */
export function expectWorldMembership(
  kind: CsgKind,
  operands: readonly ScenePrimitive[],
  matrix: SceneMatrix,
  localPoints: readonly ScenePoint[],
): void {
  const local = booleanComponents(
    kind,
    operands.map((operand) => withoutMatrix(operand)),
  );
  if (!local.ok) throw new Error(`локальный оракул отказал: ${local.reason}`);
  const localRegion = {
    contours: local.components.flatMap((component) => [
      { closed: true, segments: component.outer.segments },
      ...component.holes.map((hole) => ({
        closed: true,
        segments: hole.segments,
      })),
    ]),
  };
  const worldPrimitives = runBooleanOrThrow(kind, operands);
  for (const point of localPoints) {
    const inLocal = pointInRegion(point, localRegion);
    const world = applyMatrix(matrix, point);
    const inWorld = worldPrimitives.some((primitive) =>
      primitiveContainsWorld(primitive, world),
    );
    expect(
      inWorld,
      `точка (${point.x}, ${point.y}) → (${world.x.toFixed(2)}, ${world.y.toFixed(2)})`,
    ).toBe(inLocal);
  }
}

function primitiveContainsWorld(
  primitive: ScenePrimitive,
  point: ScenePoint,
): boolean {
  // Результат — identity; проверка идёт по тем же мировым контурам, что у CSG.
  const region = toWorldRegion(primitive);
  if (region) return pointInRegion(point, region);
  return false;
}
