import { expect } from 'vitest';

import {
  applyMatrix,
  arcSweep,
  flattenContour,
  intersectSegments,
  linearSvd,
  matrixDet,
  parseSceneValue,
  pointInRegion,
  primitiveWorldCanvasBounds,
  segmentEnd,
  segmentLength,
  segmentParamAtLength,
  segmentPartialLength,
  segmentPointAt,
  segmentStart,
  splitClosedPrimitivesByLine,
  svgArcCenter,
  toCurveContours,
  toWorldContours,
  type CurveArc,
  type CurveContour,
  type CurveSegment,
  type SceneMatrix,
  type ScenePathCubicSegment,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';
import {
  distanceToSegment,
  pointInPolygon,
  polygonArea,
} from '@/lib/scene/geometry';

import {
  createdParts,
  expectValidScene,
  sceneWith,
} from '@tests/support/scene-knife-curves';

import {
  arcPoint as fixtureArcPoint,
  REFLECT_DIAG,
  REFLECT_X,
  ROTATE_30,
  ROTATE_90,
  ROTATE_180,
  SCALE_UNIFORM,
} from './scene-affine-fixtures';
import { TEST_SCENE_GRID as GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: AFFINE KNIFE TEST HELPERS ──────────────────────────────────
 * Обвязка аффинного корпуса ножа: запуск Split/Window по одному операнду,
 * независимые ожидания в мире (пересечения отрезка с мировыми сегментами,
 * позиции и точки контура по длине дуги, площади через уплотнение и
 * `polygon-clipping`-независимую шнуровку), проверки strict/identity/дуг и
 * замеры. Ничего из геометрии ножа здесь не повторяется: ожидания строятся
 * по `toWorldContours`/`toWorldSegments` и ядру L/A/C.
 */

/**
 * Матрицы корпуса, сохраняющие круг (повороты, отражения, равномерный
 * масштаб): круг-стена/заливка остаётся кругом радиуса `3·√|det|`, поэтому
 * проёмы «Окна» считаются аналитически по углу. Skew и неравномерный масштаб
 * превращают круг в эллипс и проверяются отдельно.
 */
export const CIRCLE_PRESERVING_MATRICES: ReadonlyArray<
  readonly [string, SceneMatrix]
> = [
  ['поворот 30°', ROTATE_30],
  ['поворот 90°', ROTATE_90],
  ['поворот 180°', ROTATE_180],
  ['отражение по X', REFLECT_X],
  ['отражение по диагонали', REFLECT_DIAG],
  ['равномерный масштаб 1.25', SCALE_UNIFORM],
];

/** Сцена с одним или несколькими примитивами (порядок сохраняется). */
export function knifeScene(...primitives: ScenePrimitive[]): SceneRecord {
  return sceneWith(...primitives);
}

export function worldPoint(
  matrix: SceneMatrix,
  x: number,
  y: number,
): ScenePoint {
  return applyMatrix(matrix, { x, y });
}

/** Матрица поворота на `degrees` вокруг локальной точки `(cx, cy)`. */
export function rotationAbout(
  degrees: number,
  cx: number,
  cy: number,
): SceneMatrix {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [
    cos,
    sin,
    -sin,
    cos,
    cx - cos * cx + sin * cy,
    cy - sin * cx - cos * cy,
  ];
}

/**
 * Округлый квадрат 4..12 × 4..12 из четырёх кубик (аналог `makePath`):
 * базовая C-заливка/стена для аффинных сценариев. `matrix` — мировой образ;
 * стиль/группа/подпись задаются, чтобы проверять их наследование.
 */
export function cubicSquarePath(
  matrix?: SceneMatrix,
  role: 'floor' | 'wall' | 'hazard' = 'hazard',
  overrides: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  // Скруглённый квадрат 4..12 вписан в локальную сетку: контрольные точки
  // лежат в углах [4,12]², поэтому под любой матрицей корпуса мир остаётся
  // в холсте, а форма — строгие кубики (не ломаная).
  const segments: ScenePathCubicSegment[] = [
    { type: 'C', c1x: 11, c1y: 4, c2x: 12, c2y: 7, x: 12, y: 8 },
    { type: 'C', c1x: 12, c1y: 9, c2x: 11, c2y: 12, x: 8, y: 12 },
    { type: 'C', c1x: 5, c1y: 12, c2x: 4, c2y: 9, x: 4, y: 8 },
    { type: 'C', c1x: 4, c1y: 7, c2x: 5, c2y: 4, x: 8, y: 4 },
  ];
  return {
    id: 'sp_0000000009',
    kind: 'path',
    role,
    opacity: 0.7,
    label: 'Топь',
    fillRule: 'evenodd',
    width: 0.4,
    dash: true,
    dashSpacing: 3,
    groupId: 'grp_0000000004',
    ...(matrix === undefined ? {} : { matrix }),
    ...(role === 'wall' ? { wallMode: 'line' as const } : {}),
    contours: [{ closed: true, start: { x: 8, y: 4 }, segments }],
    ...overrides,
  };
}

/** Split/Window одного операнда бесконечной прямой/отрезком `a`–`b`. */
export function runKnife(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  options: { mode?: 'split' | 'window'; windowSize?: number } = {},
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    knifeScene(primitive),
    [primitive.id],
    a,
    b,
    options,
  );
}

export function windowAt(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): SplitClosedPrimitivesResult | null {
  return runKnife(primitive, a, b, { mode: 'window', windowSize });
}

/** Созданные `path`-части результата (у матричных операндов других нет). */
export function createdPaths(
  result: SplitClosedPrimitivesResult,
): ScenePathPrimitive[] {
  return createdParts(result).filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

/**
 * Split одного операнда прямой через мировой центр его локального центра
 * `(8, 8)`: общая обвязка корпуса (эллипс/дуга/`path` с C/круговая path-
 * заливка). Возвращает отрезок, части, центр и требование двух частей.
 */
export function splitAtWorldCenter(
  primitive: ScenePrimitive,
  matrix: SceneMatrix,
  label: string,
): {
  a: ScenePoint;
  b: ScenePoint;
  center: ScenePoint;
  result: SplitClosedPrimitivesResult;
  paths: ScenePathPrimitive[];
} {
  const center = worldPoint(matrix, 8, 8);
  const a: ScenePoint = { x: 0, y: center.y };
  const b: ScenePoint = { x: 24, y: center.y };
  const result = runKnife(primitive, a, b);
  const paths = createdPaths(result!);
  expectKnifeOk(result);
  expect(paths, label).toHaveLength(2);
  return { a, b, center, result: result!, paths };
}

/** Window одного операнда: успешный результат и `expectedCount` частей. */
export function windowParts(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  expectedCount = 2,
): { result: SplitClosedPrimitivesResult; paths: ScenePathPrimitive[] } {
  const result = windowAt(primitive, a, b, windowSize);
  expectKnifeOk(result);
  const paths = createdPaths(result!);
  expect(paths).toHaveLength(expectedCount);
  return { result: result!, paths };
}

/** Стиль cubic-квадрата (`cubicSquarePath`): hazard, 0.7, 0.4, пунктир, группа. */
export function expectCubicStyle(part: SceneShapePrimitive): void {
  expect(part.role).toBe('hazard');
  expect(part.opacity).toBe(0.7);
  expect('width' in part).toBe(true);
  expect('width' in part ? part.width : undefined).toBe(0.4);
  expect(part.dash).toBe(true);
  expect(part.dashSpacing).toBe(3);
  expect(part.groupId).toBe('grp_0000000004');
}

/**
 * Результат успешен: не `null`, без `failure`, проходит strict-разбор как
 * PATCH, части — world identity (`matrix` отсутствует), их мировые габариты в
 * холсте. Возвращает созданные части.
 */
export function expectKnifeOk(
  result: SplitClosedPrimitivesResult | null,
): SceneShapePrimitive[] {
  expect(result, 'нож ничего не вернул').not.toBeNull();
  const value = result as SplitClosedPrimitivesResult;
  expect(
    value.failure,
    'операция отменена как geometry failure',
  ).toBeUndefined();
  expect(() => parseSceneValue(value.scene, null, true)).not.toThrow();
  const shapes = createdParts(value).filter(
    (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
  );
  expect(shapes.length).toBeGreaterThan(0);
  for (const part of shapes) {
    expect(part.matrix, 'результат должен быть identity').toBeUndefined();
    expect('matrix' in part).toBe(false);
    const bounds = primitiveWorldCanvasBounds(part);
    expect(bounds.x).toBeGreaterThanOrEqual(-1e-4);
    expect(bounds.y).toBeGreaterThanOrEqual(-1e-4);
    expect(bounds.x + bounds.w).toBeLessThanOrEqual(GRID.cols + 1e-4);
    expect(bounds.y + bounds.h).toBeLessThanOrEqual(GRID.rows + 1e-4);
  }
  return shapes;
}

/** Отмена по геометрии: сцена не изменилась, части не созданы. */
export function expectKnifeGeometryFailure(
  result: SplitClosedPrimitivesResult | null,
  scene: SceneRecord,
): void {
  expect(result).not.toBeNull();
  expect(result!.failure).toBe('geometry');
  expect(result!.scene).toBe(scene);
  expect(result!.createdIds).toEqual([]);
  expect(result!.cutIds).toEqual([]);
  expect(() => parseSceneValue(scene, null, true)).not.toThrow();
}

// ─── Ожидания в мире: длины, пересечения, позиции ───────────────────────────

export function worldLength(primitive: ScenePrimitive): number {
  return toWorldContours(primitive).reduce(
    (total, contour) =>
      total +
      contour.segments.reduce(
        (sum, segment) => sum + segmentLength(segment),
        0,
      ),
    0,
  );
}

export interface WorldHit {
  point: ScenePoint;
  /** Позиция на контуре (сумма длин сегментов до точки). */
  position: number;
  contourIndex: number;
  total: number;
}

function lineCurve(a: ScenePoint, b: ScenePoint): CurveSegment {
  return { kind: 'L', a: { ...a }, b: { ...b } };
}

/**
 * Пересечения конечного отрезка `a`–`b` с мировым контуром примитива:
 * точки и позиции по длине дуги (тем же ядром L/A/C, что и геометрия).
 */
export function worldLineHits(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): WorldHit[] {
  const line = lineCurve(a, b);
  const hits: WorldHit[] = [];
  toWorldContours(primitive).forEach((contour, contourIndex) => {
    const lengths = contour.segments.map((segment) => segmentLength(segment));
    const total = lengths.reduce((sum, value) => sum + value, 0);
    let cumulative = 0;
    contour.segments.forEach((segment, index) => {
      for (const hit of intersectSegments(segment, line)) {
        // Длина участка [0,t]: для L — аналитически, для A/C — интеграл ядра.
        const offset =
          segment.kind === 'L'
            ? lengths[index] * hit.t1
            : segmentPartialLength(segment, hit.t1);
        hits.push({
          point: { ...hit.point },
          position: cumulative + offset,
          contourIndex,
          total,
        });
      }
      cumulative += lengths[index];
    });
  });
  const unique: WorldHit[] = [];
  for (const hit of hits) {
    const duplicate = unique.some(
      (seen) =>
        seen.contourIndex === hit.contourIndex &&
        Math.hypot(seen.point.x - hit.point.x, seen.point.y - hit.point.y) <=
          1e-6,
    );
    if (!duplicate) unique.push(hit);
  }
  return unique;
}

/** Точка на контуре `contourIndex` на расстоянии `distance` от его начала. */
export function contourPointAt(
  primitive: ScenePrimitive,
  contourIndex: number,
  distance: number,
): ScenePoint {
  const contour = toWorldContours(primitive)[contourIndex];
  const lengths = contour.segments.map((segment) => segmentLength(segment));
  const total = lengths.reduce((sum, value) => sum + value, 0);
  let position = distance;
  if (contour.closed) {
    position = ((position % total) + total) % total;
  } else {
    position = Math.min(total, Math.max(0, position));
  }
  if (position <= 1e-12) return segmentStart(contour.segments[0]);
  let remaining = position;
  for (let index = 0; index < contour.segments.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length + 1e-12 || index === contour.segments.length - 1) {
      const t =
        length > 0
          ? segmentParamAtLength(contour.segments[index], remaining)
          : 0;
      return segmentPointAt(contour.segments[index], t);
    }
    remaining -= length;
  }
  return segmentEnd(contour.segments[contour.segments.length - 1]);
}

/**
 * Ожидаемые концы проёмов «Окна» на стене: для каждого пересечения контура
 * отрезком — две точки на расстоянии `windowSize / 2` по длине дуги в обе
 * стороны (у открытого контура — с прижатием к его концам). Возвращает
 * концы ОТКРЫТЫХ частей результата; для замкнутого контура с одним
 * пересечением их два.
 */
export function expectedWindowEndpoints(
  primitive: ScenePrimitive,
  hits: readonly WorldHit[],
  windowSize: number,
): ScenePoint[] {
  const half = windowSize / 2;
  const points: ScenePoint[] = [];
  for (const hit of hits) {
    const contour = toWorldContours(primitive)[hit.contourIndex];
    const positions = contour.closed
      ? [hit.position - half, hit.position + half]
      : [
          Math.max(0, hit.position - half),
          Math.min(hit.total, hit.position + half),
        ];
    for (const position of positions) {
      const point = contourPointAt(primitive, hit.contourIndex, position);
      if (
        !points.some(
          (seen) => Math.hypot(seen.x - point.x, seen.y - point.y) <= 1e-6,
        )
      ) {
        points.push(point);
      }
    }
  }
  return points;
}

/** Концы открытой части (`path`): начало первого сегмента и конец последнего. */
export function partEnds(part: SceneShapePrimitive): [ScenePoint, ScenePoint] {
  const contour = toCurveContours(part)[0];
  if (!contour || contour.segments.length === 0) {
    throw new Error('у части нет контура');
  }
  return [
    segmentStart(contour.segments[0]),
    segmentEnd(contour.segments[contour.segments.length - 1]),
  ];
}

/** Все вершины контуров части (старт + концы сегментов). */
export function partVertices(part: SceneShapePrimitive): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (const contour of toCurveContours(part)) {
    points.push(segmentStart(contour.segments[0]));
    for (const segment of contour.segments) points.push(segmentEnd(segment));
  }
  return points;
}

export function expectSamePoints(
  actual: readonly ScenePoint[],
  expected: readonly ScenePoint[],
  tolerance = 1e-6,
): void {
  expect(
    actual.length,
    `точек ${actual.length}, ожидалось ${expected.length}`,
  ).toBe(expected.length);
  const used = new Set<number>();
  for (const point of expected) {
    const index = actual.findIndex(
      (candidate, position) =>
        !used.has(position) &&
        Math.hypot(candidate.x - point.x, candidate.y - point.y) <= tolerance,
    );
    expect(
      index,
      `нет ожидаемой точки (${point.x.toFixed(6)}, ${point.y.toFixed(6)})`,
    ).toBeGreaterThanOrEqual(0);
    used.add(index);
  }
}

/**
 * Точки пересечения мировой границы фигуры с двумя линиями-бортами щели
 * (параллельны `a`–`b`, смещены на `±windowSize/2`): это вершины-торцы
 * результата «Окна» по заливке. Фильтр по проекции отсекает выходы за
 * конечный отрезок.
 */
export function shiftedStripHits(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): ScenePoint[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  const half = windowSize / 2;
  const points: ScenePoint[] = [];
  for (const sign of [1, -1]) {
    const shift = { x: nx * half * sign, y: ny * half * sign };
    const hits = worldLineHits(
      primitive,
      { x: a.x + shift.x, y: a.y + shift.y },
      { x: b.x + shift.x, y: b.y + shift.y },
    );
    for (const hit of hits) {
      if (
        !points.some(
          (seen) =>
            Math.hypot(seen.x - hit.point.x, seen.y - hit.point.y) <= 1e-6,
        )
      ) {
        points.push(hit.point);
      }
    }
  }
  return points;
}

/** Все ожидаемые точки встречаются среди вершин частей. */
export function expectVerticesInclude(
  parts: readonly SceneShapePrimitive[],
  expected: readonly ScenePoint[],
  tolerance = 1e-5,
): void {
  const vertices = parts.flatMap(partVertices);
  for (const point of expected) {
    const found = vertices.some(
      (vertex) =>
        Math.hypot(vertex.x - point.x, vertex.y - point.y) <= tolerance,
    );
    expect(
      found,
      `вершина (${point.x.toFixed(5)}, ${point.y.toFixed(5)}) не найдена среди частей`,
    ).toBe(true);
  }
}

// ─── Площади и принадлежность (независимо от ядра ножа) ─────────────────────

/** Регион примитива в мире: замкнутые контуры `toWorldContours`. */
export function worldContoursOf(primitive: ScenePrimitive): CurveContour[] {
  return toWorldContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
}

/** Площадь evenodd-региона в мире: уплотнение + шнуровка по вложенности. */
export function oracleArea(primitive: ScenePrimitive): number {
  const rings = worldContoursOf(primitive)
    .map((contour) => flattenContour(contour, 1e-4))
    .filter((ring) => ring.length >= 3);
  let area = 0;
  for (let index = 0; index < rings.length; index += 1) {
    let depth = 0;
    for (let other = 0; other < rings.length; other += 1) {
      if (other === index) continue;
      if (pointInPolygon(rings[index][0], rings[other])) depth += 1;
    }
    area += (depth % 2 === 0 ? 1 : -1) * polygonArea(rings[index]);
  }
  return area;
}

export function partsArea(parts: readonly ScenePrimitive[]): number {
  return parts.reduce((total, part) => total + oracleArea(part), 0);
}

export function expectAreaNear(
  actual: number,
  expected: number,
  label = 'площадь',
  tolerance = 2e-3,
): void {
  const scale = Math.max(1, Math.abs(expected));
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual.toFixed(6)} против ${expected.toFixed(6)}`,
  ).toBeLessThanOrEqual(tolerance * scale);
}

/** Площадь полосы-щели ширины `w` в круге радиуса `r` (через центр). */
export function circleStripArea(r: number, w: number): number {
  const half = w / 2;
  return w * Math.sqrt(r * r - half * half) + 2 * r * r * Math.asin(half / r);
}

/** Площадь полосы-щели ширины `w` в осевом эллипсе (через центр). */
export function ellipseStripArea(rx: number, ry: number, w: number): number {
  const half = w / 2;
  return (
    2 *
    rx *
    (half * Math.sqrt(1 - (half / ry) ** 2) + ry * Math.asin(half / ry))
  );
}

function worldRegionOf(primitive: ScenePrimitive) {
  return { contours: worldContoursOf(primitive) };
}

export function pointInPrimitive(
  primitive: ScenePrimitive,
  point: ScenePoint,
): boolean {
  const region = worldRegionOf(primitive);
  if (region.contours.length === 0) return false;
  return pointInRegion(point, region);
}

export function pointInParts(
  parts: readonly ScenePrimitive[],
  point: ScenePoint,
): boolean {
  return parts.some((part) => pointInPrimitive(part, point));
}

/** Точки строго внутри полосы вдоль `a`–`b` не попадают в результат. */
export function expectStripInteriorOutside(
  parts: readonly ScenePrimitive[],
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const nx = -dy / length;
  const ny = dx / length;
  for (let step = 1; step < 20; step += 1) {
    const s = (step / 20) * length;
    const base = { x: a.x + (dx * s) / length, y: a.y + (dy * s) / length };
    for (const offset of [-0.35, 0.35]) {
      const point = {
        x: base.x + nx * windowSize * offset,
        y: base.y + ny * windowSize * offset,
      };
      expect(
        pointInParts(parts, point),
        `точка внутри щели (${point.x.toFixed(4)}, ${point.y.toFixed(4)}) осталась в результате`,
      ).toBe(false);
    }
  }
}

function distanceToContours(
  point: ScenePoint,
  contours: readonly CurveContour[],
  tolerance = 1e-3,
): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (const contour of contours) {
    const samples = flattenContour(contour, tolerance);
    if (samples.length === 0) continue;
    const edges = contour.closed ? samples.length : samples.length - 1;
    for (let index = 0; index < edges; index += 1) {
      const from = samples[index];
      const to = samples[(index + 1) % samples.length];
      nearest = Math.min(nearest, distanceToSegment(point, from, to));
    }
  }
  return nearest;
}

function segmentDistance(
  point: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  return distanceToSegment(point, a, b);
}

/**
 * Границы частей лежат внутри исходной фигуры (или на её границе): линия
 * разреза/торцы щели проходят внутри заливки, а старые вершины — на контуре.
 */
export function expectPartsInsideOriginal(
  parts: readonly SceneShapePrimitive[],
  original: ScenePrimitive,
): void {
  const contours = toWorldContours(original);
  for (const part of parts) {
    for (const contour of toCurveContours(part)) {
      for (const segment of contour.segments) {
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const point = segmentPointAt(segment, t);
          const inside = pointInPrimitive(original, point);
          const nearBoundary =
            distanceToContours(point, contours, 2e-3) <= 5e-3;
          expect(
            inside || nearBoundary,
            `граница части вышла за исходную фигуру: (${point.x.toFixed(4)}, ${point.y.toFixed(4)})`,
          ).toBe(true);
        }
      }
    }
  }
}

/**
 * Исходная граница вне зоны щели сохранилась: каждая её точка (дальше
 * `w/2 + 0.15` от отрезка) лежит на границе одной из частей. Ловит
 * «перерезание» лишнего и потерю контура.
 */
export function expectKeptBoundary(
  parts: readonly SceneShapePrimitive[],
  original: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): void {
  const originalContours = worldContoursOf(original);
  const partContours = parts.flatMap((part) => toCurveContours(part));
  const skip = windowSize / 2 + 0.15;
  let checked = 0;
  for (const contour of originalContours) {
    const samples = flattenContour(contour, 1e-2);
    for (let index = 0; index < samples.length; index += 1) {
      const point = samples[index];
      const distanceToCut = segmentDistance(point, a, b);
      if (distanceToCut <= skip) continue;
      checked += 1;
      const nearest = distanceToContours(point, partContours, 1e-2);
      expect(
        nearest,
        `граница исходной фигуры потеряна в (${point.x.toFixed(4)}, ${point.y.toFixed(4)})`,
      ).toBeLessThanOrEqual(0.05);
    }
  }
  expect(checked).toBeGreaterThan(10);
}

// ─── Strict arcs / cubics ───────────────────────────────────────────────────

export interface RawArc {
  segment: {
    rx: number;
    ry: number;
    rotation: number;
    largeArc: boolean;
    sweep: boolean;
    x: number;
    y: number;
  };
  arc: CurveArc;
  from: ScenePoint;
  to: ScenePoint;
}

/** `A`-сегменты `path`-части с восстановленными по SVG-флагам дугами ядра. */
export function rawArcs(part: ScenePathPrimitive): RawArc[] {
  const arcs: RawArc[] = [];
  for (const contour of part.contours) {
    let previous: ScenePoint = { ...contour.start };
    for (const segment of contour.segments) {
      const end = { x: segment.x, y: segment.y };
      if (segment.type === 'A') {
        const arc = svgArcCenter(
          previous,
          segment.rx,
          segment.ry,
          segment.rotation,
          segment.largeArc,
          segment.sweep,
          end,
        );
        expect(
          arc,
          'A-сегмент не восстановился через svgArcCenter',
        ).not.toBeNull();
        arcs.push({ segment, arc: arc as CurveArc, from: previous, to: end });
      }
      previous = end;
    }
  }
  return arcs;
}

export interface ExpectedEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotation: number;
}

/** Мировой образ осевого эллипса `(cx, cy, rx, ry)` под матрицей (SVD §5.8). */
export function expectedWorldEllipse(
  matrix: SceneMatrix,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): ExpectedEllipse {
  const [a, b, c, d, e, f] = matrix;
  const svd = linearSvd(a * rx, c * ry, b * rx, d * ry);
  return {
    cx: a * cx + c * cy + e,
    cy: b * cx + d * cy + f,
    rx: svd.sigma1,
    ry: svd.sigma2,
    rotation: svd.rotation,
  };
}

/** Точка лежит на мировом эллипсе образа (в его кадре). */
export function expectPointOnWorldEllipse(
  point: ScenePoint,
  expected: ExpectedEllipse,
  label = 'точка на эллипсе',
): void {
  const angle = (expected.rotation * Math.PI) / 180;
  const dx = point.x - expected.cx;
  const dy = point.y - expected.cy;
  const u = dx * Math.cos(angle) + dy * Math.sin(angle);
  const v = -dx * Math.sin(angle) + dy * Math.cos(angle);
  const value = (u / expected.rx) ** 2 + (v / expected.ry) ** 2;
  expect(
    Math.abs(value - 1),
    `${label}: (${point.x.toFixed(5)}, ${point.y.toFixed(5)}) не на эллипсе (${value.toFixed(8)})`,
  ).toBeLessThanOrEqual(1e-5);
}

function angleDeltaMod180(left: number, right: number): number {
  const delta = (((left - right) % 180) + 180) % 180;
  return Math.min(delta, 180 - delta);
}

/**
 * Все `A`-сегменты части — строгие дуги мирового образа эллипса: `rx ≥ ry`,
 * оси/поворот совпадают с SVD-образом, центр на месте, `largeArc`/`sweep`
 * согласованы с фактическим обходом дуги (восстановленной из флагов).
 */
export function expectWorldEllipseArcs(
  part: ScenePathPrimitive,
  expected: ExpectedEllipse,
): void {
  const arcs = rawArcs(part);
  expect(arcs.length, 'в части нет строгих дуг A').toBeGreaterThan(0);
  const circular = Math.abs(expected.rx - expected.ry) <= 1e-7;
  for (const { segment, arc } of arcs) {
    expect(segment.rx).toBeGreaterThanOrEqual(segment.ry - 1e-9);
    expect(arc.rx).toBeCloseTo(expected.rx, 5);
    expect(arc.ry).toBeCloseTo(expected.ry, 5);
    expect(arc.cx).toBeCloseTo(expected.cx, 5);
    expect(arc.cy).toBeCloseTo(expected.cy, 5);
    if (!circular) {
      expect(
        angleDeltaMod180(segment.rotation, expected.rotation),
      ).toBeLessThan(1e-3);
    }
    const sweep = arcSweep(arc);
    expect(sweep).not.toBeCloseTo(0, 9);
    expect(Math.abs(sweep)).toBeLessThan(2 * Math.PI - 1e-9);
    expect(segment.sweep).toBe(sweep > 0);
    // Ровно полуоборот (180°) — граница допуска: оригинал мог получить
    // `largeArc` из sweep = π + 1e-16, а восстановление — π − 1e-16.
    if (Math.abs(Math.abs(sweep) - Math.PI) > 1e-9) {
      expect(segment.largeArc).toBe(Math.abs(sweep) > Math.PI);
    }
    expectPointOnWorldEllipse(segmentEndOf(arc), expected);
    expectPointOnWorldEllipse(segmentStartOf(arc), expected);
  }
}

function segmentStartOf(arc: CurveArc): ScenePoint {
  return fixtureArcPoint(arc, arc.start);
}

function segmentEndOf(arc: CurveArc): ScenePoint {
  return fixtureArcPoint(arc, arc.end);
}

/** Типы сегментов всех контуров `path`-части подряд. */
export function pathTypes(part: ScenePathPrimitive): string[] {
  return part.contours.flatMap((contour) =>
    contour.segments.map((segment) => segment.type),
  );
}

export function countType(
  part: ScenePathPrimitive,
  type: 'L' | 'C' | 'A',
): number {
  return pathTypes(part).filter((item) => item === type).length;
}

/** `A`/`C`/`L` — сегментов мало: это не 32-угольник и не уплотнение. */
export function expectNoFlattening(part: ScenePathPrimitive): void {
  const total = pathTypes(part).length;
  expect(
    total,
    `подозрительно много сегментов (${total}) — похоже на уплотнение`,
  ).toBeLessThanOrEqual(16);
}

/** Детерминант матрицы (для ожидаемых площадей мира). */
export function detOf(matrix: SceneMatrix): number {
  return Math.abs(matrixDet(matrix));
}

export { expectValidScene, GRID };
