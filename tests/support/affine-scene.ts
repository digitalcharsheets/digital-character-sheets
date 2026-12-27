import { expect } from 'vitest';

import {
  booleanOperation,
  closedPrimitiveIdsCrossedBySegment,
  isKnifeEligible,
  knifePrimitiveIdsCrossedBySegment,
  parseScenePatch,
  parseSceneValue,
  splitClosedPrimitivesByLine,
  type BooleanOperationRequest,
  type BooleanOperationResult,
  type KnifeOptions,
  type SceneGrid,
  type SceneMatrix,
  type ScenePathContour,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneSelection,
  type SceneShapePrimitive,
  type SceneWallMode,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import {
  matrixDet,
  matrixMap,
  matrixReflectDiag,
  matrixReflectX,
  matrixRotate,
  matrixScale,
  matrixSkewX,
  matrixTranslate,
  ORACLE_IDENTITY,
  oracleAngleAtArcLength,
  oracleArea,
  oracleBooleanProbes,
  oracleBoundaryLength,
  oracleBoundaryVertices,
  oracleBounds,
  oracleContainsPoint,
  oracleCubicDeviation,
  oracleDistanceToBoundary,
  oracleEllipseArcLength,
  oracleEllipticDeviation,
  oracleFormMismatches,
  oracleLocalCubics,
  oracleLocalEllipseImages,
  oracleMinDistanceToVertices,
  oracleOpenEndpoints,
  oracleSampleWorld,
  oracleStrictArcReport,
  oracleTotalArea,
  oracleWalkBoundary,
  type LocalEllipseImage,
  type StrictArcReport,
} from './affine-oracle';
import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: AFFINE SCENE SUPPORT (T4 CORPUS) ───────────────────────────
 * Фикстуры и проверки независимого корпуса этапа 4: матрицы с пивотом в
 * центре базовых фигур (8,8) и коллажа (12,8), конструкторы мировых
 * операндов для CSG и ножа, прогон публичного API и сверка результата с
 * оракулом (`affine-oracle.ts`). Не импортирует `affine-csg.ts` и
 * `scene-affine-checks.ts` других наборов: корпус должен ловить расхождения,
 * а не повторять проверки соседей.
 */

export const WORLD_GRID = TEST_SCENE_GRID;
export const IDENTITY = ORACLE_IDENTITY;

// Пивот (8,8): базовые фигуры (круг r=3, эллипс 4×2, дуга, кубика, path)
// остаются в холсте 24×16 при всех матрицах корпуса.
export const ROTATE_30 = matrixRotate(30, 8, 8);
export const ROTATE_90 = matrixRotate(90, 8, 8);
export const ROTATE_180 = matrixRotate(180, 8, 8);
export const SCALE_125 = matrixScale(1.25, 1.25, 8, 8);
export const SCALE_2x05 = matrixScale(2, 0.5, 8, 8);
export const SKEW_X = matrixSkewX(0.5, 8);
export const REFLECT_X = matrixReflectX(8);
export const REFLECT_DIAG = matrixReflectDiag(8, 8);

export const AFFINE_MATRICES: ReadonlyArray<readonly [string, SceneMatrix]> = [
  ['поворот 30°', ROTATE_30],
  ['поворот 90°', ROTATE_90],
  ['поворот 180°', ROTATE_180],
  ['равномерный масштаб 1.25', SCALE_125],
  ['неравномерный масштаб 2×0.5', SCALE_2x05],
  ['skew X 0.5', SKEW_X],
  ['отражение по X', REFLECT_X],
  ['отражение по диагонали', REFLECT_DIAG],
];

// Пивот (12,8): коллаж из пяти непересекающихся фигур 5…18 × 5…11.
export const ROTATE_30_C = matrixRotate(30, 12, 8);
export const ROTATE_90_C = matrixRotate(90, 12, 8);
export const SKEW_X_C = matrixSkewX(0.5, 8);
export const REFLECT_X_C = matrixReflectX(12);
export const REFLECT_DIAG_C = matrixReflectDiag(12, 8);
export const SCALE_125_C = matrixScale(1.25, 1.25, 12, 8);

export const COLLAGE_MATRICES: ReadonlyArray<readonly [string, SceneMatrix]> = [
  ['identity', IDENTITY],
  ['поворот 30°', ROTATE_30_C],
  ['поворот 90°', ROTATE_90_C],
  ['skew X 0.5', SKEW_X_C],
  ['отражение по X', REFLECT_X_C],
  ['отражение по диагонали', REFLECT_DIAG_C],
  ['равномерный масштаб 1.25', SCALE_125_C],
];

// Пивот (12,8): пара касающихся кругов r=2 в (10,8) и (14,8).
export const TOUCH_MATRICES: ReadonlyArray<readonly [string, SceneMatrix]> = [
  ['identity', IDENTITY],
  ['поворот 30°', matrixRotate(30, 12, 8)],
  ['поворот 90°', matrixRotate(90, 12, 8)],
  ['отражение по X', matrixReflectX(12)],
  ['отражение по диагонали', matrixReflectDiag(12, 8)],
  ['skew X 0.5', matrixSkewX(0.5, 8)],
  ['неравномерный масштаб 2×0.5', matrixScale(2, 0.5, 12, 8)],
];

// ─── Конструкторы геометрии ─────────────────────────────────────────────────

export interface StyleOptions {
  role?: ScenePrimitiveRole;
  opacity?: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  wallMode?: SceneWallMode;
}

function styleFields(style: StyleOptions): {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  matrix?: SceneMatrix;
} {
  return {
    role: style.role ?? 'floor',
    opacity: style.opacity ?? 1,
    ...(style.label === undefined ? {} : { label: style.label }),
    ...(style.dash === undefined ? {} : { dash: style.dash }),
    ...(style.dashSpacing === undefined
      ? {}
      : { dashSpacing: style.dashSpacing }),
    ...(style.groupId === undefined ? {} : { groupId: style.groupId }),
    ...(style.wallMode === undefined ? {} : { wallMode: style.wallMode }),
  };
}

function withMatrix<T extends { matrix?: SceneMatrix }>(
  primitive: T,
  matrix: SceneMatrix | undefined,
): T {
  return matrix === undefined ? primitive : { ...primitive, matrix };
}

export function rectShape(
  id: string,
  matrix: SceneMatrix | undefined,
  box: { x: number; y: number; w: number; h: number },
  style: StyleOptions = {},
): SceneShapePrimitive {
  return withMatrix(
    { id, kind: 'rect', ...styleFields(style), ...box },
    matrix,
  );
}

export function ellipseShape(
  id: string,
  matrix: SceneMatrix | undefined,
  geometry: { cx: number; cy: number; rx: number; ry: number },
  style: StyleOptions = {},
): SceneShapePrimitive {
  return withMatrix(
    { id, kind: 'ellipse', ...styleFields(style), ...geometry },
    matrix,
  );
}

export function circleShape(
  id: string,
  matrix: SceneMatrix | undefined,
  geometry: { cx: number; cy: number; r: number },
  style: StyleOptions = {},
): SceneShapePrimitive {
  return ellipseShape(
    id,
    matrix,
    { cx: geometry.cx, cy: geometry.cy, rx: geometry.r, ry: geometry.r },
    style,
  );
}

export function closedArcShape(
  id: string,
  matrix: SceneMatrix | undefined,
  geometry: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    start: number;
    end: number;
  },
  style: StyleOptions = {},
): SceneShapePrimitive {
  return withMatrix(
    { id, kind: 'arc', ...styleFields(style), ...geometry, closed: true },
    matrix,
  );
}

export function openArcShape(
  id: string,
  matrix: SceneMatrix | undefined,
  geometry: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    start: number;
    end: number;
    width?: number;
  },
  style: StyleOptions = {},
): SceneShapePrimitive {
  const { width, ...arc } = geometry;
  return withMatrix(
    {
      id,
      kind: 'arc',
      ...styleFields(style),
      ...arc,
      closed: false,
      ...(width === undefined ? {} : { width }),
    },
    matrix,
  );
}

export function polygonShape(
  id: string,
  matrix: SceneMatrix | undefined,
  points: ScenePoint[],
  style: StyleOptions = {},
): SceneShapePrimitive {
  return withMatrix(
    { id, kind: 'polygon', ...styleFields(style), points },
    matrix,
  );
}

export function polylineShape(
  id: string,
  matrix: SceneMatrix | undefined,
  points: ScenePoint[],
  style: StyleOptions = {},
): SceneShapePrimitive {
  return withMatrix(
    { id, kind: 'polyline', ...styleFields(style), points },
    matrix,
  );
}

/** Closed C-блоб: приближение круга r=3 вокруг (8,8), четыре кубики. */
export function cubicBlobShape(
  id: string,
  matrix: SceneMatrix | undefined,
  style: StyleOptions = {},
  width?: number,
): SceneShapePrimitive {
  return pathShape(
    id,
    matrix,
    [
      {
        closed: true,
        start: { x: 8, y: 5 },
        segments: [
          {
            type: 'C',
            c1x: 9.656854,
            c1y: 5,
            c2x: 11,
            c2y: 6.343146,
            x: 11,
            y: 8,
          },
          {
            type: 'C',
            c1x: 11,
            c1y: 9.656854,
            c2x: 9.656854,
            c2y: 11,
            x: 8,
            y: 11,
          },
          {
            type: 'C',
            c1x: 6.343146,
            c1y: 11,
            c2x: 5,
            c2y: 9.656854,
            x: 5,
            y: 8,
          },
          {
            type: 'C',
            c1x: 5,
            c1y: 6.343146,
            c2x: 6.343146,
            c2y: 5,
            x: 8,
            y: 5,
          },
        ],
      },
    ],
    style,
    width,
  );
}

function ellipsePointDeg(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotationDeg: number,
  angleDeg: number,
): ScenePoint {
  const rotation = (rotationDeg * Math.PI) / 180;
  const angle = (angleDeg * Math.PI) / 180;
  const localX = rx * Math.cos(angle);
  const localY = ry * Math.sin(angle);
  return {
    x: cx + localX * Math.cos(rotation) - localY * Math.sin(rotation),
    y: cy + localX * Math.sin(rotation) + localY * Math.cos(rotation),
  };
}

/** Замкнутый `path` из двух `A`: полный эллипс (8,8) rx=3 ry=1.5, rotation 25°. */
export function rotatedEllipsePathShape(
  id: string,
  matrix: SceneMatrix | undefined,
  style: StyleOptions = {},
  width?: number,
): SceneShapePrimitive {
  const start = ellipsePointDeg(8, 8, 3, 1.5, 25, 0);
  const middle = ellipsePointDeg(8, 8, 3, 1.5, 25, 180);
  return pathShape(
    id,
    matrix,
    [
      {
        closed: true,
        start,
        segments: [
          {
            type: 'A',
            rx: 3,
            ry: 1.5,
            rotation: 25,
            largeArc: false,
            sweep: true,
            x: middle.x,
            y: middle.y,
          },
          {
            type: 'A',
            rx: 3,
            ry: 1.5,
            rotation: 25,
            largeArc: false,
            sweep: true,
            x: start.x,
            y: start.y,
          },
        ],
      },
    ],
    style,
    width,
  );
}

/** Замкнутый `path`-круг r=3 из двух `A` (без `ellipse`-примитива). */
export function circlePathShape(
  id: string,
  matrix: SceneMatrix | undefined,
  style: StyleOptions = {},
  options: { radius?: number; width?: number } = {},
): SceneShapePrimitive {
  const radius = options.radius ?? 3;
  return pathShape(
    id,
    matrix,
    [
      {
        closed: true,
        start: { x: 8 + radius, y: 8 },
        segments: [
          {
            type: 'A',
            rx: radius,
            ry: radius,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 8 - radius,
            y: 8,
          },
          {
            type: 'A',
            rx: radius,
            ry: radius,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 8 + radius,
            y: 8,
          },
        ],
      },
    ],
    style,
    options.width,
  );
}

export function pathShape(
  id: string,
  matrix: SceneMatrix | undefined,
  contours: ScenePathContour[],
  style: StyleOptions = {},
  width?: number,
): SceneShapePrimitive {
  return withMatrix(
    {
      id,
      kind: 'path',
      ...styleFields(style),
      fillRule: 'evenodd',
      contours,
      ...(width === undefined ? {} : { width }),
    },
    matrix,
  );
}

// ─── Фикстуры ножа (стены и заливки вокруг (8,8)) ───────────────────────────

export const KNIFE_GROUP = 'grp_0000000002';

/** Круглая стена-эллипс r=3 (width по умолчанию 0.24 у результата-стены). */
export function wallCircle(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return ellipseShape(
    id,
    matrix,
    { cx: 8, cy: 8, rx: 3, ry: 3 },
    {
      role: 'wall',
      wallMode: 'line',
      opacity: 0.8,
      label: 'Башня',
      dash: true,
      dashSpacing: 2,
    },
  );
}

/** Эллипс-стена 4×2. */
export function wallEllipse(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return ellipseShape(
    id,
    matrix,
    { cx: 8, cy: 8, rx: 4, ry: 2 },
    {
      role: 'wall',
      wallMode: 'line',
      opacity: 0.8,
      label: 'Эллипс-стена',
      dash: true,
      dashSpacing: 2,
    },
  );
}

/** Открытая верхняя дуга-стена 4×2 (180…360) с width 0.4. */
export function wallArc(id: string, matrix?: SceneMatrix): SceneShapePrimitive {
  return openArcShape(
    id,
    matrix,
    { cx: 8, cy: 8, rx: 4, ry: 2, start: 180, end: 360, width: 0.4 },
    { role: 'wall', label: 'Арка' },
  );
}

/** Прямоугольная стена [4,12]×[5,11]. */
export function wallRect(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return rectShape(
    id,
    matrix,
    { x: 4, y: 5, w: 8, h: 6 },
    {
      role: 'wall',
      wallMode: 'line',
      opacity: 0.6,
      label: 'Комната',
      dash: true,
      dashSpacing: 3,
    },
  );
}

/** Замкнутая path-стена: круг r=3 из двух A, width 0.4. */
export function wallCirclePath(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return circlePathShape(
    id,
    matrix,
    { role: 'wall', wallMode: 'line', label: 'Кольцо-стена' },
    { radius: 3, width: 0.4 },
  );
}

/** Замкнутая C-стена: блоб r=3, width 0.4. */
export function wallCubic(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return cubicBlobShape(
    id,
    matrix,
    { role: 'wall', wallMode: 'line', label: 'Свод' },
    0.4,
  );
}

/** Круг-заливка r=3 (озеро) со стилем, подписью и группой. */
export function fillCircle(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return ellipseShape(
    id,
    matrix,
    { cx: 8, cy: 8, rx: 3, ry: 3 },
    {
      role: 'water',
      opacity: 0.7,
      label: 'Озеро',
      dash: true,
      dashSpacing: 3,
      groupId: KNIFE_GROUP,
    },
  );
}

/** Прямоугольная заливка [4,12]×[5,11]. */
export function fillRect(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return rectShape(
    id,
    matrix,
    { x: 4, y: 5, w: 8, h: 6 },
    { role: 'floor', opacity: 0.8, label: 'Зал' },
  );
}

/** Трапеция-заливка (4,6)-(12,6)-(10,11)-(6,11): площадь 30. */
export function fillTrapezoid(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return polygonShape(
    id,
    matrix,
    [
      { x: 4, y: 6 },
      { x: 12, y: 6 },
      { x: 10, y: 11 },
      { x: 6, y: 11 },
    ],
    { role: 'hazard', opacity: 0.6, label: 'Трап' },
  );
}

/** Закрытая дуга-заливка: верхняя половина круга r=3 (180…360) + хорда. */
export function fillClosedArc(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return closedArcShape(
    id,
    matrix,
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { role: 'water', opacity: 0.7, label: 'Дуга-пол' },
  );
}

/** Круглая path-заливка r=3 из двух A. */
export function fillCirclePath(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return circlePathShape(
    id,
    matrix,
    { role: 'water', opacity: 0.7, label: 'Озеро-путь' },
    { radius: 3 },
  );
}

/** C-блоб-заливка r=3: width 0.4, группа, пунктир, подпись. */
export function fillCubic(
  id: string,
  matrix?: SceneMatrix,
): SceneShapePrimitive {
  return cubicBlobShape(
    id,
    matrix,
    {
      role: 'hazard',
      opacity: 0.7,
      label: 'Топь',
      dash: true,
      dashSpacing: 3,
      groupId: KNIFE_GROUP,
    },
    0.4,
  );
}

/** Мировая точка из локальной `(x, y)` через матрицу операнда. */
export function worldPoint(
  matrix: SceneMatrix | undefined,
  x: number,
  y: number,
): ScenePoint {
  return matrix === undefined ? { x, y } : matrixMap(matrix, { x, y });
}

/** Мировой отрезок — образ локального `(x1,y1)–(x2,y2)` под матрицей. */
export function worldSegment(
  matrix: SceneMatrix | undefined,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { a: ScenePoint; b: ScenePoint } {
  return { a: worldPoint(matrix, x1, y1), b: worldPoint(matrix, x2, y2) };
}

// ─── Сцены и прогон API ─────────────────────────────────────────────────────

/** Сцена из операндов (в заданном порядке) и, при необходимости, соседей. */
export function sceneOf(
  primitives: readonly ScenePrimitive[],
  neighbors: readonly ScenePrimitive[] = [],
): SceneRecord {
  return makeTestScene({ primitives: [...primitives, ...neighbors] });
}

export function runBooleanOnScene(
  scene: SceneRecord,
  request: BooleanOperationRequest,
): BooleanOperationResult {
  return booleanOperation(scene, request);
}

export function runBoolean(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  options: { baseId?: string; neighbors?: readonly ScenePrimitive[] } = {},
): BooleanOperationResult {
  return booleanOperation(sceneOf(operands, options.neighbors), {
    kind,
    ids: operands.map((operand) => operand.id),
    ...(options.baseId === undefined ? {} : { baseId: options.baseId }),
  });
}

export function expectBooleanOk(
  result: BooleanOperationResult,
): Extract<BooleanOperationResult, { ok: true }> {
  if (!result.ok) {
    throw new Error(`booleanOperation отказал: ${result.reason}`);
  }
  return result;
}

/** Результат CSG: успех, примитивы — заливки мира. */
export function runBooleanOrThrow(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  options: { baseId?: string; neighbors?: readonly ScenePrimitive[] } = {},
): SceneShapePrimitive[] {
  // Результат CSG — всегда заливки-фигуры (метки/линии не операнды).
  return expectBooleanOk(runBoolean(kind, operands, options)).scene
    .primitives as SceneShapePrimitive[];
}

export function splitOnScene(
  scene: SceneRecord,
  ids: readonly string[],
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(scene, [...ids], a, b, options);
}

/** Разрез одной фигуры (сцена из неё одной). */
export function splitShape(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneOf([primitive]),
    [primitive.id],
    a,
    b,
    options,
  );
}

/** Части, созданные последним разрезом, в порядке `createdIds`. */
export function createdParts(
  result: SplitClosedPrimitivesResult,
): ScenePrimitive[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter((primitive) =>
    created.has(primitive.id),
  );
}

export function createdShapes(
  result: SplitClosedPrimitivesResult,
): SceneShapePrimitive[] {
  return createdParts(result).filter(
    (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
  );
}

/** Примитивы результата CSG/ножа без `id`: сравнение формы «как есть». */
export function withoutIds(primitives: readonly ScenePrimitive[]): unknown[] {
  return primitives.map((primitive) => {
    const { id: _id, ...rest } = primitive;
    return rest;
  });
}

/** Снимок сцены для проверки «операция не мутирует вход». */
export function snapshot(scene: SceneRecord): string {
  return JSON.stringify(scene);
}

// ─── Проверки результата ────────────────────────────────────────────────────

/** Сцена результата проходит строгий разбор и PATCH без послаблений. */
export function expectWorldScene(
  scene: SceneRecord,
  grid: SceneGrid = WORLD_GRID,
): void {
  const parsed = parseSceneValue(scene, null, false);
  expect(parsed.primitives).toHaveLength(scene.primitives.length);
  expect(() =>
    parseScenePatch({ primitives: scene.primitives }, grid),
  ).not.toThrow();
}

/**
 * Результат CSG/ножа обязан быть миром без матрицы: `matrix` отсутствует,
 * сцена/PATCH проходят strict v8, мировой AABB (по сэмплам оракула) в холсте.
 */
export function expectWorldResult(
  primitives: readonly ScenePrimitive[],
  grid: SceneGrid = WORLD_GRID,
): void {
  expectWorldScene(makeTestScene({ grid, primitives: [...primitives] }), grid);
  for (const primitive of primitives) {
    expect(
      primitive.matrix,
      `${primitive.id}: matrix не должна наследоваться результатом`,
    ).toBeUndefined();
    const bounds = oracleBounds(primitive);
    expect(bounds.minX, `${primitive.id}: левый край`).toBeGreaterThanOrEqual(
      -0.02,
    );
    expect(bounds.minY, `${primitive.id}: верхний край`).toBeGreaterThanOrEqual(
      -0.02,
    );
    expect(bounds.maxX, `${primitive.id}: правый край`).toBeLessThanOrEqual(
      grid.cols + 0.02,
    );
    expect(bounds.maxY, `${primitive.id}: нижний край`).toBeLessThanOrEqual(
      grid.rows + 0.02,
    );
  }
}

/** Strict-аудит дуг: без нарушений канона (`rx≥ry`, rotation, флаги, сэмплы). */
export function expectStrictArcs(
  primitives: readonly ScenePrimitive[],
): StrictArcReport {
  const report = oracleStrictArcReport(primitives);
  expect(report.violations, report.violations.join('; ')).toEqual([]);
  return report;
}

/**
 * Форма результата совпадает с предикатом операции на детерминированной
 * сетке мировых проб (точки вдали от границ операндов). Пустой список
 * несовпадений — независимое подтверждение области, а не только площади.
 */
export function expectForm(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  result: readonly ScenePrimitive[],
  options: { step?: number; margin?: number; pad?: number } = {},
): void {
  const probes = oracleBooleanProbes(kind, operands, options);
  expect(probes.length, 'проб формы слишком мало').toBeGreaterThanOrEqual(4);
  const mismatches = oracleFormMismatches(kind, operands, result, options);
  const preview = mismatches
    .slice(0, 3)
    .map(
      (probe) =>
        `(${probe.point.x.toFixed(2)}, ${probe.point.y.toFixed(2)}) ожидалось ${probe.expected}`,
    )
    .join('; ');
  expect(mismatches.length, `несовпадения формы: ${preview}`).toBe(0);
}

/** Суммарная площадь результата против ожидаемой (аналитика корпуса). */
export function expectArea(
  result: readonly ScenePrimitive[],
  expected: number,
  tolerance = 2e-4,
): void {
  const actual = oracleTotalArea(result);
  expect(
    Math.abs(actual - expected),
    `площадь результата ${actual} против ожидаемой ${expected}`,
  ).toBeLessThanOrEqual(tolerance);
}

/**
 * Эллиптические части результата лежат на мировых образах эллипсов
 * операндов (`images`), с локальным углом в диапазоне дуги операнда.
 */
export function expectEllipticOn(
  result: readonly ScenePrimitive[],
  operands: ScenePrimitive | readonly ScenePrimitive[],
  matrix: SceneMatrix,
  options: { tolerance?: number; angleTolerance?: number } = {},
): { samples: number; maxResidual: number; outOfRange: number } {
  const list = (
    Array.isArray(operands) ? operands : [operands]
  ) as readonly ScenePrimitive[];
  const images: LocalEllipseImage[] = list.flatMap((operand) =>
    oracleLocalEllipseImages(operand),
  );
  const deviation = oracleEllipticDeviation(result, images, matrix, {
    perCurve: 48,
    ...(options.angleTolerance === undefined
      ? {}
      : { angleTolerance: options.angleTolerance }),
  });
  expect(
    deviation.samples,
    'в результате нет эллиптических частей (32-угольник?)',
  ).toBeGreaterThan(0);
  expect(
    deviation.outOfRange,
    `эллиптические части вне дуг операнда (${deviation.outOfRange})`,
  ).toBe(0);
  expect(
    deviation.maxResidual,
    `отклонение от эллипса операнда ${deviation.maxResidual}`,
  ).toBeLessThan(options.tolerance ?? 2e-3);
  return deviation;
}

/** `C`-сегменты результата лежат на кубиках операнда (de Casteljau). */
export function expectCubicsOn(
  result: readonly ScenePrimitive[],
  operand: ScenePrimitive,
  matrix: SceneMatrix,
  options: { tolerance?: number } = {},
): { samples: number; maxDistance: number; cubics: number } {
  const deviation = oracleCubicDeviation(
    result,
    oracleLocalCubics(operand),
    matrix,
  );
  expect(deviation.cubics, 'в результате нет кубик C').toBeGreaterThan(0);
  expect(
    deviation.maxDistance,
    `C результата ушла с кубик операнда на ${deviation.maxDistance}`,
  ).toBeLessThan(options.tolerance ?? 2e-3);
  return deviation;
}

/** В границе результата есть вершины в заданных мировых точках. */
export function expectVerticesInclude(
  result: readonly ScenePrimitive[],
  expected: readonly ScenePoint[],
  tolerance = 2e-3,
): void {
  const vertices = result.flatMap((primitive) =>
    oracleBoundaryVertices(primitive),
  );
  for (const point of expected) {
    expect(
      oracleMinDistanceToVertices(point, vertices),
      `нет вершины (${point.x.toFixed(4)}, ${point.y.toFixed(4)})`,
    ).toBeLessThanOrEqual(tolerance);
  }
}

/** Мультимножество открытых концов частей совпадает с ожидаемым. */
export function expectOpenEndpoints(
  parts: readonly ScenePrimitive[],
  expected: readonly ScenePoint[],
  tolerance = 8e-3,
): void {
  const actual: ScenePoint[] = [];
  for (const part of parts) {
    const endpoints = oracleOpenEndpoints(part);
    if (endpoints) actual.push(endpoints.start, endpoints.end);
  }
  expect(actual).toHaveLength(expected.length);
  const remaining = [...actual];
  for (const point of expected) {
    const index = remaining.findIndex(
      (candidate) =>
        Math.hypot(candidate.x - point.x, candidate.y - point.y) <= tolerance,
    );
    expect(
      index,
      `не найден конец (${point.x.toFixed(4)}, ${point.y.toFixed(4)})`,
    ).toBeGreaterThanOrEqual(0);
    remaining.splice(index, 1);
  }
}

/** Длины частей (по оракулу) совпадают с ожидаемыми как мультимножество. */
export function expectPartLengths(
  parts: readonly ScenePrimitive[],
  expected: readonly number[],
  tolerance = 8e-3,
): void {
  const actual = parts
    .map((part) => oracleBoundaryLength(part))
    .sort((a, b) => a - b);
  const wanted = [...expected].sort((a, b) => a - b);
  expect(actual).toHaveLength(wanted.length);
  for (let index = 0; index < wanted.length; index += 1) {
    expect(
      Math.abs(actual[index] - wanted[index]),
      `длина части ${index}: ${actual[index]} против ${wanted[index]}`,
    ).toBeLessThanOrEqual(tolerance);
  }
}

/** Площади частей (по оракулу) совпадают с ожидаемыми как мультимножество. */
export function expectPartAreas(
  parts: readonly ScenePrimitive[],
  expected: readonly number[],
  tolerance = 2e-4,
): void {
  const actual = parts.map((part) => oracleArea(part)).sort((a, b) => a - b);
  const wanted = [...expected].sort((a, b) => a - b);
  expect(actual).toHaveLength(wanted.length);
  for (let index = 0; index < wanted.length; index += 1) {
    expect(
      Math.abs(actual[index] - wanted[index]),
      `площадь части ${index}: ${actual[index]} против ${wanted[index]}`,
    ).toBeLessThanOrEqual(tolerance);
  }
}

export interface TimingSummary {
  runs: number;
  medianMs: number;
  maxMs: number;
}

/** Медиана/максимум проходов после прогрева (для замера 2–10 операндов). */
export function measureRuns(runs: number, fn: () => void): TimingSummary {
  fn();
  const samples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];
  return { runs, medianMs, maxMs: sorted[sorted.length - 1] };
}

// ─── Сценарии аффинного CSG-корпуса ─────────────────────────────────────────
// Тела сценариев живут здесь (как `scene-affine-checks.ts` этапа 2), чтобы
// тестовый файл оставался декларативным списком кейсов ≤400 строк: каждая
// функция сама строит операнды, гоняет публичный `booleanOperation` и
// сверяет мир/strict/форму/площадь/дуги/стиль с оракулом.

const detOf = (matrix: SceneMatrix): number => Math.abs(matrixDet(matrix));
const mappedPoints = (
  matrix: SceneMatrix,
  points: readonly ScenePoint[],
): ScenePoint[] => points.map((point) => matrixMap(matrix, point));

/** Площадь линзы двух кругов радиуса `r` с центрами на расстоянии `d`. */
function circleLens(r: number, d: number): number {
  return (
    2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d)
  );
}

/** Линза двух одинаковых эллипсов rx×ry со сдвигом центров `dx` по X. */
function ellipseLens(rx: number, ry: number, dx: number): number {
  const u = dx / rx;
  return rx * ry * (2 * Math.acos(u / 2) - (u / 2) * Math.sqrt(4 - u * u));
}

/** Площадь полосы |y| ≤ h внутри круга радиуса `r`. */
function circleStrip(r: number, h: number): number {
  return 2 * h * Math.sqrt(r * r - h * h) + 2 * r * r * Math.asin(h / r);
}

/** Самопроверка оракула на аналитике: площадь, длина, обход дуги, membership. */
export function checkOracleSelf(): void {
  const ring = circleShape('sp_S000000001', ROTATE_30, { cx: 8, cy: 8, r: 3 });
  expect(oracleArea(ring)).toBeCloseTo(9 * Math.PI * detOf(ROTATE_30), 9);
  expect(oracleBoundaryLength(ring)).toBeCloseTo(6 * Math.PI, 3);
  const scaled = circleShape('sp_S000000002', SCALE_125, {
    cx: 8,
    cy: 8,
    r: 3,
  });
  expect(oracleBoundaryLength(scaled)).toBeCloseTo(7.5 * Math.PI, 4);
  // 1 клетка по окружности r=3 — 1/3 рад; на identity обе функции точны.
  expect(
    oracleAngleAtArcLength({ cx: 8, cy: 8, rx: 3, ry: 3 }, IDENTITY, 180, 1),
  ).toBeCloseTo(180 + (1 / 3) * (180 / Math.PI), 6);
  // Обход мировой окружности r=3 в (8,8) от (5,8) на 1 клетку (y вниз).
  const walked = oracleWalkBoundary(ring, { x: 5, y: 8 }, 1);
  expect(walked.x).toBeCloseTo(8 + 3 * Math.cos(Math.PI + 1 / 3), 3);
  expect(walked.y).toBeCloseTo(8 + 3 * Math.sin(Math.PI + 1 / 3), 3);
  expect(oracleContainsPoint(ring, { x: 8, y: 8 })).toBe(true);
  expect(oracleContainsPoint(ring, { x: 4.9, y: 8 })).toBe(false);
}

export function checkCirclePair(matrix: SceneMatrix): void {
  const a = circleShape(
    'sp_A000000001',
    matrix,
    { cx: 8, cy: 8, r: 3 },
    { label: 'Круг-А' },
  );
  const b = circleShape(
    'sp_A000000002',
    matrix,
    { cx: 11, cy: 8, r: 3 },
    { role: 'hazard', opacity: 0.8, label: 'Круг-Б' },
  );
  const overlap = circleLens(3, 3);
  for (const kind of ['subtract', 'merge'] as const) {
    const result = runBooleanOrThrow(kind, [a, b]);
    expectWorldResult(result);
    const report = expectStrictArcs(result);
    expect(report.arcs).toBeGreaterThanOrEqual(2);
    expect(report.polygons).toBe(0);
    expect(report.lines).toBe(0);
    expect(report.cubics).toBe(0);
    expectForm(kind, [a, b], result);
    expectEllipticOn(result, [a, b], matrix);
    const expected =
      (kind === 'merge' ? 18 * Math.PI - overlap : 9 * Math.PI - overlap) *
      detOf(matrix);
    expectArea(result, expected, 1e-3);
    expect(result[0]).toMatchObject({
      kind: 'path',
      role: 'hazard',
      opacity: 0.8,
      label: 'Круг-Б',
    });
  }
}

export function checkEllipsePair(matrix: SceneMatrix): void {
  const a = ellipseShape(
    'sp_A000000011',
    matrix,
    { cx: 8, cy: 8, rx: 4, ry: 2 },
    { label: 'Элл-А' },
  );
  const b = ellipseShape(
    'sp_A000000012',
    matrix,
    { cx: 11, cy: 8, rx: 4, ry: 2 },
    { role: 'water', opacity: 0.9, label: 'Элл-Б' },
  );
  const overlap = ellipseLens(4, 2, 3);
  for (const kind of ['subtract', 'merge'] as const) {
    const result = runBooleanOrThrow(kind, [a, b]);
    expectWorldResult(result);
    const report = expectStrictArcs(result);
    expect(report.arcs).toBeGreaterThanOrEqual(2);
    expect(report.polygons).toBe(0);
    expect(report.lines).toBe(0);
    expect(report.cubics).toBe(0);
    expectForm(kind, [a, b], result);
    expectEllipticOn(result, [a, b], matrix);
    const expected =
      (kind === 'merge' ? 16 * Math.PI - overlap : 8 * Math.PI - overlap) *
      detOf(matrix);
    expectArea(result, expected, 1e-3);
    expect(result[0]).toMatchObject({
      kind: 'path',
      role: 'water',
      opacity: 0.9,
      label: 'Элл-Б',
    });
  }
}

export function checkArcPair(matrix: SceneMatrix): void {
  const upper = closedArcShape(
    'sp_A000000021',
    matrix,
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { role: 'water', label: 'Верх' },
  );
  const right = closedArcShape(
    'sp_A000000022',
    matrix,
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 270, end: 450 },
    { role: 'hazard', opacity: 0.75, label: 'Право' },
  );
  const scale = detOf(matrix);
  // A − B: верхняя половина без правой — верхний-левый квадрант (2.25π),
  // дуга A и две хорды (хорда A и диаметр B).
  const subtract = runBooleanOrThrow('subtract', [upper, right]);
  expectWorldResult(subtract);
  const subReport = expectStrictArcs(subtract);
  expect(subReport.arcs).toBeGreaterThanOrEqual(1);
  expect(subReport.lines).toBeGreaterThanOrEqual(2);
  expect(subReport.polygons).toBe(0);
  expect(subReport.cubics).toBe(0);
  expectForm('subtract', [upper, right], subtract);
  expectEllipticOn(subtract, upper, matrix);
  expectArea(subtract, 2.25 * Math.PI * scale, 1e-3);
  expect(subtract[0]).toMatchObject({
    kind: 'path',
    role: 'hazard',
    opacity: 0.75,
    label: 'Право',
  });
  expectVerticesInclude(
    subtract,
    mappedPoints(matrix, [
      { x: 5, y: 8 },
      { x: 8, y: 5 },
      { x: 8, y: 8 },
    ]),
  );
  // A ∪ B: три четверти круга. Дуги A (180…270) и B (270…450) лежат на одном
  // эллипсе, поэтому маппинг сливает их в одну A-дугу: точка (8,5) — внутри
  // дуги, а не вершина; вершины — концы дуги и изломы хорд.
  const merge = runBooleanOrThrow('merge', [upper, right]);
  expectWorldResult(merge);
  const mergeReport = expectStrictArcs(merge);
  expect(mergeReport.arcs).toBeGreaterThanOrEqual(1);
  expect(mergeReport.lines).toBeGreaterThanOrEqual(1);
  expect(mergeReport.polygons).toBe(0);
  expectForm('merge', [upper, right], merge);
  expectEllipticOn(merge, [upper, right], matrix);
  expectArea(merge, 6.75 * Math.PI * scale, 1e-3);
  expectVerticesInclude(
    merge,
    mappedPoints(matrix, [
      { x: 5, y: 8 },
      { x: 8, y: 11 },
      { x: 8, y: 8 },
    ]),
  );
}

export function checkCubicInnerRect(matrix: SceneMatrix): void {
  const blob = cubicBlobShape(
    'sp_A000000031',
    matrix,
    { role: 'hazard', opacity: 0.7, label: 'Топь' },
    0.5,
  );
  const rect = rectShape(
    'sp_A000000032',
    matrix,
    { x: 7.5, y: 7.5, w: 1, h: 1 },
    { label: 'Низ' },
  );
  // baseId: база — блоб; стиль/подпись/width тоже с него (верхний выбранный).
  const result = runBooleanOrThrow('subtract', [rect, blob], {
    baseId: blob.id,
  });
  expectWorldResult(result);
  const report = expectStrictArcs(result);
  expect(report.cubics).toBeGreaterThanOrEqual(4);
  expect(report.lines).toBeGreaterThanOrEqual(4);
  expect(report.arcs).toBe(0);
  expect(report.polygons).toBe(0);
  expectCubicsOn(result, blob, matrix);
  expectForm('subtract', [blob, rect], result);
  expectArea(result, oracleArea(blob) - oracleArea(rect), 5e-4);
  expect(result[0]).toMatchObject({
    kind: 'path',
    role: 'hazard',
    opacity: 0.7,
    label: 'Топь',
  });
  expect(result[0]).not.toHaveProperty('width');
  expectVerticesInclude(
    result,
    mappedPoints(matrix, [
      { x: 7.5, y: 7.5 },
      { x: 8.5, y: 7.5 },
      { x: 8.5, y: 8.5 },
      { x: 7.5, y: 8.5 },
    ]),
  );
}

export function checkCubicInnerEllipse(matrix: SceneMatrix): void {
  const blob = cubicBlobShape('sp_A000000033', matrix, {
    role: 'hazard',
    label: 'Топь',
  });
  const ellipse = ellipseShape(
    'sp_A000000034',
    matrix,
    { cx: 8, cy: 8, rx: 1, ry: 0.75 },
    { role: 'water', label: 'Озеро' },
  );
  const result = runBooleanOrThrow('subtract', [ellipse, blob], {
    baseId: blob.id,
  });
  expectWorldResult(result);
  const report = expectStrictArcs(result);
  expect(report.cubics).toBeGreaterThanOrEqual(4);
  expect(report.arcs).toBeGreaterThanOrEqual(2);
  expect(report.polygons).toBe(0);
  expectCubicsOn(result, blob, matrix);
  expectEllipticOn(result, ellipse, matrix);
  expectForm('subtract', [blob, ellipse], result);
  expectArea(result, oracleArea(blob) - oracleArea(ellipse), 5e-4);
  expect(result[0]).toMatchObject({ role: 'hazard', label: 'Топь' });
}

export function checkCubicMergeInnerRect(matrix: SceneMatrix): void {
  const blob = cubicBlobShape('sp_A000000035', matrix, {
    role: 'hazard',
    label: 'Топь',
  });
  const rect = rectShape(
    'sp_A000000036',
    matrix,
    { x: 7.5, y: 7.5, w: 1, h: 1 },
    { role: 'water', label: 'Верх' },
  );
  const result = runBooleanOrThrow('merge', [blob, rect]);
  expectWorldResult(result);
  const report = expectStrictArcs(result);
  expect(report.cubics).toBeGreaterThanOrEqual(4);
  expect(report.lines).toBe(0);
  expect(report.arcs).toBe(0);
  expect(report.polygons).toBe(0);
  expectCubicsOn(result, blob, matrix);
  expectForm('merge', [blob, rect], result);
  expectArea(result, oracleArea(blob), 5e-4);
  expect(result[0]).toMatchObject({
    kind: 'path',
    role: 'water',
    label: 'Верх',
  });
}

export function checkCubicCrossingRect(matrix: SceneMatrix): void {
  const blob = cubicBlobShape('sp_A000000037', matrix, {
    role: 'hazard',
    label: 'Топь',
  });
  const rect = rectShape(
    'sp_A000000038',
    matrix,
    { x: 8, y: 5, w: 2, h: 2 },
    { role: 'water', label: 'Клин' },
  );
  const blobArea = oracleArea(blob);
  const insideBoth = matrixMap(matrix, { x: 9, y: 6 });
  const onlyBlob = matrixMap(matrix, { x: 6, y: 8 });
  // C-блоб пересечён углом rect: дуги C остаются собой, край разреза — L.
  const subtract = runBooleanOrThrow('subtract', [blob, rect]);
  expectWorldResult(subtract);
  const subReport = expectStrictArcs(subtract);
  expect(subReport.cubics).toBeGreaterThanOrEqual(1);
  expect(subReport.polygons).toBe(0);
  expectCubicsOn(subtract, blob, matrix);
  expectForm('subtract', [blob, rect], subtract);
  expect(oracleContainsPoint(subtract[0], insideBoth)).toBe(false);
  expect(oracleContainsPoint(subtract[0], onlyBlob)).toBe(true);
  expect(oracleTotalArea(subtract)).toBeGreaterThan(0);
  expect(oracleTotalArea(subtract)).toBeLessThan(blobArea);
  expectVerticesInclude(
    subtract,
    mappedPoints(matrix, [
      { x: 8, y: 5 },
      { x: 8, y: 7 },
      { x: 10, y: 7 },
    ]),
  );
  const merge = runBooleanOrThrow('merge', [blob, rect]);
  expectWorldResult(merge);
  expectStrictArcs(merge);
  expectCubicsOn(merge, blob, matrix);
  expectForm('merge', [blob, rect], merge);
  expect(oracleContainsPoint(merge[0], onlyBlob)).toBe(true);
  expect(oracleTotalArea(merge)).toBeGreaterThan(blobArea);
  expect(oracleTotalArea(merge)).toBeLessThan(blobArea + 4 * detOf(matrix));
  expectVerticesInclude(
    merge,
    mappedPoints(matrix, [
      { x: 8, y: 5 },
      { x: 10, y: 5 },
    ]),
  );
}

export function checkRotatedPathInnerCircle(matrix: SceneMatrix): void {
  const path = rotatedEllipsePathShape(
    'sp_A000000041',
    matrix,
    { role: 'water', opacity: 0.9, label: 'Элл-путь' },
    0.5,
  );
  const hole = circleShape(
    'sp_A000000042',
    matrix,
    { cx: 8, cy: 8, r: 1 },
    { role: 'hazard', label: 'Дыра' },
  );
  const result = runBooleanOrThrow('subtract', [hole, path], {
    baseId: path.id,
  });
  expectWorldResult(result);
  expect(result).toHaveLength(1);
  const report = expectStrictArcs(result);
  expect(report.arcs).toBeGreaterThanOrEqual(4);
  expect(report.lines).toBe(0);
  expect(report.cubics).toBe(0);
  expect(report.polygons).toBe(0);
  const shape = result[0];
  expect(shape.kind).toBe('path');
  if (shape.kind === 'path') expect(shape.contours).toHaveLength(2);
  expectEllipticOn(result, [path, hole], matrix);
  expectForm('subtract', [path, hole], result);
  expectArea(result, 3.5 * Math.PI * detOf(matrix), 1e-3);
  expect(shape).toMatchObject({
    role: 'water',
    opacity: 0.9,
    label: 'Элл-путь',
  });
  expect(shape).not.toHaveProperty('width');
}

export function checkRotatedPathMergeRect(matrix: SceneMatrix): void {
  const path = rotatedEllipsePathShape('sp_A000000043', matrix, {
    role: 'water',
    label: 'Элл-путь',
  });
  const clip = rectShape(
    'sp_A000000044',
    matrix,
    { x: 9, y: 7, w: 2, h: 2 },
    { role: 'hazard', label: 'Клин' },
  );
  const result = runBooleanOrThrow('merge', [path, clip]);
  expectWorldResult(result);
  const report = expectStrictArcs(result);
  expect(report.arcs).toBeGreaterThanOrEqual(1);
  expect(report.lines).toBeGreaterThanOrEqual(1);
  expect(report.polygons).toBe(0);
  expectEllipticOn(result, path, matrix);
  expectForm('merge', [path, clip], result);
  // Углы (11,7) и (11,9) вне эллипса локально — значит, и в мире; они вершины.
  expectVerticesInclude(
    result,
    mappedPoints(matrix, [
      { x: 11, y: 7 },
      { x: 11, y: 9 },
    ]),
  );
  expect(oracleTotalArea(result)).toBeGreaterThan(oracleArea(path));
  expect(oracleTotalArea(result)).toBeLessThan(
    oracleArea(path) + 4 * detOf(matrix),
  );
  expect(result[0]).toMatchObject({ role: 'hazard', label: 'Клин' });
}

export function checkDonut(matrix: SceneMatrix): void {
  const outer = circleShape(
    'sp_A000000051',
    matrix,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', label: 'Кольцо' },
  );
  const inner = circleShape(
    'sp_A000000052',
    matrix,
    { cx: 8, cy: 8, r: 1 },
    { role: 'floor', label: 'Дыра' },
  );
  const result = runBooleanOrThrow('subtract', [inner, outer], {
    baseId: outer.id,
  });
  expectWorldResult(result);
  expect(result).toHaveLength(1);
  const report = expectStrictArcs(result);
  expect(report.arcs).toBeGreaterThanOrEqual(4);
  expect(report.lines).toBe(0);
  expect(report.polygons).toBe(0);
  const shape = result[0];
  expect(shape.kind).toBe('path');
  if (shape.kind === 'path') expect(shape.contours).toHaveLength(2);
  expectEllipticOn(result, [outer, inner], matrix);
  expectForm('subtract', [outer, inner], result);
  expectArea(result, 8 * Math.PI * detOf(matrix), 1e-3);
  expect(shape).toMatchObject({ role: 'water', label: 'Кольцо' });
}

export function checkNestedCircles(matrix: SceneMatrix): void {
  const outer = circleShape(
    'sp_A000000053',
    matrix,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', label: 'Внешний' },
  );
  const inner = circleShape(
    'sp_A000000054',
    matrix,
    { cx: 8, cy: 8, r: 1 },
    { role: 'hazard', label: 'Внутр' },
  );
  const result = runBooleanOrThrow('merge', [outer, inner]);
  expectWorldResult(result);
  expect(result).toHaveLength(1);
  const report = expectStrictArcs(result);
  expect(report.polygons).toBe(0);
  expectEllipticOn(result, [outer, inner], matrix);
  expectForm('merge', [outer, inner], result);
  expectArea(result, 9 * Math.PI * detOf(matrix), 1e-3);
  expect(result[0]).toMatchObject({
    role: 'hazard',
    opacity: 1,
    label: 'Внутр',
  });
}

export function checkCircleStripParts(matrix: SceneMatrix): void {
  const base = circleShape(
    'sp_A000000055',
    matrix,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', label: 'Круг' },
  );
  const strip = rectShape(
    'sp_A000000056',
    matrix,
    { x: 7.5, y: 4, w: 1, h: 8 },
    { role: 'hazard', label: 'Щель' },
  );
  const result = runBooleanOrThrow('subtract', [base, strip]);
  expectWorldResult(result);
  expect(result).toHaveLength(2);
  const report = expectStrictArcs(result);
  // Части — либо готовые closed `arc` (осевой образ на 0.5), либо `path` с A.
  expect(report.arcs + report.arcPrimitives).toBeGreaterThanOrEqual(2);
  expect(report.polygons).toBe(0);
  expectEllipticOn(result, base, matrix);
  expectForm('subtract', [base, strip], result);
  const half = ((9 * Math.PI - circleStrip(3, 0.5)) * detOf(matrix)) / 2;
  expectPartAreas(result, [half, half], 5e-4);
  expectArea(result, 2 * half, 1e-3);
  expect(result.filter((item) => item.label === 'Щель')).toHaveLength(1);
  expect(result.every((item) => item.role === 'hazard')).toBe(true);
  const offset = Math.sqrt(8.75);
  expectVerticesInclude(
    result,
    mappedPoints(matrix, [
      { x: 7.5, y: 8 - offset },
      { x: 7.5, y: 8 + offset },
      { x: 8.5, y: 8 - offset },
      { x: 8.5, y: 8 + offset },
    ]),
  );
}

export function checkTouchingCircles(matrix: SceneMatrix): void {
  const a = circleShape(
    'sp_A000000061',
    matrix,
    { cx: 10, cy: 8, r: 2 },
    { label: 'Круг-А' },
  );
  const b = circleShape(
    'sp_A000000062',
    matrix,
    { cx: 14, cy: 8, r: 2 },
    { role: 'water', opacity: 0.8, label: 'Круг-Б' },
  );
  const scale = detOf(matrix);
  const merge = runBooleanOrThrow('merge', [a, b]);
  expectWorldResult(merge);
  expect(merge).toHaveLength(2);
  const mergeReport = expectStrictArcs(merge);
  expect(mergeReport.polygons).toBe(0);
  expect(mergeReport.arcs + mergeReport.ellipses).toBeGreaterThanOrEqual(2);
  expectEllipticOn(merge, [a, b], matrix);
  expectForm('merge', [a, b], merge);
  expectArea(merge, 8 * Math.PI * scale, 1e-3);
  expect(merge.filter((item) => item.label === 'Круг-Б')).toHaveLength(1);
  expect(
    merge.every((item) => item.role === 'water' && item.opacity === 0.8),
  ).toBe(true);
  // Касание снаружи: A − B = A, но стиль и подпись — с верхнего выбранного B.
  const subtract = runBooleanOrThrow('subtract', [a, b]);
  expectWorldResult(subtract);
  expect(subtract).toHaveLength(1);
  expectStrictArcs(subtract);
  expectEllipticOn(subtract, [a, b], matrix);
  expectForm('subtract', [a, b], subtract);
  expectArea(subtract, 4 * Math.PI * scale, 1e-3);
  expect(subtract[0]).toMatchObject({
    role: 'water',
    opacity: 0.8,
    label: 'Круг-Б',
  });
}

/** Коллаж из пяти непересекающихся фигур вокруг (12,8); порядок — как в сцене. */
function collageShapes(matrix: SceneMatrix): ScenePrimitive[] {
  return [
    ellipseShape(
      'sp_A000000071',
      matrix,
      { cx: 7, cy: 6.5, rx: 1.5, ry: 1 },
      { label: 'Элл' },
    ),
    rectShape(
      'sp_A000000072',
      matrix,
      { x: 10, y: 5.5, w: 1, h: 1 },
      { role: 'water' },
    ),
    closedArcShape(
      'sp_A000000073',
      matrix,
      { cx: 14, cy: 6.5, rx: 1, ry: 1, start: 180, end: 360 },
      { role: 'water' },
    ),
    circleShape(
      'sp_A000000074',
      matrix,
      { cx: 17, cy: 6.5, r: 1 },
      { role: 'water' },
    ),
    polygonShape(
      'sp_A000000075',
      matrix,
      [
        { x: 10, y: 9 },
        { x: 12, y: 9 },
        { x: 12, y: 11 },
        { x: 10, y: 11 },
      ],
      {
        role: 'hazard',
        opacity: 0.7,
        label: 'Коллаж',
        dash: true,
        dashSpacing: 2,
      },
    ),
  ];
}

export function checkCollage(name: string, matrix: SceneMatrix): void {
  const shapes = collageShapes(matrix);
  const scale = detOf(matrix);
  const result = runBooleanOrThrow('merge', shapes);
  expectWorldResult(result);
  expect(result).toHaveLength(5);
  const report = expectStrictArcs(result);
  expect(report.polygonPoints).toBeLessThanOrEqual(8);
  expect(report.cubics).toBe(0);
  expect(
    report.arcs + report.ellipses + report.arcPrimitives,
  ).toBeGreaterThanOrEqual(3);
  if (name === 'identity') {
    expect(result.map((item) => item.kind)).toEqual([
      'ellipse',
      'polygon',
      'ellipse',
      'arc',
      'polygon',
    ]);
  }
  // z-order: крупнейшая часть первой; площади 1.5π, 4, π, 0.5π, 1 (×|det|).
  expectPartAreas(
    result,
    [1.5 * Math.PI, 4, Math.PI, 0.5 * Math.PI, 1].map((value) => value * scale),
    1e-3,
  );
  expect(oracleArea(result[0])).toBeCloseTo(1.5 * Math.PI * scale, 3);
  expect(result[0].label).toBe('Коллаж');
  expect(result.slice(1).every((item) => item.label === undefined)).toBe(true);
  expect(
    result.every(
      (item) =>
        item.role === 'hazard' &&
        item.opacity === 0.7 &&
        item.dash === true &&
        item.dashSpacing === 2,
    ),
  ).toBe(true);
  expectForm('merge', shapes, result);
  expectEllipticOn(result, [shapes[0], shapes[2], shapes[3]], matrix);
  expectArea(result, (3 * Math.PI + 5) * scale, 1e-3);
}

export function checkConcentricMerge(matrix: SceneMatrix): void {
  const outer = circleShape(
    'sp_A000000081',
    matrix,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water' },
  );
  const mid = circleShape('sp_A000000082', matrix, { cx: 8, cy: 8, r: 2 });
  const inner = circleShape(
    'sp_A000000083',
    matrix,
    { cx: 8, cy: 8, r: 1 },
    { role: 'hazard', label: 'Внутр' },
  );
  const result = runBooleanOrThrow('merge', [outer, mid, inner]);
  expectWorldResult(result);
  expect(result).toHaveLength(1);
  expectStrictArcs(result);
  expectEllipticOn(result, [outer, mid, inner], matrix);
  expectForm('merge', [outer, mid, inner], result);
  expectArea(result, 9 * Math.PI * detOf(matrix), 1e-3);
  expect(result[0]).toMatchObject({ role: 'hazard', label: 'Внутр' });
}

export function checkSubtractBaseId(): void {
  const clip = rectShape(
    'sp_A000000091',
    ROTATE_30,
    { x: 8, y: 4, w: 4, h: 8 },
    { role: 'hazard', opacity: 0.6, label: 'Клип' },
  );
  const base = circleShape(
    'sp_A000000092',
    ROTATE_30,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', opacity: 0.9, label: 'База' },
  );
  const scene = sceneOf([clip, base]);
  const before = snapshot(scene);
  const result = expectBooleanOk(
    booleanOperation(scene, {
      kind: 'subtract',
      ids: [clip.id, base.id],
      baseId: base.id,
    }),
  );
  const parts = result.scene.primitives;
  expect(parts).toHaveLength(1);
  expectWorldResult(parts);
  const report = expectStrictArcs(parts);
  // База — осевой круг на 0.5: результат-полукруг может быть готовой closed `arc`.
  expect(report.arcs + report.arcPrimitives).toBeGreaterThanOrEqual(1);
  expect(report.polygons).toBe(0);
  expectForm('subtract', [base, clip], parts);
  expectEllipticOn(parts, base, ROTATE_30);
  expectArea(parts, 4.5 * Math.PI * detOf(ROTATE_30), 1e-3);
  expect(parts[0]).toMatchObject({
    kind: 'arc',
    closed: true,
    role: 'water',
    opacity: 0.9,
    label: 'База',
  });
  expectVerticesInclude(
    parts,
    mappedPoints(ROTATE_30, [
      { x: 8, y: 5 },
      { x: 8, y: 11 },
    ]),
  );
  expect(snapshot(scene)).toBe(before);
  expect(result.scene).not.toBe(scene);
  // Неизвестная baseId — отказ без правок.
  expect(
    booleanOperation(scene, {
      kind: 'subtract',
      ids: [clip.id, base.id],
      baseId: 'sp_ZZZZZZZZZZ',
    }),
  ).toEqual({ ok: false, reason: 'invalid_operands' });
  expect(snapshot(scene)).toBe(before);
  // baseId = нижняя: вычитается круг из прямоугольника; стиль всё равно с верхней (base).
  const reversed = expectBooleanOk(
    booleanOperation(scene, {
      kind: 'subtract',
      ids: [clip.id, base.id],
      baseId: clip.id,
    }),
  );
  expectForm('subtract', [clip, base], reversed.scene.primitives);
  expectArea(
    reversed.scene.primitives,
    (32 - 4.5 * Math.PI) * detOf(ROTATE_30),
    1e-3,
  );
  expect(reversed.scene.primitives[0]).toMatchObject({
    role: 'water',
    label: 'База',
  });
}

export function checkMultiSubtract(): void {
  const base = circleShape(
    'sp_A000000093',
    ROTATE_30,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', label: 'База' },
  );
  const left = circleShape(
    'sp_A000000094',
    ROTATE_30,
    { cx: 6.5, cy: 8, r: 1 },
    { role: 'hazard', label: 'Л' },
  );
  const right = circleShape(
    'sp_A000000095',
    ROTATE_30,
    { cx: 9.5, cy: 8, r: 1 },
    { role: 'decor', label: 'П' },
  );
  const result = runBooleanOrThrow('subtract', [base, left, right]);
  expectWorldResult(result);
  expect(result).toHaveLength(1);
  const shape = result[0];
  expect(shape.kind).toBe('path');
  if (shape.kind === 'path') expect(shape.contours).toHaveLength(3);
  const report = expectStrictArcs(result);
  expect(report.arcs).toBeGreaterThanOrEqual(6);
  expect(report.polygons).toBe(0);
  expectEllipticOn(result, [base, left, right], ROTATE_30);
  expectForm('subtract', [base, left, right], result);
  expectArea(result, 7 * Math.PI * detOf(ROTATE_30), 1e-3);
  expect(shape).toMatchObject({ role: 'decor', label: 'П' });
}

export function checkStyleGroup(): void {
  const GROUP = 'grp_0000000001';
  const base = ellipseShape(
    'sp_A000000101',
    ROTATE_30,
    { cx: 8, cy: 8, rx: 3, ry: 3 },
    { role: 'floor', opacity: 0.5, label: 'Низ' },
  );
  const top = circlePathShape(
    'sp_A000000102',
    ROTATE_30,
    {
      role: 'hazard',
      opacity: 0.7,
      label: 'Верх',
      dash: true,
      dashSpacing: 3.5,
      groupId: GROUP,
    },
    { radius: 1, width: 0.5 },
  );
  const third = ellipseShape(
    'sp_A000000103',
    ROTATE_30,
    { cx: 16, cy: 4, rx: 1, ry: 0.5 },
    { role: 'decor', opacity: 1, groupId: GROUP },
  );
  const scene = sceneOf([base, top, third]);
  const before = snapshot(scene);
  const result = expectBooleanOk(
    runBooleanOnScene(scene, {
      kind: 'subtract',
      ids: [base.id, top.id],
      baseId: base.id,
    }),
  );
  const parts = result.scene.primitives;
  // Результат встаёт на место верхнего операнда; сосед-участник группы цел.
  expect(parts.map((item) => item.id)).toEqual([
    result.createdIds[0],
    third.id,
  ]);
  const [shape, neighbor] = parts;
  expect(neighbor).toBe(third);
  expectWorldScene(result.scene);
  expectWorldResult([shape]);
  const report = expectStrictArcs([shape]);
  expect(report.polygons).toBe(0);
  expect(shape).toMatchObject({
    kind: 'path',
    role: 'hazard',
    opacity: 0.7,
    label: 'Верх',
    dash: true,
    dashSpacing: 3.5,
    groupId: GROUP,
  });
  expect(shape).not.toHaveProperty('width');
  if (shape.kind === 'path') expect(shape.contours).toHaveLength(2);
  expectForm('subtract', [base, top], [shape]);
  expectEllipticOn([shape], [base, top], ROTATE_30);
  expectArea([shape], 8 * Math.PI * detOf(ROTATE_30), 1e-3);
  expect(snapshot(scene)).toBe(before);
  // Пара в группе без третьего: группа растворяется.
  const pair = expectBooleanOk(
    runBoolean('subtract', [base, top], { baseId: base.id }),
  );
  expect(pair.scene.primitives).toHaveLength(1);
  expect(pair.scene.primitives[0].groupId).toBeUndefined();
  expectForm('subtract', [base, top], pair.scene.primitives);
}

export function checkInvalidOperands(): void {
  const base = circleShape('sp_A000000111', ROTATE_30, { cx: 8, cy: 8, r: 3 });
  const rect = rectShape('sp_A000000112', ROTATE_30, {
    x: 7.5,
    y: 7.5,
    w: 1,
    h: 1,
  });
  const label: ScenePrimitive = {
    id: 'sp_A000000113',
    kind: 'label',
    x: 2,
    y: 2,
    text: 'Метка',
    opacity: 1,
  };
  const polyline = polylineShape(
    'sp_A000000114',
    ROTATE_30,
    [
      { x: 4, y: 4 },
      { x: 8, y: 8 },
    ],
    { role: 'wall' },
  );
  const openArc = openArcShape(
    'sp_A000000115',
    ROTATE_30,
    { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
    { role: 'wall' },
  );
  const openPath = pathShape('sp_A000000116', ROTATE_30, [
    {
      closed: false,
      start: { x: 4, y: 8 },
      segments: [{ type: 'L', x: 12, y: 8 }],
    },
  ]);
  const twoPointPolygon = polygonShape('sp_A000000117', ROTATE_30, [
    { x: 4, y: 4 },
    { x: 8, y: 8 },
  ]);
  const withExtra = (...extra: ScenePrimitive[]) =>
    sceneOf([base, rect, ...extra]);
  const cases: Array<[string, SceneRecord, BooleanOperationRequest]> = [
    ['одна фигура', withExtra(), { kind: 'merge', ids: [base.id] }],
    ['нет id', withExtra(), { kind: 'merge', ids: [base.id, 'sp_MISSING000'] }],
    [
      'открытая polyline',
      withExtra(polyline),
      { kind: 'merge', ids: [base.id, polyline.id] },
    ],
    [
      'открытая дуга',
      withExtra(openArc),
      { kind: 'merge', ids: [base.id, openArc.id] },
    ],
    [
      'открытый path',
      withExtra(openPath),
      { kind: 'merge', ids: [base.id, openPath.id] },
    ],
    ['метка', withExtra(label), { kind: 'subtract', ids: [base.id, label.id] }],
    [
      'polygon из 2 точек',
      withExtra(twoPointPolygon),
      { kind: 'merge', ids: [base.id, twoPointPolygon.id] },
    ],
    ['дубли ids', withExtra(), { kind: 'merge', ids: [base.id, base.id] }],
    [
      'baseId вне ids',
      withExtra(),
      { kind: 'subtract', ids: [base.id, rect.id], baseId: 'sp_ZZZZZZZZZZ' },
    ],
  ];
  for (const [name, scene, request] of cases) {
    const before = snapshot(scene);
    const result = booleanOperation(scene, request);
    expect(result, name).toEqual({ ok: false, reason: 'invalid_operands' });
    expect(snapshot(scene), name).toBe(before);
  }
}

export function checkBowtieDegenerate(matrix: SceneMatrix): void {
  // Непараллельный Т-стык — документированная политика ядра; аффинный образ
  // сохраняет его, поэтому отказ обязан быть и в мире, без правок сцены.
  const bowtie = polygonShape('sp_A000000121', matrix, [
    { x: 4, y: 4 },
    { x: 8, y: 8 },
    { x: 8, y: 4 },
    { x: 4, y: 8 },
  ]);
  const clip = rectShape('sp_A000000122', matrix, { x: 6, y: 4, w: 5, h: 5 });
  const scene = sceneOf([bowtie, clip]);
  const before = snapshot(scene);
  expect(
    booleanOperation(scene, { kind: 'merge', ids: [bowtie.id, clip.id] }),
  ).toEqual({ ok: false, reason: 'degenerate' });
  expect(snapshot(scene)).toBe(before);
}

export function checkOutOfWorld(): void {
  const base = circleShape('sp_A000000131', undefined, { cx: 8, cy: 8, r: 3 });
  const out = circleShape('sp_A000000132', matrixTranslate(18, 0), {
    cx: 8,
    cy: 8,
    r: 3,
  });
  const outScene = sceneOf([base, out]);
  const outBefore = snapshot(outScene);
  // Мировой образ out (x 23…29) вне холста: отказ маппинга (причина — его
  // отказ; strict-финал и лимиты дают numeric/limit — поведение зафиксировано).
  expect(
    booleanOperation(outScene, { kind: 'merge', ids: [base.id, out.id] }),
  ).toEqual({ ok: false, reason: 'degenerate' });
  expect(snapshot(outScene)).toBe(outBefore);
  // Результат вне холста (база вне, вычитаемое внутри неё) — тот же отказ.
  const outBase = circleShape('sp_A000000133', matrixTranslate(18, 0), {
    cx: 8,
    cy: 8,
    r: 3,
  });
  const outClip = rectShape('sp_A000000134', matrixTranslate(18, 0), {
    x: 7.5,
    y: 7.5,
    w: 1,
    h: 1,
  });
  const resOutScene = sceneOf([outBase, outClip]);
  const resOutBefore = snapshot(resOutScene);
  expect(
    booleanOperation(resOutScene, {
      kind: 'subtract',
      ids: [outClip.id, outBase.id],
      baseId: outBase.id,
    }),
  ).toEqual({ ok: false, reason: 'degenerate' });
  expect(snapshot(resOutScene)).toBe(resOutBefore);
  // Вычитаемое вне холста не входит в результат: A − B = A, результат валиден в мире.
  const parts = expectBooleanOk(
    booleanOperation(outScene, { kind: 'subtract', ids: [base.id, out.id] }),
  ).scene.primitives;
  expect(parts).toHaveLength(1);
  expectWorldResult(parts);
  expectStrictArcs(parts);
  expectForm('subtract', [base, out], parts);
  expectArea(parts, 9 * Math.PI, 1e-6);
  expect(snapshot(outScene)).toBe(outBefore);
}

export function checkLimit(): void {
  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const crockfordId = (index: number): string => {
    let value = index;
    let tail = '';
    for (let position = 0; position < 10; position += 1) {
      tail = CROCKFORD[value % 32] + tail;
      value = Math.floor(value / 32);
    }
    return `sp_${tail}`;
  };
  const labels: ScenePrimitive[] = Array.from({ length: 297 }, (_, index) => ({
    id: crockfordId(index + 10),
    kind: 'label' as const,
    x: 0.5,
    y: 0.5,
    text: 'L',
    opacity: 1,
  }));
  const base = circleShape(crockfordId(2), ROTATE_30, { cx: 8, cy: 8, r: 3 });
  const stripV = rectShape(crockfordId(3), ROTATE_30, {
    x: 7.5,
    y: 4,
    w: 1,
    h: 8,
  });
  const stripH = rectShape(crockfordId(4), ROTATE_30, {
    x: 4,
    y: 7.5,
    w: 8,
    h: 1,
  });
  const scene = sceneOf([...labels, base, stripV, stripH]);
  expect(scene.primitives).toHaveLength(300);
  const before = snapshot(scene);
  // 4 части (две полосы крест-накрест) > 3 мест в сцене (300 − 297) → limit.
  expect(
    booleanOperation(scene, {
      kind: 'subtract',
      ids: [base.id, stripV.id, stripH.id],
    }),
  ).toEqual({ ok: false, reason: 'limit' });
  expect(snapshot(scene)).toBe(before);
}

export function checkIdentity(): void {
  const localA = circleShape(
    'sp_A000000141',
    undefined,
    { cx: 8, cy: 8, r: 3 },
    { role: 'water', label: 'Круг' },
  );
  const localB = rectShape(
    'sp_A000000142',
    undefined,
    { x: 8, y: 4, w: 4, h: 8 },
    { role: 'hazard', label: 'Клин' },
  );
  const explicitA = { ...localA, matrix: IDENTITY };
  const explicitB = { ...localB, matrix: IDENTITY };
  const byLocal = runBooleanOrThrow('subtract', [localA, localB]);
  const byExplicit = runBooleanOrThrow('subtract', [explicitA, explicitB]);
  expect(withoutIds(byExplicit)).toEqual(withoutIds(byLocal));
  expectWorldResult(byLocal);
  // v7-форма: левая половина круга — closed arc 90…270, стиль с верхнего rect.
  expect(byLocal[0]).toMatchObject({
    kind: 'arc',
    closed: true,
    start: 90,
    end: 270,
    role: 'hazard',
    label: 'Клин',
  });
  expect(byLocal[0]).not.toHaveProperty('matrix');
  expectArea(byLocal, 4.5 * Math.PI, 1e-6);
  expectForm('subtract', [localA, localB], byLocal);
  // Явная identity в сцене нормализуется/принимается, результат тот же.
  const parsed = parseSceneValue(sceneOf([explicitA, explicitB]), null, false);
  const parsedResult = expectBooleanOk(
    booleanOperation(parsed, { kind: 'subtract', ids: [localA.id, localB.id] }),
  );
  expect(withoutIds(parsedResult.scene.primitives)).toEqual(
    withoutIds(byLocal),
  );
  // Кубика: merge с внутренним rect без matrix и с явной identity.
  const blobLocal = cubicBlobShape('sp_A000000143', undefined, {
    role: 'hazard',
    label: 'Топь',
  });
  const innerLocal = rectShape('sp_A000000144', undefined, {
    x: 7.5,
    y: 7.5,
    w: 1,
    h: 1,
  });
  const localMerge = runBooleanOrThrow('merge', [blobLocal, innerLocal]);
  const explicitMerge = runBooleanOrThrow('merge', [
    { ...blobLocal, matrix: IDENTITY },
    { ...innerLocal, matrix: IDENTITY },
  ]);
  expect(withoutIds(explicitMerge)).toEqual(withoutIds(localMerge));
  expectWorldResult(localMerge);
  expectStrictArcs(localMerge);
  expectForm('merge', [blobLocal, innerLocal], localMerge);
}

/** Замер 2–10 трансформированных операндов: 7 прогонов после прогрева. */
export function checkBenchmark(): void {
  const operandsTen = Array.from({ length: 10 }, (_, index) =>
    ellipseShape(`sp_D${String(index + 1).padStart(9, '0')}`, ROTATE_30, {
      cx: 4.8 + (index % 5) * 1.6,
      cy: index < 5 ? 6.9 : 9.1,
      rx: 1.4,
      ry: 0.8,
    }),
  );
  const basePerf = ellipseShape(
    'sp_D000000101',
    ROTATE_30,
    { cx: 8, cy: 8, rx: 5, ry: 4 },
    { role: 'water' },
  );
  const holesPerf = Array.from({ length: 9 }, (_, index) =>
    circleShape(`sp_D${String(index + 111).padStart(9, '0')}`, ROTATE_30, {
      cx: 6 + (index % 3) * 2,
      cy: 6 + Math.floor(index / 3) * 2,
      r: 0.6,
    }),
  );
  const circlesTwo = [
    circleShape('sp_D000000201', ROTATE_30, { cx: 8, cy: 8, r: 3 }),
    circleShape('sp_D000000202', ROTATE_30, { cx: 11, cy: 8, r: 3 }),
  ];
  const scenarios: Array<[string, () => ReturnType<typeof runBoolean>]> = [
    ['merge 2 круга', () => runBoolean('merge', circlesTwo)],
    ['merge 10 эллипсов (2 ряда)', () => runBoolean('merge', operandsTen)],
    [
      'subtract 10: база + 9 дыр',
      () => runBoolean('subtract', [basePerf, ...holesPerf]),
    ],
  ];
  const lines = ['замер 2–10 операндов (7 прогонов после прогрева):'];
  let worstMedian = 0;
  let worstMax = 0;
  for (const [name, run] of scenarios) {
    const first = expectBooleanOk(run());
    expectWorldResult(first.scene.primitives);
    const timing = measureRuns(7, () => {
      expect(run().ok).toBe(true);
    });
    worstMedian = Math.max(worstMedian, timing.medianMs);
    worstMax = Math.max(worstMax, timing.maxMs);
    lines.push(
      `  ${name}: медиана ${timing.medianMs.toFixed(1)} мс, максимум ${timing.maxMs.toFixed(1)} мс`,
    );
  }
  console.log(lines.join('\n'));
  // Мягкие стражи зависания/деградации; фактические цифры — в отчёте этапа.
  expect(worstMedian, `медиана ${worstMedian.toFixed(1)} мс`).toBeLessThan(
    2000,
  );
  expect(worstMax, `максимум ${worstMax.toFixed(1)} мс`).toBeLessThan(5000);
  const ten = expectBooleanOk(runBoolean('merge', operandsTen)).scene
    .primitives;
  expect(ten).toHaveLength(2);
  expectStrictArcs(ten);
  expectForm('merge', operandsTen, ten);
  const subtracted = expectBooleanOk(
    runBoolean('subtract', [basePerf, ...holesPerf]),
  ).scene.primitives;
  expect(subtracted).toHaveLength(1);
  const subReport = expectStrictArcs(subtracted);
  expect(subReport.arcs).toBeGreaterThanOrEqual(20);
  expect(subReport.polygons).toBe(0);
  expect(subtracted[0].kind === 'path' && subtracted[0].contours).toHaveLength(
    10,
  );
  expectForm('subtract', [basePerf, ...holesPerf], subtracted);
  expectArea(subtracted, 16.76 * Math.PI * detOf(ROTATE_30), 2e-3);
  expect(oracleTotalArea(circlesTwo)).toBeCloseTo(
    18 * Math.PI * detOf(ROTATE_30),
    6,
  );
}

// ─── Сценарии аффинного корпуса ножа ────────────────────────────────────────
// Мировые ожидания — только через `affine-oracle.ts`: длины/площади/концы
// считаются по мировой параметризации, membership — через M⁻¹; публичный API
// ножа (`splitClosedPrimitivesByLine`, таргетинг, `isKnifeEligible`) — как есть.

/** Длина волны/периметра части по оракулу. */
function partLength(part: ScenePrimitive): number {
  return oracleBoundaryLength(part);
}

/** Подпись — у части с максимальной длиной (при равенстве — у любой из них). */
function expectLabelOnLongest(
  parts: readonly SceneShapePrimitive[],
  label: string,
): void {
  const labeled = parts.filter((part) => part.label === label);
  expect(labeled).toHaveLength(1);
  const longest = Math.max(...parts.map(partLength));
  expect(partLength(labeled[0])).toBeGreaterThanOrEqual(longest - 2e-2);
}

/** Подпись — у части с максимальной площадью (при равенстве — у любой). */
function expectLabelOnLargest(
  parts: readonly SceneShapePrimitive[],
  label: string,
): void {
  const labeled = parts.filter((part) => part.label === label);
  expect(labeled).toHaveLength(1);
  const largest = Math.max(...parts.map((part) => oracleArea(part)));
  expect(oracleArea(labeled[0])).toBeGreaterThanOrEqual(largest - 2e-4);
}

/**
 * Части-стены лежат на границе исходной стены: каждая точка сэмпла результата
 * близка к границе операнда (иначе нож нарисовал бы «свою» геометрию).
 */
function expectOpenPartsOnBoundary(
  parts: readonly ScenePrimitive[],
  wall: ScenePrimitive,
): void {
  for (const part of parts) {
    for (const { points } of oracleSampleWorld(part, 24)) {
      for (const point of points) {
        const distance = oracleDistanceToBoundary(wall, point, 160);
        expect(
          distance,
          `точка (${point.x.toFixed(3)}, ${point.y.toFixed(3)}) не на стене`,
        ).toBeLessThan(0.03);
      }
    }
  }
}

/**
 * Заливка разрезана на части без потерь: точка внутри операнда (вдали от
 * линии разреза) принадлежит ровно одной части, снаружи — ни одной.
 */
function expectFillPartition(
  parts: readonly ScenePrimitive[],
  operand: ScenePrimitive,
  matrix: SceneMatrix | undefined,
  localProbes: readonly ScenePoint[],
): void {
  for (const probe of localProbes) {
    const world = matrix === undefined ? probe : matrixMap(matrix, probe);
    const expected = oracleContainsPoint(operand, world);
    const count = parts.filter((part) =>
      oracleContainsPoint(part, world),
    ).length;
    expect(
      count,
      `точка (${probe.x}, ${probe.y}): частей ${count}, ожидалось ${expected ? 1 : 0}`,
    ).toBe(expected ? 1 : 0);
  }
}

/** Точки-пробы для «Окна» заливки: kept → 1 часть, вырезано/снаружи → 0. */
function expectWindowProbes(
  parts: readonly ScenePrimitive[],
  matrix: SceneMatrix | undefined,
  probes: ReadonlyArray<readonly [number, number, 0 | 1]>,
): void {
  for (const [x, y, expected] of probes) {
    const world = matrix === undefined ? { x, y } : matrixMap(matrix, { x, y });
    const count = parts.filter((part) =>
      oracleContainsPoint(part, world),
    ).length;
    expect(
      count,
      `точка (${x}, ${y}): частей ${count}, ожидалось ${expected}`,
    ).toBe(expected);
  }
}

/** Локальная полуширина мировой полосы `windowSize` вдоль локальной оси X. */
function localHalfWidth(
  matrix: SceneMatrix | undefined,
  windowSize: number,
): number {
  const [a, b, c, d] = matrix ?? ORACLE_IDENTITY;
  const along = Math.hypot(a, b);
  const det = Math.abs(a * d - b * c);
  return (windowSize / 2) * (along / det);
}

// ── Split стен ──

type WallKind = 'circle' | 'ellipse' | 'arc' | 'rect' | 'circlePath' | 'cubic';

const WALL_SPECS: Record<
  WallKind,
  { width: number; opacity: number; dash: boolean; dashSpacing?: number }
> = {
  circle: { width: 0.24, opacity: 0.8, dash: true, dashSpacing: 2 },
  ellipse: { width: 0.24, opacity: 0.8, dash: true, dashSpacing: 2 },
  arc: { width: 0.4, opacity: 1, dash: false },
  rect: { width: 0.24, opacity: 0.6, dash: true, dashSpacing: 3 },
  circlePath: { width: 0.4, opacity: 1, dash: false },
  cubic: { width: 0.4, opacity: 1, dash: false },
};

function makeWall(
  kind: WallKind,
  matrix: SceneMatrix | undefined,
): SceneShapePrimitive {
  switch (kind) {
    case 'circle':
      return wallCircle('sp_K000000001', matrix);
    case 'ellipse':
      return wallEllipse('sp_K000000002', matrix);
    case 'arc':
      return wallArc('sp_K000000003', matrix);
    case 'rect':
      return wallRect('sp_K000000004', matrix);
    case 'circlePath':
      return wallCirclePath('sp_K000000005', matrix);
    default:
      return wallCubic('sp_K000000006', matrix);
  }
}

function expectWallStyle(
  parts: readonly SceneShapePrimitive[],
  kind: WallKind,
  label: string,
): void {
  const spec = WALL_SPECS[kind];
  for (const part of parts) {
    expect(part.role).toBe('wall');
    expect(part.opacity).toBe(spec.opacity);
    if (spec.dash) {
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(spec.dashSpacing);
    }
    expect((part as { width?: number }).width).toBe(spec.width);
  }
  expectLabelOnLongest(parts, label);
}

export function checkWallSplit(
  kind: WallKind,
  matrix: SceneMatrix | undefined,
): void {
  const wall = makeWall(kind, matrix);
  const segment = worldSegment(matrix, 8, 4, 8, 12);
  const result = splitShape(wall, segment.a, segment.b);
  expect(result, `${kind}: null`).not.toBeNull();
  expect(result!.failure).toBeUndefined();
  const parts = createdShapes(result!);
  expect(parts).toHaveLength(2);
  expectWorldResult(parts);
  expectStrictArcs(parts);
  expectOpenPartsOnBoundary(parts, wall);
  expectWallStyle(parts, kind, wall.label ?? '');
  const cutStart = worldPoint(matrix, 8, kind === 'ellipse' ? 6 : 5);
  const cutEnd = worldPoint(matrix, 8, kind === 'ellipse' ? 10 : 11);
  if (kind === 'arc') {
    // Открытая дуга: разрез в верхней точке; концы — концы дуги и разрез.
    const cut = worldPoint(matrix, 8, 6);
    expectOpenEndpoints(
      parts,
      [worldPoint(matrix, 4, 8), cut, cut, worldPoint(matrix, 12, 8)],
      2e-2,
    );
    const frame = { cx: 8, cy: 8, rx: 4, ry: 2 };
    expectPartLengths(
      parts,
      [
        oracleEllipseArcLength(frame, matrix ?? ORACLE_IDENTITY, 180, 270),
        oracleEllipseArcLength(frame, matrix ?? ORACLE_IDENTITY, 270, 360),
      ],
      5e-3,
    );
    expectEllipticOn(parts, wall, matrix ?? ORACLE_IDENTITY);
  } else if (kind === 'circle' || kind === 'ellipse' || kind === 'circlePath') {
    const frame =
      kind === 'ellipse'
        ? { cx: 8, cy: 8, rx: 4, ry: 2 }
        : { cx: 8, cy: 8, rx: 3, ry: 3 };
    expectOpenEndpoints(parts, [cutStart, cutEnd, cutStart, cutEnd], 2e-2);
    expectPartLengths(
      parts,
      [
        oracleEllipseArcLength(frame, matrix ?? ORACLE_IDENTITY, 90, 270),
        oracleEllipseArcLength(frame, matrix ?? ORACLE_IDENTITY, 270, 450),
      ],
      5e-3,
    );
    expectEllipticOn(parts, wall, matrix ?? ORACLE_IDENTITY);
  } else {
    // Прямоугольная и C-стена: половины равны (центральная симметрия).
    const total = oracleBoundaryLength(wall);
    expectOpenEndpoints(parts, [cutStart, cutEnd, cutStart, cutEnd], 2e-2);
    expectPartLengths(parts, [total / 2, total / 2], 5e-3);
    if (kind === 'rect') {
      expectVerticesInclude(
        parts,
        mappedPoints(matrix ?? ORACLE_IDENTITY, [
          { x: 4, y: 5 },
          { x: 12, y: 5 },
          { x: 12, y: 11 },
          { x: 4, y: 11 },
        ]),
        2e-2,
      );
    } else {
      expectCubicsOn(parts, wall, matrix ?? ORACLE_IDENTITY);
    }
  }
}

// ── Split заливок ──

type FillKind =
  'circle' | 'rect' | 'trapezoid' | 'closedArc' | 'circlePath' | 'cubic';

function makeFill(
  kind: FillKind,
  matrix: SceneMatrix | undefined,
): SceneShapePrimitive {
  switch (kind) {
    case 'circle':
      return fillCircle('sp_K000000011', matrix);
    case 'rect':
      return fillRect('sp_K000000012', matrix);
    case 'trapezoid':
      return fillTrapezoid('sp_K000000013', matrix);
    case 'closedArc':
      return fillClosedArc('sp_K000000014', matrix);
    case 'circlePath':
      return fillCirclePath('sp_K000000015', matrix);
    default:
      return fillCubic('sp_K000000016', matrix);
  }
}

const FILL_PROBES: Record<string, ScenePoint[]> = {
  horizontal: [
    { x: 6.5, y: 6.5 },
    { x: 9.5, y: 6.5 },
    { x: 6.5, y: 9.5 },
    { x: 9.5, y: 9.5 },
    { x: 2, y: 2 },
    { x: 14, y: 8 },
    { x: 8, y: 2 },
    { x: 8, y: 14 },
  ],
  vertical: [
    { x: 6.5, y: 6.5 },
    { x: 9.5, y: 6.5 },
    { x: 6.5, y: 7.5 },
    { x: 9.5, y: 7.5 },
    { x: 2, y: 2 },
    { x: 14, y: 8 },
    { x: 8, y: 2 },
    { x: 8, y: 14 },
  ],
};

export function checkFillSplit(
  kind: FillKind,
  matrix: SceneMatrix | undefined,
): void {
  const fill = makeFill(kind, matrix);
  const vertical = kind === 'closedArc' || kind === 'cubic';
  const segment = vertical
    ? worldSegment(matrix, 8, 4, 8, 12)
    : worldSegment(matrix, 0, 8, 16, 8);
  const identity = matrix === undefined || matrix === IDENTITY;
  const result = splitShape(fill, segment.a, segment.b);
  expect(result, `${kind}: null`).not.toBeNull();
  expect(result!.failure).toBeUndefined();
  const parts = createdShapes(result!);
  expect(parts).toHaveLength(2);
  expectWorldResult(parts);
  const report = expectStrictArcs(parts);
  expect(report.polygons).toBe(0);
  const scale = matrix === undefined ? 1 : detOf(matrix);
  const blobArea = oracleArea(fill);
  const expectedAreas: number[] = [];
  if (kind === 'circle' || kind === 'circlePath') {
    expectedAreas.push(4.5 * Math.PI * scale, 4.5 * Math.PI * scale);
    expectEllipticOn(parts, fill, matrix ?? ORACLE_IDENTITY);
  } else if (kind === 'closedArc') {
    expectedAreas.push(2.25 * Math.PI * scale, 2.25 * Math.PI * scale);
    expectEllipticOn(parts, fill, matrix ?? ORACLE_IDENTITY);
  } else if (kind === 'cubic') {
    expectedAreas.push(blobArea / 2, blobArea / 2);
    expect(report.cubics).toBeGreaterThanOrEqual(4);
    expectCubicsOn(parts, fill, matrix ?? ORACLE_IDENTITY);
  } else if (kind === 'rect') {
    expectedAreas.push(24 * scale, 24 * scale);
    expect(report.arcs).toBe(0);
  } else {
    // Трапеция: identity-путь старой прямой заливки привязывает концы разреза к
    // 0.5 (площади 14/15), мировой путь — точные 14.4/15.6 × |det|.
    if (identity) expectedAreas.push(14, 15);
    else expectedAreas.push(14.4 * scale, 15.6 * scale);
    expect(report.arcs).toBe(0);
  }
  expectPartAreas(parts, expectedAreas, 5e-4);
  expectFillPartition(
    parts,
    fill,
    matrix,
    FILL_PROBES[vertical ? 'vertical' : 'horizontal'],
  );
  expectLabelOnLargest(parts, fill.label ?? '');
  // Стиль/группа/width: как в v7 (width у path-заливки не теряется, у остальных нет).
  const expectedGroup = fill.groupId;
  for (const part of parts) {
    expect(part.role).toBe(fill.role);
    expect(part.opacity).toBe(fill.opacity);
    expect(part.groupId).toBe(expectedGroup);
    if (fill.dash) {
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(fill.dashSpacing);
    }
    if (kind === 'cubic') expect((part as { width?: number }).width).toBe(0.4);
    else expect(part).not.toHaveProperty('width');
  }
  // Точные концы разреза — вершины частей.
  const cuts: ScenePoint[] = vertical
    ? kind === 'closedArc'
      ? [
          { x: 8, y: 5 },
          { x: 8, y: 8 },
          { x: 5, y: 8 },
          { x: 11, y: 8 },
        ]
      : [
          { x: 8, y: 5 },
          { x: 8, y: 11 },
        ]
    : kind === 'circle' || kind === 'circlePath'
      ? [
          { x: 5, y: 8 },
          { x: 11, y: 8 },
        ]
      : kind === 'rect'
        ? [
            { x: 4, y: 8 },
            { x: 12, y: 8 },
          ]
        : [
            { x: 4.8, y: 8 },
            { x: 11.2, y: 8 },
          ];
  const mappedCuts = mappedPoints(matrix ?? ORACLE_IDENTITY, cuts);
  if (identity && kind === 'trapezoid') {
    expectVerticesInclude(
      parts,
      [
        { x: 5, y: 8 },
        { x: 11, y: 8 },
      ],
      2e-2,
    );
  } else {
    expectVerticesInclude(parts, mappedCuts, 2e-3);
  }
}

// ── Window: стены и заливки ──

export function checkWindowWall(
  kind: WallKind,
  matrix: SceneMatrix | undefined,
  windowSize: number,
): void {
  const wall = makeWall(kind, matrix);
  const frame =
    kind === 'ellipse' || kind === 'arc'
      ? { cx: 8, cy: 8, rx: 4, ry: 2 }
      : { cx: 8, cy: 8, rx: 3, ry: 3 };
  const identityMatrix = matrix ?? ORACLE_IDENTITY;
  let segment: { a: ScenePoint; b: ScenePoint };
  let crossingsLocal: ScenePoint[];
  if (kind === 'arc') {
    segment = worldSegment(matrix, 8, 4, 8, 6);
    crossingsLocal = [{ x: 8, y: 6 }];
  } else if (kind === 'cubic') {
    segment = worldSegment(matrix, 8, 4, 8, 12);
    crossingsLocal = [
      { x: 8, y: 5 },
      { x: 8, y: 11 },
    ];
  } else if (kind === 'rect') {
    segment = worldSegment(matrix, 2, 7, 14, 7);
    crossingsLocal = [
      { x: 4, y: 7 },
      { x: 12, y: 7 },
    ];
  } else {
    segment = worldSegment(matrix, 2, 7, 14, 7);
    crossingsLocal = [
      { x: 8 - Math.sqrt(8), y: 7 },
      { x: 8 + Math.sqrt(8), y: 7 },
    ];
  }
  const result = splitShape(wall, segment.a, segment.b, {
    mode: 'window',
    windowSize,
  });
  expect(result, `${kind}: null`).not.toBeNull();
  expect(result!.failure).toBeUndefined();
  const parts = createdShapes(result!);
  expect(parts).toHaveLength(2);
  expectWorldResult(parts);
  expectStrictArcs(parts);
  expectOpenPartsOnBoundary(parts, wall);
  expectWallStyle(parts, kind, wall.label ?? '');
  // Длина выреза по оракулу: полный контур минус сумма длин частей = w на
  // каждое пересечение (2w у замкнутой стены, w у открытой дуги).
  const total = oracleBoundaryLength(wall);
  const remaining = parts.reduce(
    (sum, part) => sum + oracleBoundaryLength(part),
    0,
  );
  const removed = (kind === 'arc' ? 1 : 2) * windowSize;
  expect(total - remaining, `${kind}: длина выреза`).toBeCloseTo(removed, 2);
  // Точные концы проёма: шаг по мировой границе на w/2 в обе стороны.
  const crossings = crossingsLocal.map((point) =>
    matrix === undefined ? point : matrixMap(matrix, point),
  );
  const expectedEnds: ScenePoint[] = [];
  for (const crossing of crossings) {
    expectedEnds.push(
      oracleWalkBoundary(wall, crossing, windowSize / 2, 1),
      oracleWalkBoundary(wall, crossing, windowSize / 2, -1),
    );
  }
  // Открытая дуга: кроме концов проёма остаются концы самой дуги.
  if (kind === 'arc') {
    expectedEnds.push(worldPoint(matrix, 4, 8), worldPoint(matrix, 12, 8));
  }
  expectOpenEndpoints(parts, expectedEnds, 2e-2);
  // Индивидуальные длины частей там, где дуга параметризуется углом.
  if (
    kind === 'circle' ||
    kind === 'circlePath' ||
    kind === 'ellipse' ||
    kind === 'arc'
  ) {
    if (kind === 'arc') {
      const left = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        270,
        windowSize / 2,
        -1,
      );
      const right = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        270,
        windowSize / 2,
        1,
      );
      expectPartLengths(
        parts,
        [
          oracleEllipseArcLength(frame, identityMatrix, 180, left),
          oracleEllipseArcLength(frame, identityMatrix, right, 360),
        ],
        2e-2,
      );
    } else {
      const delta0 = Math.atan2(1, Math.sqrt(8)) * (180 / Math.PI);
      const c1 = 180 + delta0;
      const c2 = 360 - delta0;
      const before1 = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        c1,
        windowSize / 2,
        -1,
      );
      const after1 = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        c1,
        windowSize / 2,
        1,
      );
      const before2 = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        c2,
        windowSize / 2,
        -1,
      );
      const after2 = oracleAngleAtArcLength(
        frame,
        identityMatrix,
        c2,
        windowSize / 2,
        1,
      );
      expectPartLengths(
        parts,
        [
          oracleEllipseArcLength(frame, identityMatrix, after1, before2),
          oracleEllipseArcLength(frame, identityMatrix, after2, before1 + 360),
        ],
        2e-2,
      );
    }
    expectEllipticOn(parts, wall, identityMatrix);
  } else if (kind === 'cubic') {
    expectCubicsOn(parts, wall, identityMatrix);
  }
}

export function checkWindowFill(
  kind: 'circle' | 'circlePath' | 'rect' | 'trapezoid' | 'closedArc',
  matrix: SceneMatrix | undefined,
  windowSize: number,
): void {
  const fill = makeFill(kind, matrix);
  const closedArc = kind === 'closedArc';
  const segment = closedArc
    ? worldSegment(matrix, 0, 7, 16, 7)
    : worldSegment(matrix, 0, 8, 16, 8);
  const identity = matrix === undefined || matrix === IDENTITY;
  const identityMatrix = matrix ?? ORACLE_IDENTITY;
  const scale = identity ? 1 : detOf(identityMatrix);
  const half = localHalfWidth(matrix, windowSize);
  const result = splitShape(fill, segment.a, segment.b, {
    mode: 'window',
    windowSize,
  });
  expect(result, `${kind}: null`).not.toBeNull();
  expect(result!.failure).toBeUndefined();
  const parts = createdShapes(result!);
  expect(parts).toHaveLength(2);
  expectWorldResult(parts);
  const report = expectStrictArcs(parts);
  expect(report.cubics).toBe(0);
  let expectedAreas: number[];
  let cuts: ScenePoint[];
  if (kind === 'circle' || kind === 'circlePath') {
    const each = ((9 * Math.PI - circleStrip(3, half)) * scale) / 2;
    expectedAreas = [each, each];
    const r = Math.sqrt(9 - half * half);
    cuts = [
      { x: 8 - r, y: 8 - half },
      { x: 8 + r, y: 8 - half },
      { x: 8 - r, y: 8 + half },
      { x: 8 + r, y: 8 + half },
    ];
    expectEllipticOn(parts, fill, identityMatrix);
  } else if (kind === 'rect') {
    const each =
      24 * scale -
      8 * (windowSize / 2) * Math.hypot(identityMatrix[0], identityMatrix[1]);
    expectedAreas = [each, each];
    cuts = [
      { x: 4, y: 8 - half },
      { x: 12, y: 8 - half },
      { x: 4, y: 8 + half },
      { x: 12, y: 8 + half },
    ];
    expect(report.arcs).toBe(0);
  } else if (kind === 'trapezoid') {
    const profile = (y: number): number =>
      8 * (y - 6) - 0.4 * (y - 6) * (y - 6);
    expectedAreas = [
      profile(8 - half) * scale,
      (30 - profile(8 + half)) * scale,
    ];
    const edge = (y: number, side: 'left' | 'right'): number =>
      side === 'left' ? 4 + 0.4 * (y - 6) : 12 - 0.4 * (y - 6);
    cuts = [
      { x: edge(8 - half, 'left'), y: 8 - half },
      { x: edge(8 - half, 'right'), y: 8 - half },
      { x: edge(8 + half, 'left'), y: 8 + half },
      { x: edge(8 + half, 'right'), y: 8 + half },
    ];
    expect(report.arcs).toBe(0);
  } else {
    // Верхняя половина круга с хордой; вырез y ∈ [7−half, 7+half].
    const arcF = (u: number): number =>
      u * Math.sqrt(9 - u * u) + 9 * Math.asin(u / 3);
    const cap = (arcF(7 - half - 8) - arcF(-3)) * scale;
    const sliver = half < 1 ? (0 - arcF(7 + half - 8)) * scale : 0;
    expectedAreas = half < 1 ? [cap, sliver] : [cap];
    const rCap = Math.sqrt(9 - (1 + half) * (1 + half));
    const rSliver = Math.sqrt(9 - (1 - half) * (1 - half));
    cuts = [
      { x: 8 - rCap, y: 7 - half },
      { x: 8 + rCap, y: 7 - half },
      { x: 5, y: 8 },
      { x: 11, y: 8 },
      { x: 8 - rSliver, y: 7 + half },
      { x: 8 + rSliver, y: 7 + half },
    ];
    expectEllipticOn(parts, fill, identityMatrix);
  }
  if (expectedAreas.length === 1) {
    // Полоса у хорды съела нижний слой: остаётся только верхняя шапка.
    expectPartAreas(parts, expectedAreas, 5e-4);
  } else {
    expectPartAreas(parts, expectedAreas, 5e-4);
  }
  expectLabelOnLargest(parts, fill.label ?? '');
  expectVerticesInclude(parts, mappedPoints(identityMatrix, cuts), 2e-3);
  if (closedArc) {
    expectWindowProbes(parts, matrix, [
      [8, 5.8, 1],
      [8, 7.8, 1],
      [8, 7, 0],
      [8, 9, 0],
    ]);
  } else if (kind === 'trapezoid') {
    expectWindowProbes(parts, matrix, [
      [8, 6.2, 1],
      [8, 10.3, 1],
      [8, 8, 0],
      [2, 2, 0],
    ]);
  } else {
    expectWindowProbes(parts, matrix, [
      [8, 5.3, 1],
      [8, 10.7, 1],
      [8, 8, 0],
      [2, 2, 0],
    ]);
  }
  for (const part of parts) {
    expect(part.role).toBe(fill.role);
    expect(part.opacity).toBe(fill.opacity);
    if (fill.groupId !== undefined) expect(part.groupId).toBe(fill.groupId);
    if (fill.dash) {
      expect(part.dash).toBe(true);
      expect(part.dashSpacing).toBe(fill.dashSpacing);
    }
    expect(part).not.toHaveProperty('width');
  }
  if (identity && (kind === 'rect' || kind === 'trapezoid')) {
    // Старые прямые заливки на сетке отдают polygon; наклонная полоса — path L.
    if (kind === 'rect')
      expect(parts.every((part) => part.kind === 'polygon')).toBe(true);
  }
}

// ── Таргетинг, ошибки, identity-регресс, замер ножа ──

export function checkKnifeTargeting(): void {
  const circleFill = ellipseShape(
    'sp_T000000001',
    ROTATE_30,
    { cx: 8, cy: 8, rx: 3, ry: 3 },
    { role: 'water' },
  );
  const door = rectShape(
    'sp_T000000002',
    ROTATE_30,
    { x: 4, y: 5, w: 8, h: 6 },
    { role: 'door' },
  );
  const wall = ellipseShape(
    'sp_T000000003',
    ROTATE_30,
    { cx: 8, cy: 8, rx: 3, ry: 3 },
    { role: 'wall' },
  );
  const farArc = openArcShape(
    'sp_T000000004',
    ROTATE_30,
    { cx: 8, cy: 12, rx: 4, ry: 2, start: 180, end: 360 },
    { role: 'wall' },
  );
  const openWall = polylineShape(
    'sp_T000000005',
    ROTATE_30,
    [
      { x: 14, y: 10 },
      { x: 17, y: 11 },
    ],
    { role: 'wall' },
  );
  const notWallPath = pathShape(
    'sp_T000000006',
    ROTATE_30,
    [
      {
        closed: false,
        start: { x: 14, y: 10 },
        segments: [{ type: 'L', x: 17, y: 11 }],
      },
    ],
    { role: 'floor' },
  );
  const label: ScenePrimitive = {
    id: 'sp_T000000007',
    kind: 'label',
    x: 20,
    y: 2,
    text: 'Метка',
    opacity: 1,
  };
  const circlePath = circlePathShape(
    'sp_T000000008',
    ROTATE_30,
    { role: 'water' },
    { radius: 2 },
  );
  const cube = cubicBlobShape('sp_T000000009', ROTATE_30, { role: 'hazard' });
  const scene = sceneOf([
    circleFill,
    door,
    wall,
    farArc,
    openWall,
    notWallPath,
    label,
    circlePath,
    cube,
  ]);
  // Разрез — образ локальной прямой y=8 под ROTATE_30.
  const hit = worldSegment(ROTATE_30, 0, 8, 16, 8);
  const closedIds = closedPrimitiveIdsCrossedBySegment(scene, hit.a, hit.b);
  expect(closedIds).toEqual([
    circleFill.id,
    door.id,
    wall.id,
    circlePath.id,
    cube.id,
  ]);
  // Split: замкнутые + пересечённые стены; далёкая дуга, открытые не-стены и метка не задеты.
  expect(knifePrimitiveIdsCrossedBySegment(scene, hit.a, hit.b)).toEqual([
    circleFill.id,
    door.id,
    wall.id,
    circlePath.id,
    cube.id,
  ]);
  // Window: стены + заливки; дверь — не заливка и не стена (роль door), исключена.
  expect(
    knifePrimitiveIdsCrossedBySegment(scene, hit.a, hit.b, { mode: 'window' }),
  ).toEqual([circleFill.id, wall.id, circlePath.id, cube.id]);
  // Конец отрезка внутри контура тоже считается пересечением.
  const fromOutsideToCenter = worldSegment(ROTATE_30, 0, 8, 8, 8);
  expect(
    closedPrimitiveIdsCrossedBySegment(
      scene,
      fromOutsideToCenter.a,
      fromOutsideToCenter.b,
    ),
  ).toEqual([circleFill.id, door.id, wall.id, circlePath.id, cube.id]);
  // Промах: локальная прямая y=3 не задевает ни одну фигуру.
  const miss = worldSegment(ROTATE_30, 2, 3, 14, 3);
  expect(closedPrimitiveIdsCrossedBySegment(scene, miss.a, miss.b)).toEqual([]);
  expect(knifePrimitiveIdsCrossedBySegment(scene, miss.a, miss.b)).toEqual([]);
  expect(
    knifePrimitiveIdsCrossedBySegment(scene, miss.a, miss.b, {
      mode: 'window',
    }),
  ).toEqual([]);
  // Вырожденный отрезок — пустой таргетинг.
  expect(closedPrimitiveIdsCrossedBySegment(scene, hit.a, hit.a)).toEqual([]);
  expect(
    knifePrimitiveIdsCrossedBySegment(scene, { x: Number.NaN, y: 0 }, hit.b),
  ).toEqual([]);
}

export function checkKnifeEligibility(): void {
  const cases: Array<[ScenePrimitive, boolean, boolean]> = [
    [fillCircle('sp_E000000001', ROTATE_30), true, true],
    [fillCubic('sp_E000000002', ROTATE_30), true, true],
    [wallCircle('sp_E000000003', ROTATE_30), true, true],
    [wallArc('sp_E000000004', ROTATE_30), true, true],
    [wallCubic('sp_E000000005', ROTATE_30), true, true],
    [
      rectShape(
        'sp_E000000006',
        ROTATE_30,
        { x: 4, y: 5, w: 8, h: 6 },
        { role: 'door' },
      ),
      true,
      false,
    ],
    [
      openArcShape(
        'sp_E000000007',
        ROTATE_30,
        { cx: 8, cy: 8, rx: 3, ry: 3, start: 180, end: 360 },
        { role: 'floor' },
      ),
      false,
      false,
    ],
    [
      polylineShape(
        'sp_E000000008',
        ROTATE_30,
        [
          { x: 4, y: 4 },
          { x: 8, y: 8 },
        ],
        { role: 'wall' },
      ),
      true,
      true,
    ],
    [
      polylineShape(
        'sp_E000000009',
        ROTATE_30,
        [
          { x: 4, y: 4 },
          { x: 8, y: 8 },
        ],
        { role: 'floor' },
      ),
      false,
      false,
    ],
    [
      {
        id: 'sp_E000000010',
        kind: 'label',
        x: 2,
        y: 2,
        text: 'Метка',
        opacity: 1,
      },
      false,
      false,
    ],
  ];
  for (const [primitive, split, window] of cases) {
    expect(isKnifeEligible(primitive, 'split'), `${primitive.id}: split`).toBe(
      split,
    );
    expect(
      isKnifeEligible(primitive, 'window'),
      `${primitive.id}: window`,
    ).toBe(window);
  }
}

export function checkKnifeErrors(): void {
  const circle = fillCircle('sp_K000000021', ROTATE_30);
  const wall = wallCircle('sp_K000000022', ROTATE_30);
  const cut = worldSegment(ROTATE_30, 0, 8, 16, 8);
  // Вырожденный/нечисловой отрезок, пустые ids, промах — null.
  expect(splitShape(circle, cut.a, cut.a)).toBeNull();
  expect(splitShape(circle, { x: Number.NaN, y: 8 }, cut.b)).toBeNull();
  expect(
    splitShape(circle, cut.a, { x: Number.POSITIVE_INFINITY, y: 8 }),
  ).toBeNull();
  expect(
    splitClosedPrimitivesByLine(sceneOf([circle]), [], cut.a, cut.b),
  ).toBeNull();
  // Касание: локальная прямая y=5 касается круга r=3 — разрез не делит фигуру.
  const tangent = worldSegment(ROTATE_30, 2, 5, 14, 5);
  expect(splitShape(wall, tangent.a, tangent.b)).toBeNull();
  expect(splitShape(circle, tangent.a, tangent.b)).toBeNull();
  // Промах.
  const miss = worldSegment(ROTATE_30, 2, 3, 14, 3);
  expect(splitShape(wall, miss.a, miss.b)).toBeNull();
  expect(
    splitShape(wall, miss.a, miss.b, { mode: 'window', windowSize: 2 }),
  ).toBeNull();
  // Частичный no-op: режется только круг, непересечённый rect остаётся тем же объектом.
  const untouched = rectShape('sp_K000000023', ROTATE_30, {
    x: 14,
    y: 2,
    w: 2,
    h: 2,
  });
  const scene = sceneOf([circle, untouched]);
  const before = snapshot(scene);
  const partial = splitOnScene(scene, [circle.id, untouched.id], cut.a, cut.b);
  expect(partial).not.toBeNull();
  expect(partial!.failure).toBeUndefined();
  expect(partial!.cutIds).toEqual([circle.id]);
  expect(partial!.scene.primitives).toHaveLength(3);
  expect(
    partial!.scene.primitives.filter((item) => item.id === untouched.id)[0],
  ).toBe(untouched);
  expect(snapshot(scene)).toBe(before);
  expectWorldScene(partial!.scene);
  // Геометрический сбой: открытая дуга, у которой полный мировой эллипс вне
  // холста, не выражается strict-A; операция отменяется целиком, без
  // частичного разреза круга и без правок сцены.
  const badArc = openArcShape(
    'sp_K000000024',
    matrixTranslate(-12, 0),
    { cx: 12, cy: 8, rx: 12, ry: 8, start: 300, end: 420, width: 0.5 },
    { role: 'wall' },
  );
  const badScene = sceneOf([circle, badArc]);
  const badBefore = snapshot(badScene);
  const failed = splitClosedPrimitivesByLine(
    badScene,
    [circle.id, badArc.id],
    { x: 2, y: 8 },
    { x: 14, y: 8 },
  );
  expect(failed).not.toBeNull();
  expect(failed!.failure).toBe('geometry');
  expect(failed!.createdIds).toEqual([]);
  expect(failed!.cutIds).toEqual([]);
  expect(failed!.scene).toBe(badScene);
  expect(snapshot(badScene)).toBe(badBefore);
  // Только метка — резать нечего.
  const label: ScenePrimitive = {
    id: 'sp_K000000025',
    kind: 'label',
    x: 4,
    y: 4,
    text: 'Метка',
    opacity: 1,
  };
  expect(splitShape(label, cut.a, cut.b)).toBeNull();
}

export function checkKnifeIdentity(): void {
  // Явная identity и отсутствие matrix дают один результат; форма — v7.
  const pairs: Array<{
    local: ScenePrimitive;
    explicit: ScenePrimitive;
    a: ScenePoint;
    b: ScenePoint;
    options?: KnifeOptions;
  }> = [
    {
      local: wallCircle('sp_I000000001'),
      explicit: wallCircle('sp_I000000001', IDENTITY),
      a: { x: 0, y: 7 },
      b: { x: 16, y: 7 },
      options: { mode: 'window', windowSize: 2 },
    },
    {
      local: fillCircle('sp_I000000002'),
      explicit: fillCircle('sp_I000000002', IDENTITY),
      a: { x: 0, y: 8 },
      b: { x: 16, y: 8 },
    },
    {
      local: wallRect('sp_I000000003'),
      explicit: wallRect('sp_I000000003', IDENTITY),
      a: { x: 8, y: 0 },
      b: { x: 8, y: 16 },
    },
    {
      local: fillCirclePath('sp_I000000004'),
      explicit: fillCirclePath('sp_I000000004', IDENTITY),
      a: { x: 0, y: 8 },
      b: { x: 16, y: 8 },
    },
  ];
  for (const { local, explicit, a, b, options } of pairs) {
    const byLocal = splitShape(local, a, b, options ?? {});
    const byExplicit = splitShape(explicit, a, b, options ?? {});
    expect(byLocal, `${local.id}: null`).not.toBeNull();
    expect(byExplicit, `${local.id}: null`).not.toBeNull();
    expect(withoutIds(createdParts(byExplicit!))).toEqual(
      withoutIds(createdParts(byLocal!)),
    );
  }
  // Зафиксированные v7-числа identity-результатов (не изменились).
  const windowWall = splitShape(
    wallCircle('sp_I000000005'),
    { x: 0, y: 7 },
    { x: 16, y: 7 },
    { mode: 'window', windowSize: 2 },
  )!;
  const windowArcs = createdParts(windowWall).filter(
    (part) => part.kind === 'arc',
  );
  expect(windowArcs).toHaveLength(2);
  const windowAngles = windowArcs.map((part) =>
    part.kind === 'arc' ? [part.start, part.end] : [],
  );
  expect(windowAngles[0][0]).toBeCloseTo(218.57, 1);
  expect(windowAngles[0][1]).toBeCloseTo(321.43, 1);
  expect(windowAngles[1][0]).toBeCloseTo(359.63, 1);
  expect(windowAngles[1][1]).toBeCloseTo(540.37, 1);
  const fillSplit = splitShape(
    fillCircle('sp_I000000006'),
    { x: 0, y: 8 },
    { x: 16, y: 8 },
  )!;
  const fillArcs = createdParts(fillSplit).filter(
    (part) => part.kind === 'arc',
  );
  expect(
    fillArcs.map((part) =>
      part.kind === 'arc' ? [part.start, part.end, part.closed] : [],
    ),
  ).toEqual([
    [0, 180, true],
    [180, 360, true],
  ]);
  const wallSplit = splitShape(
    wallCircle('sp_I000000007'),
    { x: 8, y: 0 },
    { x: 8, y: 16 },
  )!;
  expect(
    createdParts(wallSplit).map((part) =>
      part.kind === 'arc' ? [part.start, part.end, part.closed] : [],
    ),
  ).toEqual([
    [90, 270, false],
    [270, 450, false],
  ]);
}

/** Замер ножа: 10 трансформированных операндов, split и window, 7 прогонов. */
export function checkKnifeBenchmark(): void {
  const shapes: ScenePrimitive[] = [
    fillCircle('sp_B000000001', ROTATE_30),
    fillCirclePath('sp_B000000002', ROTATE_30),
    fillRect('sp_B000000003', ROTATE_30),
    fillTrapezoid('sp_B000000004', ROTATE_30),
    fillClosedArc('sp_B000000005', ROTATE_30),
    wallCircle('sp_B000000006', ROTATE_30),
    wallEllipse('sp_B000000007', ROTATE_30),
    wallArc('sp_B000000008', ROTATE_30),
    wallRect('sp_B000000009', ROTATE_30),
    wallCirclePath('sp_B000000010', ROTATE_30),
  ];
  const scene = sceneOf(shapes);
  const ids = shapes.map((shape) => shape.id);
  const cut = worldSegment(ROTATE_30, 0, 7, 16, 7);
  const scenarios: Array<
    [string, () => ReturnType<typeof splitClosedPrimitivesByLine>]
  > = [
    [
      'split 10 операндов',
      () => splitClosedPrimitivesByLine(scene, ids, cut.a, cut.b),
    ],
    [
      'window 10 операндов (2 клетки)',
      () =>
        splitClosedPrimitivesByLine(scene, ids, cut.a, cut.b, {
          mode: 'window',
          windowSize: 2,
        }),
    ],
  ];
  const lines = [
    'замер ножа: 10 трансформированных операндов (7 прогонов после прогрева):',
  ];
  let worstMedian = 0;
  let worstMax = 0;
  for (const [name, run] of scenarios) {
    const first = run();
    expect(first, name).not.toBeNull();
    expect(first!.failure, name).toBeUndefined();
    expectWorldScene(first!.scene);
    expectStrictArcs(createdShapes(first!));
    const timing = measureRuns(7, () => {
      expect(run()?.failure).toBeUndefined();
    });
    worstMedian = Math.max(worstMedian, timing.medianMs);
    worstMax = Math.max(worstMax, timing.maxMs);
    lines.push(
      `  ${name}: медиана ${timing.medianMs.toFixed(1)} мс, максимум ${timing.maxMs.toFixed(1)} мс`,
    );
  }
  console.log(lines.join('\n'));
  expect(worstMedian, `медиана ${worstMedian.toFixed(1)} мс`).toBeLessThan(
    1000,
  );
  expect(worstMax, `максимум ${worstMax.toFixed(1)} мс`).toBeLessThan(3000);
}

/**
 * Сохранение сцены редактором: одно тело PATCH, результаты — без `matrix`,
 * тело и сохранённая сцена проходят strict v8/PATCH; соседи с `matrix`
 * (не результаты) остаются как были. Для сценарного теста editor-ops.
 */
export function expectStrictSaveBody(
  body: unknown,
  stored: SceneRecord,
  expectedIds: readonly string[],
  resultIds: readonly string[],
): void {
  const primitives = (body as { primitives: ScenePrimitive[] }).primitives;
  expect(primitives.map((item) => item.id)).toEqual(expectedIds);
  for (const item of primitives) {
    if (resultIds.includes(item.id)) {
      expect(item.matrix, `${item.id}: matrix у результата`).toBeUndefined();
    }
  }
  expect(() => parseScenePatch({ primitives }, WORLD_GRID)).not.toThrow();
  expect(() => parseSceneValue(stored, null, false)).not.toThrow();
  expect(stored.primitives.map((item) => item.id)).toEqual(expectedIds);
}

// ─── Сценарии редактора (editor-ops) ────────────────────────────────────────
// Контроллер редактора рендерится в jsdom-тесте; сюда вынесены сцены и
// проверки сценариев, чтобы тестовый файл оставался декларативным ≤400 строк,
// а `act` подгружается динамически (node-корпуса CSG/ножа React не тянут).

/** Минимальная форма результата `renderController()` для сценариев. */
export interface EditorControllerLike {
  current: {
    scene: SceneRecord | null;
    selection: SceneSelection | null;
    undo: readonly unknown[];
    setSelection: (selection: SceneSelection | null) => void;
    applyBoolean: (kind: 'merge' | 'subtract', baseId?: string) => void;
    applyKnife: (a: ScenePoint, b: ScenePoint) => void;
    setKnifeMode: (mode: 'split' | 'window') => void;
    setKnifeWindowSize: (size: 1 | 2 | 3) => void;
    undoEdit: () => void;
    redoEdit: () => void;
    saveNow: () => Promise<boolean>;
  };
}

export type EditorToastMock = (options: unknown) => unknown;

async function editorAct(callback: () => void | Promise<void>): Promise<void> {
  const { act } = await import('@testing-library/react');
  await act(async () => {
    await callback();
  });
}

/** Сцена CSG: база и клип в группе с третьим участником + метка. */
export function editorBooleanScene(): SceneRecord {
  return sceneOf([
    rectShape(
      'sp_A000000002',
      ROTATE_30,
      { x: 8, y: 4, w: 4, h: 8 },
      {
        role: 'hazard',
        opacity: 0.6,
        label: 'Клип',
        groupId: 'grp_0000000001',
      },
    ),
    circleShape(
      'sp_A000000001',
      ROTATE_30,
      { cx: 8, cy: 8, r: 3 },
      { role: 'water', opacity: 0.9, label: 'База', groupId: 'grp_0000000001' },
    ),
    rectShape(
      'sp_A000000003',
      ROTATE_30,
      { x: 16, y: 4, w: 2, h: 2 },
      { role: 'decor', groupId: 'grp_0000000001' },
    ),
    {
      id: 'sp_A000000004',
      kind: 'label',
      x: 20,
      y: 2,
      text: 'Метка',
      opacity: 1,
    },
  ]);
}

/** Сцена ножа: круглая заливка, круглая стена и дальний сосед. */
export function editorKnifeScene(): SceneRecord {
  return sceneOf([
    fillCircle('sp_A000000041', ROTATE_30),
    wallCircle('sp_A000000042', ROTATE_30),
    rectShape(
      'sp_A000000043',
      ROTATE_30,
      { x: 16, y: 4, w: 2, h: 2 },
      { role: 'decor' },
    ),
  ]);
}

/** Сцена ошибок CSG: валидная база, открытая polyline и вырожденный bowtie∪rect. */
export function editorCsgErrorScene(): SceneRecord {
  return sceneOf([
    circleShape('sp_A000000011', ROTATE_30, { cx: 8, cy: 8, r: 3 }),
    {
      ...rectShape(
        'sp_A000000012',
        ROTATE_30,
        { x: 4, y: 5, w: 8, h: 6 },
        { role: 'wall' },
      ),
      kind: 'polyline',
      points: [
        { x: 4, y: 4 },
        { x: 8, y: 8 },
      ],
    },
    polygonShape('sp_A000000013', ROTATE_30, [
      { x: 4, y: 4 },
      { x: 8, y: 8 },
      { x: 8, y: 4 },
      { x: 4, y: 8 },
    ]),
    rectShape('sp_A000000014', ROTATE_30, { x: 6, y: 4, w: 5, h: 5 }),
  ]);
}

/** Сцена ошибок ножа: заливка, открытая дуга с полным эллипсом вне холста, сосед. */
export function editorKnifeErrorScene(): SceneRecord {
  return sceneOf([
    fillCircle('sp_A000000051', ROTATE_30),
    {
      id: 'sp_A000000056',
      kind: 'arc',
      role: 'wall',
      opacity: 1,
      cx: 12,
      cy: 8,
      rx: 12,
      ry: 8,
      start: 300,
      end: 420,
      closed: false,
      width: 0.5,
      matrix: matrixTranslate(-12, 0),
    },
    rectShape(
      'sp_A000000055',
      ROTATE_30,
      { x: 16, y: 4, w: 2, h: 2 },
      { role: 'decor' },
    ),
  ]);
}

/** CSG в редакторе: subtract с baseId, один undo, redo, строгий PATCH, соседи целы. */
export async function checkEditorBoolean(
  controller: EditorControllerLike,
  patchCalls: Array<{ body: Record<string, unknown> }>,
  source: SceneRecord,
  stored: () => SceneRecord,
): Promise<void> {
  const [clip, base, neighbor, label] = source.primitives;
  await editorAct(() =>
    controller.current.setSelection({
      kind: 'primitive',
      ids: [clip.id, base.id],
    }),
  );
  await editorAct(() => controller.current.applyBoolean('subtract', base.id));
  const scene = controller.current.scene!;
  const shape = scene.primitives.find(
    (item) => item.id !== neighbor.id && item.id !== label.id,
  )!;
  expect(scene.primitives).toHaveLength(3);
  expect(shape).toMatchObject({
    kind: 'arc',
    closed: true,
    role: 'water',
    opacity: 0.9,
    label: 'База',
    groupId: 'grp_0000000001',
  });
  expectWorldScene(scene);
  expectWorldResult([shape]);
  expectStrictArcs([shape]);
  expectForm('subtract', [base, clip], [shape]);
  expectArea([shape], 4.5 * Math.PI * Math.abs(matrixDet(ROTATE_30)), 1e-3);
  expect(scene.primitives.slice(-2)).toEqual([neighbor, label]);
  expect(controller.current.undo).toHaveLength(1);
  expect(controller.current.selection).toEqual({
    kind: 'primitive',
    ids: [shape.id],
  });
  const afterIds = scene.primitives.map((item) => item.id);
  await editorAct(() => controller.current.undoEdit());
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  expect(controller.current.undo).toHaveLength(0);
  await editorAct(() => controller.current.redoEdit());
  expect(controller.current.scene!.primitives.map((item) => item.id)).toEqual(
    afterIds,
  );
  let saved = false;
  await editorAct(async () => {
    saved = await controller.current.saveNow();
  });
  expect(saved).toBe(true);
  expect(patchCalls).toHaveLength(1);
  expectStrictSaveBody(patchCalls[0].body, stored(), afterIds, [shape.id]);
}

/** Split в редакторе: без выделения режутся пересечённые, сосед цел, один undo. */
export async function checkEditorKnifeSplit(
  controller: EditorControllerLike,
  patchCalls: Array<{ body: Record<string, unknown> }>,
  source: SceneRecord,
  stored: () => SceneRecord,
): Promise<void> {
  const [fill, wall, neighbor] = source.primitives;
  const cut = worldSegment(ROTATE_30, 0, 8, 16, 8);
  await editorAct(() => controller.current.applyKnife(cut.a, cut.b));
  const scene = controller.current.scene!;
  const created = scene.primitives.filter(
    (item) => item.id !== neighbor.id,
  ) as SceneShapePrimitive[];
  expect(created).toHaveLength(4);
  expectWorldScene(scene);
  expectWorldResult(created);
  expectStrictArcs(created);
  const det = Math.abs(matrixDet(ROTATE_30));
  const fillParts = created.filter((item) => item.role === 'water');
  const wallParts = created.filter((item) => item.role === 'wall');
  expect([fillParts.length, wallParts.length]).toEqual([2, 2]);
  expectArea(fillParts, 9 * Math.PI * det, 1e-3);
  expect(oracleArea(fillParts[0])).toBeCloseTo(4.5 * Math.PI * det, 3);
  const wallLength = wallParts.reduce(
    (sum, part) => sum + oracleBoundaryLength(part),
    0,
  );
  expect(wallLength).toBeCloseTo(6 * Math.PI, 2);
  expect(created.filter((item) => item.label !== undefined)).toHaveLength(2);
  expect(scene.primitives.find((item) => item.id === neighbor.id)).toEqual(
    neighbor,
  );
  expect(controller.current.selection).toEqual({
    kind: 'primitive',
    ids: created.map((item) => item.id),
  });
  expect(controller.current.undo).toHaveLength(1);
  const afterIds = scene.primitives.map((item) => item.id);
  await editorAct(() => controller.current.undoEdit());
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  await editorAct(() => controller.current.redoEdit());
  expect(controller.current.scene!.primitives.map((item) => item.id)).toEqual(
    afterIds,
  );
  await editorAct(async () => {
    await controller.current.saveNow();
  });
  expect(patchCalls).toHaveLength(1);
  expectStrictSaveBody(
    patchCalls[0].body,
    stored(),
    afterIds,
    created.map((item) => item.id),
  );
  expect(fill.id).not.toBe(wall.id);
}

/** Window 2 клетки в редакторе: проём в стене и щель в заливке, undo, PATCH. */
export async function checkEditorKnifeWindow(
  controller: EditorControllerLike,
  patchCalls: Array<{ body: Record<string, unknown> }>,
  source: SceneRecord,
  stored: () => SceneRecord,
): Promise<void> {
  const [, , neighbor] = source.primitives;
  await editorAct(() => {
    controller.current.setKnifeMode('window');
    controller.current.setKnifeWindowSize(2);
  });
  // Прямая через центр (локальная y=8): полоса симметрична, вырез 2w.
  const cut = worldSegment(ROTATE_30, 0, 8, 16, 8);
  await editorAct(() => controller.current.applyKnife(cut.a, cut.b));
  const scene = controller.current.scene!;
  const created = scene.primitives.filter(
    (item) => item.id !== neighbor.id,
  ) as SceneShapePrimitive[];
  expect(created).toHaveLength(4);
  expectWorldScene(scene);
  expectWorldResult(created);
  expectStrictArcs(created);
  const det = Math.abs(matrixDet(ROTATE_30));
  const fillParts = created.filter((item) => item.role === 'water');
  const wallParts = created.filter((item) => item.role === 'wall');
  expect([fillParts.length, wallParts.length]).toEqual([2, 2]);
  // Щель 2 клетки в круге r=3: площадь = 9π − полоса(3, 1) = 16.5 (×|det|).
  expectArea(fillParts, 16.5 * det, 2e-3);
  // Проём 2 клетки в двух местах окружности: сумма длин = 6π − 4.
  const wallLength = wallParts.reduce(
    (sum, part) => sum + oracleBoundaryLength(part),
    0,
  );
  expect(wallLength).toBeCloseTo(6 * Math.PI - 4, 2);
  expect(scene.primitives.find((item) => item.id === neighbor.id)).toEqual(
    neighbor,
  );
  expect(controller.current.undo).toHaveLength(1);
  const afterIds = scene.primitives.map((item) => item.id);
  await editorAct(() => controller.current.undoEdit());
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  await editorAct(() => controller.current.redoEdit());
  expect(controller.current.scene!.primitives.map((item) => item.id)).toEqual(
    afterIds,
  );
  await editorAct(async () => {
    await controller.current.saveNow();
  });
  expect(patchCalls).toHaveLength(1);
  expectStrictSaveBody(
    patchCalls[0].body,
    stored(),
    afterIds,
    created.map((item) => item.id),
  );
}

/** Ошибки CSG в редакторе: тост, сцена/выделение/undo целы. */
export async function checkEditorCsgErrors(
  controller: EditorControllerLike,
  toastMock: EditorToastMock,
  source: SceneRecord,
): Promise<void> {
  const [base, openLine, bowtie, clip] = source.primitives;
  const invalid: SceneSelection = {
    kind: 'primitive',
    ids: [base.id, openLine.id],
  };
  await editorAct(() => controller.current.setSelection(invalid));
  await editorAct(() => controller.current.applyBoolean('merge'));
  expect(toastMock).toHaveBeenLastCalledWith({
    variant: 'destructive',
    title: 'scenes.booleanFailed',
  });
  expect(controller.current.undo).toHaveLength(0);
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  expect(controller.current.selection).toEqual(invalid);
  const degenerate: SceneSelection = {
    kind: 'primitive',
    ids: [bowtie.id, clip.id],
  };
  await editorAct(() => controller.current.setSelection(degenerate));
  await editorAct(() => controller.current.applyBoolean('merge'));
  expect(toastMock).toHaveBeenLastCalledWith({
    variant: 'destructive',
    title: 'scenes.booleanFailedGeometry',
  });
  expect(controller.current.undo).toHaveLength(0);
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  expect(controller.current.selection).toEqual(degenerate);
}

/** Ошибки ножа в редакторе: geometry-сбой и промах → тосты, без правок/undo. */
export async function checkEditorKnifeErrors(
  controller: EditorControllerLike,
  toastMock: EditorToastMock,
  source: SceneRecord,
): Promise<void> {
  await editorAct(() =>
    controller.current.applyKnife({ x: 2, y: 8 }, { x: 14, y: 8 }),
  );
  expect(toastMock).toHaveBeenCalledWith({
    variant: 'destructive',
    title: 'scenes.knifeGeometryFailed',
  });
  expect(controller.current.undo).toHaveLength(0);
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
  const miss = worldSegment(ROTATE_30, 2, 2, 14, 2);
  await editorAct(() => controller.current.applyKnife(miss.a, miss.b));
  expect(toastMock).toHaveBeenLastCalledWith({ title: 'scenes.knifeNothing' });
  expect(controller.current.undo).toHaveLength(0);
  expect(controller.current.scene!.primitives).toEqual(source.primitives);
}
