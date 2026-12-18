import { expect, it } from 'vitest';

import {
  booleanCurved,
  booleanOperation,
  componentsToCurveRegion,
  countScenePoints,
  curveLoopArea,
  loopInteriorPoint,
  mergePrimitives,
  parseScenePatch,
  parseSceneValue,
  pointInLoop,
  SCENE_LIMITS,
  subtractFromPrimitives,
  subtractPrimitives,
  toCurveRegion,
  toCurveSegments,
  type CurveRegion,
  type SceneArcPrimitive,
  type ScenePathContour,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  arcPrimitive,
  arcTo,
  circlePathPrimitive,
  circlePrimitive,
  ellipsePathPrimitive,
  ellipsePrimitive,
  equalLensArea,
  labelPrimitive,
  lContour,
  lineTo,
  lPathPrimitive,
  openPathPrimitive,
  pathPrimitive,
  polygonPrimitive,
  polylinePrimitive,
  rectPrimitive,
  type ArcOptions,
  type PathContourSpec,
  type PathOptions,
  type PolygonOptions,
  type ShapeOptions,
  type XY,
} from './csg-shapes';
import { mulberry32 } from './curve-corpus';
import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: CSG CORPUS HELPERS ─────────────────────────────────────────
 * Общая обвязка корпуса C1 (L/A): сцены, прогон rich-API, аналитические
 * площади, strict-A, детерминизм, fuzz-генератор и замеры. Только тесты.
 *
 * Почему площадь результата считается здесь «своими» формулами, а не
 * `booleanComponents`: площадь — часть проверяемого контракта, и сверять её
 * той же функцией, что собрала компоненты, значило бы подтверждать код им
 * самим. Петли берутся из S0 (`toCurveRegion`), а вложенность, знак и сумма
 * считаются по определению evenodd: глубина контура по числу содержащих
 * петель. Так площадь не зависит от ориентации обхода, которую выбрал
 * маппинг, и одинаково работает для дырок, островов и нескольких частей.
 *
 * Библиотека фигур (`csg-shapes.ts`) принадлежит ядру CSG; здесь только
 * автогенерация id и обёртки, чтобы кейсы корпуса читались одной строкой.
 */

// ─── Допуски корпуса ────────────────────────────────────────────────────────

/**
 * Абсолютный допуск аналитической площади, клетки². Ошибка 32-угольной
 * подмены круга r=1 — около 0.02, r=2 — около 0.08: допуск 1e-3 строже
 * подмены на порядок и при этом прощает шум плавающей точки на стыках дуг.
 */
export const AREA_TOL = 1e-3;

/** Допуск сверки площадей с S0-оракулом (бинарный `booleanCurved`). */
export const ORACLE_TOL = 2e-3;

/** Допуск сравнения геометрии при перестановке операндов/ids. */
export const GEOMETRY_TOL = 1e-5;

/** Допуск отнесения дуги результата к эллипсу операнда (строгий A). */
export const ELLIPSE_TOL = 1e-3;

/** Допуск «на сетке 0.5» для polygon/ellipse результата. */
export const HALF_GRID_TOL = 1e-9;

// ─── Аналитические константы корпуса ────────────────────────────────────────

/** Линза двух равных кругов r=2 на расстоянии 3 (круг∪круг, круг−круг). */
export const LENS_R2_D3 = equalLensArea(2, 3);

/**
 * Сегмент эллипса (cx=8, cy=8, rx=4, ry=2) справа от x=10: половина
 * параметрического угла 60° → площадь rx·ry·(acos(1/2) − (1/2)·√3/2).
 */
export const ELLIPSE_CAP_R4_R2 = (8 * Math.PI) / 3 - 2 * Math.sqrt(3);

/** Пересечение одинаковых эллипсов rx=4, ry=2, сдвинутых по X на 3. */
export const HORIZONTAL_LENS_E4_2_D3 = equalLensArea(4, 3) / 2;

/** Пересечение одинаковых эллипсов rx=2, ry=5, сдвинутых по Y на 3. */
export const VERTICAL_LENS_E2_5_D3 = equalLensArea(2, 1.2) * 2.5;

// ─── id и билдеры фигур ─────────────────────────────────────────────────────

let shapeCounter = 0;

/** Детерминированный валидный id примитива (`sp_` + 10 цифр Crockford). */
export function shapeId(): string {
  shapeCounter += 1;
  return `sp_${String(1_000_000_000 + shapeCounter)}`;
}

export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  options?: ShapeOptions,
): SceneShapePrimitive => rectPrimitive(shapeId(), x, y, w, h, options);

export const ellipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options?: ShapeOptions,
): SceneShapePrimitive => ellipsePrimitive(shapeId(), cx, cy, rx, ry, options);

export const circle = (
  cx: number,
  cy: number,
  radius: number,
  options?: ShapeOptions,
): SceneShapePrimitive => circlePrimitive(shapeId(), cx, cy, radius, options);

export const arc = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  options?: ArcOptions,
): SceneArcPrimitive =>
  arcPrimitive(shapeId(), cx, cy, rx, ry, start, end, options);

export const polygon = (
  points: readonly XY[],
  options?: PolygonOptions,
): SceneShapePrimitive => polygonPrimitive(shapeId(), points, options);

export const lPath = (
  points: readonly XY[],
  options?: PathOptions,
): ScenePathPrimitive => lPathPrimitive(shapeId(), points, options);

export const circlePath = (
  cx: number,
  cy: number,
  radius: number,
  options?: PathOptions,
): ScenePathPrimitive =>
  circlePathPrimitive(shapeId(), cx, cy, radius, options);

export const ellipsePath = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotationDeg = 0,
  options?: PathOptions,
): ScenePathPrimitive =>
  ellipsePathPrimitive(shapeId(), cx, cy, rx, ry, rotationDeg, options);

export const openPath = (
  points: readonly XY[],
  options?: PathOptions,
): ScenePathPrimitive => openPathPrimitive(shapeId(), points, options);

export const polyline = (
  points: readonly XY[],
  options?: ShapeOptions,
): SceneShapePrimitive => polylinePrimitive(shapeId(), points, options);

export const label = (
  x: number,
  y: number,
  text: string,
  options?: ShapeOptions,
): ScenePrimitive => labelPrimitive(shapeId(), x, y, text, options);

/** `path` из нескольких полных кругов (по контуру на круг, 2 A каждый). */
export function multiCirclePath(
  centers: readonly XY[],
  radius: number,
  options?: PathOptions,
): ScenePathPrimitive {
  const contours: PathContourSpec[] = centers.map(([cx, cy]) => ({
    closed: true,
    start: [cx + radius, cy],
    segments: [
      arcTo(cx - radius, cy, radius, radius),
      arcTo(cx + radius, cy, radius, radius),
    ],
  }));
  return pathPrimitive(shapeId(), contours, options);
}

/** Прямоугольник с дыркой — база кейсов вложенности (внешний 2…10, дырка 4…8). */
export function polygonWithHole(options?: ShapeOptions): SceneShapePrimitive {
  return polygon(
    [
      [2, 2],
      [10, 2],
      [10, 10],
      [2, 10],
    ],
    {
      ...options,
      holes: [
        [
          [4, 4],
          [8, 4],
          [8, 8],
          [4, 8],
        ],
      ],
    },
  );
}

// ─── Сцены и запросы ────────────────────────────────────────────────────────

export interface CsgRequest {
  kind: 'merge' | 'subtract';
  ids: string[];
  baseId?: string;
}

export type FailureReason =
  'invalid_operands' | 'degenerate' | 'numeric' | 'limit';

/** Сцена с заданными примитивами; порядок аргументов = z-order. */
export function csgScene(
  primitives: readonly ScenePrimitive[],
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return makeTestScene({ primitives: [...primitives], ...overrides });
}

/** Запрос на все операнды сцены; `baseId` — явная база вычитания. */
export function requestFor(
  shapes: readonly ScenePrimitive[],
  kind: 'merge' | 'subtract',
  baseId?: string,
): CsgRequest {
  return {
    kind,
    ids: shapes.map((item) => item.id),
    ...(baseId === undefined ? {} : { baseId }),
  };
}

// ─── Строгая валидация и инварианты сцены ──────────────────────────────────

function expectFiniteNumbers(value: unknown, path: string): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} = ${value}`).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      expectFiniteNumbers(item, `${path}[${index}]`),
    );
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      expectFiniteNumbers(item, `${path}.${key}`);
    }
  }
}

/** Сцена проходит strict v7 (запись и PATCH), конечна и укладывается в лимиты. */
export function expectStrictScene(scene: SceneRecord): void {
  expectFiniteNumbers(scene, 'scene');
  expect(
    () => parseSceneValue(JSON.parse(JSON.stringify(scene)), null, true),
    'сцена должна проходить strict v7',
  ).not.toThrow();
  expect(
    () =>
      parseScenePatch(
        { primitives: JSON.parse(JSON.stringify(scene.primitives)) },
        scene.grid,
      ),
    'примитивы сцены должны проходить strict PATCH v7',
  ).not.toThrow();
  expect(scene.primitives.length).toBeLessThanOrEqual(
    SCENE_LIMITS.primitivesPerScene,
  );
  expect(countScenePoints(scene.primitives)).toBeLessThanOrEqual(
    SCENE_LIMITS.totalPointsPerScene,
  );
  const ids = new Set(scene.primitives.map((primitive) => primitive.id));
  expect(ids.size).toBe(scene.primitives.length);
}

// ─── Площадь, дуги и форма результата ──────────────────────────────────────

/**
 * Evenodd-площадь заливки примитива по его контурам: глубина вложенности
 * контура определяется пробой его внутренней точки в остальных петлях;
 * чётная глубина прибавляет площадь, нечётная — вычитает. Ориентация обхода
 * не важна, поэтому площадь не зависит от того, как маппинг развернул петлю.
 */
export function primitiveArea(primitive: ScenePrimitive): number {
  if (primitive.kind === 'label' || primitive.kind === 'polyline') return 0;
  const region = toCurveRegion(primitive);
  if (!region) return 0;
  const loops = region.contours
    .filter((contour) => contour.closed)
    .map((contour) => contour.segments);
  if (loops.length === 0) return 0;
  const interiors = loops.map((segments) => loopInteriorPoint(segments));
  let total = 0;
  for (let index = 0; index < loops.length; index += 1) {
    const point = interiors[index];
    let depth = 0;
    if (point) {
      for (let other = 0; other < loops.length; other += 1) {
        if (other === index) continue;
        if (pointInLoop(point, loops[other])) depth += 1;
      }
    }
    const area = curveLoopArea(loops[index]);
    total += depth % 2 === 0 ? area : -area;
  }
  return total;
}

/** Суммарная площадь набора примитивов (результат операции). */
export function primitivesArea(primitives: readonly ScenePrimitive[]): number {
  return primitives.reduce((sum, item) => sum + primitiveArea(item), 0);
}

export function expectAreaNear(
  actual: number,
  expected: number,
  label: string,
  tol = AREA_TOL,
): void {
  expect(
    Math.abs(actual - expected),
    `${label}: площадь ${actual} vs аналитика ${expected} (допуск ${tol})`,
  ).toBeLessThanOrEqual(tol);
}

export interface EllipseRef {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** Эллипсы, на которых лежат A-сегменты примитива (по S0-адаптеру). */
export function ellipseRefsOf(primitive: ScenePrimitive): EllipseRef[] {
  return toCurveSegments(primitive)
    .filter((segment) => segment.kind === 'A')
    .map((segment) => ({
      cx: segment.cx,
      cy: segment.cy,
      rx: segment.rx,
      ry: segment.ry,
    }));
}

/**
 * Строгий A: каждая дуга/эллипс результата обязана лежать на одном из
 * эллипсов операндов. Новых эллипсов CSG не рождает, а подмена дуги хордами
 * или 32-угольником не даёт ни одной A-дуги — обе проверки здесь.
 */
export function expectArcsFrom(
  primitives: readonly ScenePrimitive[],
  allowed: readonly EllipseRef[],
  tol = ELLIPSE_TOL,
): void {
  const close = (left: number, right: number) => Math.abs(left - right) <= tol;
  for (const primitive of primitives) {
    for (const ref of ellipseRefsOf(primitive)) {
      const matched = allowed.some(
        (source) =>
          close(ref.cx, source.cx) &&
          close(ref.cy, source.cy) &&
          ((close(ref.rx, source.rx) && close(ref.ry, source.ry)) ||
            (close(ref.rx, source.ry) && close(ref.ry, source.rx))),
      );
      expect(
        matched,
        `${primitive.kind} ${primitive.id}: дуга (${ref.cx}, ${ref.cy}, rx=${ref.rx}, ry=${ref.ry}) не с эллипса операнда`,
      ).toBe(true);
    }
  }
}

function isLexicographicMin(points: readonly ScenePoint[]): boolean {
  if (points.length === 0) return true;
  const first = points[0];
  return points.every(
    (point) => point.x > first.x || (point.x === first.x && point.y >= first.y),
  );
}

/**
 * Канонический старт петель результата (§5.5): `polygon.points[0]` и
 * `path.contours[].start` — лексикографически минимальная вершина петли;
 * у дырок то же для их колец. Без этого merge зависел бы от порядка
 * операндов в сериализации, хотя геометрия та же.
 */
export function expectCanonicalStarts(
  primitives: readonly SceneShapePrimitive[],
): void {
  for (const primitive of primitives) {
    if (primitive.kind === 'polygon') {
      expect(
        isLexicographicMin(primitive.points),
        `polygon ${primitive.id}: первая вершина не минимальна`,
      ).toBe(true);
      for (const hole of primitive.holes ?? []) {
        expect(
          isLexicographicMin(hole),
          `polygon ${primitive.id}: дырка начинается не с минимальной вершины`,
        ).toBe(true);
      }
      continue;
    }
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      if (!contour.closed) continue;
      // Вершины петли: старт и концы сегментов (контрольные точки C — не вершины).
      const vertices: ScenePoint[] = [
        contour.start,
        ...contour.segments.map((segment) => ({
          x: segment.x,
          y: segment.y,
        })),
      ];
      expect(
        isLexicographicMin(vertices),
        `path ${primitive.id}: контур начинается не с минимальной вершины`,
      ).toBe(true);
    }
  }
}

/** Есть ли у примитива кривизна: ellipse/arc или A/C-сегменты path. */
export function operandHasCurve(primitive: ScenePrimitive): boolean {
  if (primitive.kind === 'ellipse' || primitive.kind === 'arc') return true;
  if (primitive.kind !== 'path') return false;
  return primitive.contours.some((contour) =>
    contour.segments.some(
      (segment) => segment.type === 'A' || segment.type === 'C',
    ),
  );
}

/**
 * В результате с кривыми не должно быть подмены: 32-угольник (polygon с
 * десятками вершин или path только из L) и «хорды вместо дуг» (много L при
 * одной A) ловятся по форме примитивов. Порог для L при наличии A щедрый:
 * прямые приходят только от рёбер/хорд операндов и их разбиений.
 *
 * Подсчёт идёт по контурам, а не по всему path: подмена дуги хордами
 * происходит внутри одной петли, а прямые рёбра соседних контуров (дырка
 * многоугольника, вторая часть) к дугам отношения не имеют — их суммарное
 * число иначе ложно валило бы честный результат N-операндов. C-сегменты
 * игнорируются в подсчёте прямых и дуг: кубика — не ломаная, а её
 * сохранность проверяет C2 (`expectCubicSubpieces`/`minCubes`). Контур с C
 * без A не проверяется на «уплотнённую кривую»: C в нём уже есть, а
 * оставшиеся L — легитимные прямые рёбра; если в контуре есть и A, порог
 * хорд для дуг сохраняется.
 */
export function expectNoCurveSubstitution(
  primitives: readonly SceneShapePrimitive[],
): void {
  for (const primitive of primitives) {
    if (primitive.kind === 'polygon') {
      const points =
        primitive.points.length +
        (primitive.holes ?? []).reduce((sum, ring) => sum + ring.length, 0);
      expect(
        points,
        'polygon не должен быть 32-угольной подменой кривой',
      ).toBeLessThan(16);
      continue;
    }
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      let arcs = 0;
      let lines = 0;
      let cubes = 0;
      for (const segment of contour.segments) {
        if (segment.type === 'A') arcs += 1;
        else if (segment.type === 'L') lines += 1;
        else cubes += 1;
      }
      if (arcs === 0) {
        if (cubes > 0) continue;
        expect(
          lines,
          'path из одних L не должен быть уплотнённой кривой',
        ).toBeLessThan(16);
        continue;
      }
      expect(
        lines,
        'прямых при дугах больше, чем нужно для рёбер/хорд',
      ).toBeLessThanOrEqual(4 * arcs + 8);
    }
  }
}

// ─── Детерминизм и сравнение геометрии ──────────────────────────────────────

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stripKeys(value: unknown, keys: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => stripKeys(item, keys));
  if (isPlainRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (keys.has(key)) continue;
      result[key] = stripKeys(item, keys);
    }
    return result;
  }
  return value;
}

const ID_KEYS: ReadonlySet<string> = new Set(['id']);
const STYLE_KEYS: ReadonlySet<string> = new Set([
  'id',
  'role',
  'opacity',
  'label',
  'dash',
  'dashSpacing',
  'groupId',
]);

/** Значение без id (id примитивов случайны, геометрия — нет). */
export function withoutIds(value: unknown): unknown {
  return stripKeys(value, ID_KEYS);
}

/**
 * Канонический старт замкнутого контура: лексикографически минимальная
 * вершина. S0/маппинг выбирают старт петли в зависимости от порядка
 * разбиения, поэтому при перестановке операндов одна и та же петля может
 * начинаться с другой вершины; геометрия от этого не меняется, и сравнение
 * «порядок не влияет» должно смотреть на цикл, а не на точку старта.
 */
function rotateClosedPoints(points: readonly ScenePoint[]): ScenePoint[] {
  if (points.length === 0) return [];
  let best = 0;
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    const current = points[best];
    if (point.x < current.x || (point.x === current.x && point.y < current.y)) {
      best = index;
    }
  }
  return [...points.slice(best), ...points.slice(0, best)];
}

function segmentStartOf(contour: ScenePathContour, index: number): ScenePoint {
  if (index === 0) return contour.start;
  const previous = contour.segments[index - 1];
  return { x: previous.x, y: previous.y };
}

function canonicalPathPrimitive(
  primitive: ScenePathPrimitive,
): ScenePathPrimitive {
  const contours = primitive.contours.map((contour) => {
    if (!contour.closed || contour.segments.length === 0) return contour;
    let best = 0;
    let bestPoint = segmentStartOf(contour, 0);
    for (let index = 1; index < contour.segments.length; index += 1) {
      const point = segmentStartOf(contour, index);
      if (
        point.x < bestPoint.x ||
        (point.x === bestPoint.x && point.y < bestPoint.y)
      ) {
        best = index;
        bestPoint = point;
      }
    }
    return {
      ...contour,
      start: { ...bestPoint },
      segments: [
        ...contour.segments.slice(best),
        ...contour.segments.slice(0, best),
      ],
    };
  });
  return { ...primitive, contours };
}

function canonicalPrimitive(primitive: ScenePrimitive): ScenePrimitive {
  if (primitive.kind === 'polygon') {
    return {
      ...primitive,
      points: rotateClosedPoints(primitive.points),
      ...(primitive.holes === undefined
        ? {}
        : { holes: primitive.holes.map((hole) => rotateClosedPoints(hole)) }),
    };
  }
  if (primitive.kind === 'path') return canonicalPathPrimitive(primitive);
  return primitive;
}

/**
 * Только геометрия результата: без id и стиля, с каноническим стартом
 * замкнутых контуров и колец (для сравнения при перестановке операндов).
 */
export function geometryOnly(primitives: readonly ScenePrimitive[]): unknown {
  const stripped = primitives.map(
    (primitive) => stripKeys(primitive, STYLE_KEYS) as ScenePrimitive,
  );
  return stripped.map((primitive) => canonicalPrimitive(primitive));
}

function compareGeometry(
  left: unknown,
  right: unknown,
  path: string,
  tol: number,
): void {
  if (typeof left === 'number' && typeof right === 'number') {
    expect(
      Math.abs(left - right),
      `${path}: ${left} vs ${right} (допуск ${tol})`,
    ).toBeLessThanOrEqual(tol);
    return;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    expect(left.length, `${path}.length`).toBe(right.length);
    left.forEach((item, index) =>
      compareGeometry(item, right[index], `${path}[${index}]`, tol),
    );
    return;
  }
  if (isPlainRecord(left) && isPlainRecord(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    expect(leftKeys, `${path}: ключи`).toEqual(rightKeys);
    for (const key of leftKeys) {
      compareGeometry(left[key], right[key], `${path}.${key}`, tol);
    }
    return;
  }
  expect(left, path).toEqual(right);
}

/** Геометрия без стиля совпадает с допуском (порядок операндов/ids не важен). */
export function expectSameGeometry(
  left: readonly ScenePrimitive[],
  right: readonly ScenePrimitive[],
  tol = GEOMETRY_TOL,
): void {
  compareGeometry(geometryOnly(left), geometryOnly(right), 'geometry', tol);
}

// ─── Прогон rich-API ────────────────────────────────────────────────────────

export interface OkRun {
  scene: SceneRecord;
  createdIds: string[];
  /** Новые примитивы результата в порядке сцены (z-order). */
  results: SceneShapePrimitive[];
  operands: ScenePrimitive[];
}

/**
 * Успешный `booleanOperation` с полным набором общих инвариантов: вход не
 * мутирован, операнды удалены, остальные примитивы/токены/порталы/поля не
 * тронуты, результат проходит strict v7, дуги — только с эллипсов операндов,
 * при кривых нет 32-угольной подмены. Специфичные для кейса проверки
 * (площадь, вид, разбиение на части) добавляет `expectBooleanCase`.
 */
export function runBooleanOk(scene: SceneRecord, request: CsgRequest): OkRun {
  const before = JSON.stringify(scene);
  const beforeIds = new Set(scene.primitives.map((primitive) => primitive.id));
  const result = booleanOperation(scene, request);
  if (!result.ok) {
    throw new Error(
      `booleanOperation ${request.kind} [${request.ids.join(', ')}]: отказ ${result.reason}`,
    );
  }
  expect(JSON.stringify(scene), 'входная сцена не должна мутировать').toBe(
    before,
  );
  const operandIds = new Set(request.ids);
  const operands = scene.primitives.filter((primitive) =>
    operandIds.has(primitive.id),
  );
  const results = result.scene.primitives.filter(
    (primitive): primitive is SceneShapePrimitive =>
      !beforeIds.has(primitive.id) && primitive.kind !== 'label',
  );
  expect(new Set(result.createdIds)).toEqual(
    new Set(results.map((primitive) => primitive.id)),
  );
  expect(result.createdIds).toHaveLength(results.length);
  for (const id of result.createdIds) {
    expect(beforeIds.has(id), `id ${id} должен быть новым`).toBe(false);
  }
  for (const id of request.ids) {
    expect(
      result.scene.primitives.some((primitive) => primitive.id === id),
      `операнд ${id} должен быть удалён`,
    ).toBe(false);
  }
  // Не-операнды сохраняют порядок и содержимое; токены/порталы/поля — как были.
  const untouchedBefore = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  const untouchedAfter = result.scene.primitives.filter(
    (primitive) => !result.createdIds.includes(primitive.id),
  );
  expect(untouchedAfter).toEqual(untouchedBefore);
  const beforeRest: Partial<SceneRecord> = { ...scene };
  delete beforeRest.primitives;
  const afterRest: Partial<SceneRecord> = { ...result.scene };
  delete afterRest.primitives;
  expect(afterRest).toEqual(beforeRest);
  expect(result.scene.grid).toEqual(scene.grid);
  expectStrictScene(result.scene);
  // Строгий A: дуги результата — только с эллипсов операндов.
  expectArcsFrom(
    results,
    operands.flatMap((operand) => ellipseRefsOf(operand)),
  );
  if (operands.some(operandHasCurve)) {
    expectNoCurveSubstitution(results);
  }
  expectCanonicalStarts(results);
  return {
    scene: result.scene,
    createdIds: result.createdIds,
    results,
    operands,
  };
}

/** Повторный прогон даёт ту же геометрию (без ids) и те же причины. */
export function expectDeterministic(
  scene: SceneRecord,
  request: CsgRequest,
): OkRun {
  const first = runBooleanOk(scene, request);
  const second = runBooleanOk(scene, request);
  expect(
    withoutIds(second.scene.primitives),
    'повтор операции должен дать ту же геометрию без ids',
  ).toEqual(withoutIds(first.scene.primitives));
  expect(second.createdIds).toHaveLength(first.createdIds.length);
  return first;
}

/** Отказ rich-API: причина, отсутствие сцены в ответе, вход не изменён. */
export function expectBooleanFailure(
  scene: SceneRecord,
  request: CsgRequest,
  reason: FailureReason,
): void {
  const before = JSON.stringify(scene);
  const result = booleanOperation(scene, request);
  expect(result.ok, `${request.kind}: ожидался отказ ${reason}`).toBe(false);
  if (result.ok) return;
  expect(result.reason).toBe(reason);
  expect('scene' in result, 'у отказа не должно быть поля scene').toBe(false);
  expect(JSON.stringify(scene), 'сцена при отказе не меняется').toBe(before);
}

/**
 * Обёртки на отказе: `null`, без частичных записей и без мутации входа.
 * Для subtract без явной базы старый вызов выбирает нижнюю фигуру — это
 * другая операция, поэтому сверяется только вызов с той же базой.
 */
export function expectFailureWrappers(failure: FailureCase): void {
  const before = JSON.stringify(failure.scene);
  if (failure.request.kind === 'merge') {
    expect(mergePrimitives(failure.scene, failure.request.ids)).toBeNull();
  } else {
    expect(
      subtractFromPrimitives(
        failure.scene,
        failure.request.baseId,
        failure.request.ids,
      ),
    ).toBeNull();
    if (failure.request.baseId === undefined) {
      expect(subtractPrimitives(failure.scene, failure.request.ids)).toBeNull();
    }
  }
  expect(JSON.stringify(failure.scene)).toBe(before);
}

// ─── Проверки формы результата ──────────────────────────────────────────────

export interface ArcExpectation {
  cx?: number;
  cy?: number;
  rx: number;
  ry: number;
  /** Градусы, положительное направление start→end. */
  start: number;
  end: number;
}

export interface EllipseExpectation {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface PolygonExpectation {
  points?: number;
  holes?: number;
}

export interface CaseSpec {
  /** Аналитическая площадь результата (все его примитивы). */
  area?: number;
  areaTol?: number;
  /** Виды примитивов результата в z-order. */
  kinds?: readonly ScenePrimitive['kind'][];
  /** Пустой результат: 0 примитивов и createdIds = []. */
  empty?: boolean;
  /** Суммарно A-сегментов в path + примитивов arc. */
  arcs?: number;
  /** Суммарно L-сегментов в path результата. */
  lines?: number;
  /** C-сегменты в результате (в C1 их быть не должно). */
  cubes?: number;
  /** Число контуров у каждого path результата (в порядке z-order). */
  pathContours?: readonly number[];
  /** Единственный результат — `arc` с точными полями. */
  arc?: ArcExpectation;
  /** Примитивы `ellipse` результата (в порядке z-order). */
  ellipses?: readonly EllipseExpectation[];
  /** Единственный `polygon` результата. */
  polygon?: PolygonExpectation;
  arcPrimitives?: number;
  ellipsePrimitives?: number;
  polygonPrimitives?: number;
  pathPrimitives?: number;
}

/** Спека полудиска r=2 (центр 8,8): дуга + хорда → `arc` с точными start/end. */
export function halfDiskArcSpec(start: number, end: number): CaseSpec {
  return {
    area: 2 * Math.PI,
    kinds: ['arc'],
    arc: { cx: 8, cy: 8, rx: 2, ry: 2, start, end },
  };
}

function isHalfValue(value: number): boolean {
  return Math.abs(value * 2 - Math.round(value * 2)) <= HALF_GRID_TOL;
}

function expectPointOnHalfGrid(
  point: ScenePoint,
  grid = TEST_SCENE_GRID,
): void {
  expect(
    isHalfValue(point.x) && isHalfValue(point.y),
    `вершина (${point.x}, ${point.y}) вне сетки 0.5`,
  ).toBe(true);
  expect(point.x).toBeGreaterThanOrEqual(0);
  expect(point.y).toBeGreaterThanOrEqual(0);
  expect(point.x).toBeLessThanOrEqual(grid.cols);
  expect(point.y).toBeLessThanOrEqual(grid.rows);
}

type ScenePolygonPrimitive = Extract<SceneShapePrimitive, { kind: 'polygon' }>;
type SceneEllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

export function expectPolygonShape(
  primitive: ScenePrimitive,
  expected: PolygonExpectation,
): ScenePolygonPrimitive {
  expect(primitive.kind).toBe('polygon');
  if (primitive.kind !== 'polygon') throw new Error('ожидался polygon');
  for (const point of primitive.points) expectPointOnHalfGrid(point);
  for (const hole of primitive.holes ?? []) {
    for (const point of hole) expectPointOnHalfGrid(point);
  }
  if (expected.points !== undefined) {
    expect(primitive.points, 'число вершин polygon').toHaveLength(
      expected.points,
    );
  }
  if (expected.holes !== undefined) {
    expect((primitive.holes ?? []).length, 'число дырок polygon').toBe(
      expected.holes,
    );
  }
  return primitive;
}

export function expectEllipseShape(
  primitive: ScenePrimitive,
  expected: EllipseExpectation,
): SceneEllipsePrimitive {
  expect(primitive.kind).toBe('ellipse');
  if (primitive.kind !== 'ellipse') throw new Error('ожидался ellipse');
  expect(primitive.cx).toBeCloseTo(expected.cx, 6);
  expect(primitive.cy).toBeCloseTo(expected.cy, 6);
  expect(primitive.rx).toBeCloseTo(expected.rx, 6);
  expect(primitive.ry).toBeCloseTo(expected.ry, 6);
  // Bbox эллипса — на 0.5 и в пределах сетки (строгая v7-валидация).
  expectPointOnHalfGrid({
    x: primitive.cx - primitive.rx,
    y: primitive.cy - primitive.ry,
  });
  expectPointOnHalfGrid({
    x: primitive.cx + primitive.rx,
    y: primitive.cy + primitive.ry,
  });
  return primitive;
}

export function expectArcShape(
  primitive: ScenePrimitive,
  expected: ArcExpectation,
): SceneArcPrimitive {
  expect(primitive.kind).toBe('arc');
  if (primitive.kind !== 'arc') throw new Error('ожидался arc');
  expect(primitive.closed).toBe(true);
  expect(primitive.width, 'у closed arc не должно быть width').toBeUndefined();
  if (expected.cx !== undefined)
    expect(primitive.cx).toBeCloseTo(expected.cx, 6);
  if (expected.cy !== undefined)
    expect(primitive.cy).toBeCloseTo(expected.cy, 6);
  expect(primitive.rx).toBeCloseTo(expected.rx, 6);
  expect(primitive.ry).toBeCloseTo(expected.ry, 6);
  expect(primitive.start, 'start дуги').toBeCloseTo(expected.start, 4);
  expect(primitive.end, 'end дуги').toBeCloseTo(expected.end, 4);
  return primitive;
}

/** Собрать все координаты примитива (для проверки «снап не применялся»). */
function coordinateValues(primitive: ScenePrimitive): number[] {
  if (primitive.kind === 'label') return [primitive.x, primitive.y];
  if (primitive.kind === 'rect') {
    return [primitive.x, primitive.y, primitive.w, primitive.h];
  }
  if (primitive.kind === 'ellipse') {
    return [
      primitive.cx,
      primitive.cy,
      primitive.rx,
      primitive.ry,
      primitive.cx - primitive.rx,
      primitive.cy - primitive.ry,
    ];
  }
  if (primitive.kind === 'arc') {
    return [
      primitive.cx,
      primitive.cy,
      primitive.rx,
      primitive.ry,
      primitive.cx + primitive.rx,
      primitive.cy + primitive.ry,
    ];
  }
  if (primitive.kind === 'path') {
    const values: number[] = [];
    for (const contour of primitive.contours) {
      values.push(contour.start.x, contour.start.y);
      for (const segment of contour.segments) {
        values.push(segment.x, segment.y);
        if (segment.type === 'C') {
          values.push(segment.c1x, segment.c1y, segment.c2x, segment.c2y);
        }
      }
    }
    return values;
  }
  const values: number[] = [];
  for (const point of primitive.points) values.push(point.x, point.y);
  if (primitive.kind === 'polygon') {
    for (const hole of primitive.holes ?? []) {
      for (const point of hole) values.push(point.x, point.y);
    }
  }
  return values;
}

/** Off-grid геометрия не снапится к 0.5: хотя бы одна координата — не половина. */
export function expectOffGrid(primitive: ScenePrimitive): void {
  const values = coordinateValues(primitive);
  expect(
    values.some((value) => !isHalfValue(value)),
    `${primitive.kind} ${primitive.id}: все координаты на 0.5 — результат мог быть заснаплен`,
  ).toBe(true);
}

function expectPathShape(primitive: ScenePrimitive): ScenePathPrimitive {
  expect(primitive.kind).toBe('path');
  if (primitive.kind !== 'path') throw new Error('ожидался path');
  expect(primitive.fillRule).toBe('evenodd');
  for (const contour of primitive.contours) {
    expect(contour.closed).toBe(true);
    expect(contour.segments.length).toBeGreaterThanOrEqual(2);
  }
  return primitive;
}

function segmentTotals(results: readonly SceneShapePrimitive[]): {
  arcs: number;
  lines: number;
  cubes: number;
} {
  let arcs = 0;
  let lines = 0;
  let cubes = 0;
  for (const primitive of results) {
    if (primitive.kind === 'arc') {
      arcs += 1;
      continue;
    }
    if (primitive.kind !== 'path') continue;
    for (const contour of primitive.contours) {
      for (const segment of contour.segments) {
        if (segment.type === 'A') arcs += 1;
        else if (segment.type === 'L') lines += 1;
        else cubes += 1;
      }
    }
  }
  return { arcs, lines, cubes };
}

/**
 * Кейс корпуса: успешный прогон + детерминизм (повтор даёт ту же геометрию
 * без ids) + аналитическая площадь и форма результата по спецификации.
 */
export function expectBooleanCase(
  scene: SceneRecord,
  request: CsgRequest,
  spec: CaseSpec = {},
): OkRun {
  // `expectDeterministic` уже прогнал операцию дважды и сверил геометрию без ids.
  const run = expectDeterministic(scene, request);
  const { results } = run;
  const paths = results.filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
  const arcs = results.filter(
    (primitive): primitive is SceneArcPrimitive => primitive.kind === 'arc',
  );
  const ellipses = results.filter((primitive) => primitive.kind === 'ellipse');
  const polygons = results.filter((primitive) => primitive.kind === 'polygon');
  const totals = segmentTotals(results);

  if (spec.empty) {
    expect(results, 'пустой результат: примитивов нет').toEqual([]);
    expect(run.createdIds, 'пустой результат: createdIds пуст').toEqual([]);
  }
  if (spec.kinds !== undefined) {
    expect(
      results.map((primitive) => primitive.kind),
      'виды результата',
    ).toEqual(spec.kinds);
  }
  if (spec.area !== undefined) {
    expectAreaNear(
      primitivesArea(results),
      spec.area,
      'результат',
      spec.areaTol,
    );
  } else if (spec.empty) {
    expect(primitivesArea(results)).toBe(0);
  }
  if (spec.arcs !== undefined) {
    expect(totals.arcs, 'A-сегменты результата').toBe(spec.arcs);
  }
  if (spec.lines !== undefined) {
    expect(totals.lines, 'L-сегменты результата').toBe(spec.lines);
  }
  if (spec.cubes !== undefined) {
    expect(totals.cubes, 'C-сегменты результата').toBe(spec.cubes);
  }
  if (spec.pathContours !== undefined) {
    expect(
      paths.map((primitive) => primitive.contours.length),
      'контуры path',
    ).toEqual(spec.pathContours);
  }
  if (spec.arcPrimitives !== undefined) {
    expect(arcs.length, 'примитивы arc').toBe(spec.arcPrimitives);
  }
  if (spec.ellipsePrimitives !== undefined) {
    expect(ellipses.length, 'примитивы ellipse').toBe(spec.ellipsePrimitives);
  }
  if (spec.polygonPrimitives !== undefined) {
    expect(polygons.length, 'примитивы polygon').toBe(spec.polygonPrimitives);
  }
  if (spec.pathPrimitives !== undefined) {
    expect(paths.length, 'примитивы path').toBe(spec.pathPrimitives);
  }
  if (spec.arc !== undefined) {
    expect(results, 'arc — единственный результат').toHaveLength(1);
    expectArcShape(results[0], spec.arc);
  }
  if (spec.ellipses !== undefined) {
    expect(ellipses, 'число ellipse результата').toHaveLength(
      spec.ellipses.length,
    );
    spec.ellipses.forEach((expected, index) =>
      expectEllipseShape(ellipses[index], expected),
    );
  }
  if (spec.polygon !== undefined) {
    expect(polygons, 'polygon в результате').toHaveLength(1);
    expectPolygonShape(polygons[0], spec.polygon);
  }
  for (const path of paths) expectPathShape(path);
  return run;
}

// ─── Табличный прогон кейсов ────────────────────────────────────────────────

export interface CaseEntry {
  name: string;
  shapes: ScenePrimitive[];
  kind?: 'merge' | 'subtract';
  /** База вычитания — верхний (последний) операнд; иначе нижний выбранный. */
  base?: 'last';
  spec: CaseSpec;
}

/** Зарегистрировать таблицу аналитических кейсов (по одному `it` на строку). */
export function defineCaseTable(entries: readonly CaseEntry[]): void {
  it.each(entries)('$name', (entry: CaseEntry) => {
    const { shapes, kind = 'merge', base, spec } = entry;
    const scene = csgScene(shapes);
    const baseId = base === 'last' ? shapes[shapes.length - 1].id : undefined;
    expectBooleanCase(scene, requestFor(shapes, kind, baseId), spec);
  });
}

// ─── Оракул S0 и fuzz ────────────────────────────────────────────────────────

/**
 * Площадь Fold-оракула: S0 `booleanCurved` бинарный, поэтому N операндов
 * сворачиваются последовательно (union и difference ассоциативны для
 * регионов). Это независимая от CSG-ядра проверка площади: та же S0-геометрия,
 * но другой конвейер (бинарный, без N-предиката, маппинга и лимитов).
 */
export function oracleFoldArea(
  kind: 'merge' | 'subtract',
  shapes: readonly ScenePrimitive[],
): { ok: true; area: number } | { ok: false; reason: string } {
  const regions: CurveRegion[] = [];
  for (const shape of shapes) {
    const region = toCurveRegion(shape);
    if (!region || region.contours.length === 0) {
      return { ok: false, reason: 'invalid_operands' };
    }
    regions.push(region);
  }
  let current = regions[0];
  for (let index = 1; index < regions.length; index += 1) {
    const step = booleanCurved(
      kind === 'merge' ? 'union' : 'difference',
      current,
      regions[index],
    );
    if (!step.ok) return { ok: false, reason: step.reason };
    current = componentsToCurveRegion(step.components);
  }
  const measured = booleanCurved('union', current, { contours: [] });
  if (!measured.ok) return { ok: false, reason: measured.reason };
  return { ok: true, area: measured.area };
}

export const FUZZ_SEED = 0x51cec0de;
export const FUZZ_COUNT = 30;

export interface FuzzCase {
  id: string;
  kind: 'merge' | 'subtract';
  /** Операнды в порядке сцены; для subtract первый — база. */
  shapes: ScenePrimitive[];
  families: string[];
}

function pickInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Случайное значение на сетке 0.5 в диапазоне [min, max]. */
function pickHalf(rng: () => number, min: number, max: number): number {
  return min + pickInt(rng, 0, Math.round((max - min) * 2)) / 2;
}

function fuzzOperand(
  rng: () => number,
  family: string,
  id: string,
): ScenePrimitive | null {
  switch (family) {
    case 'rect': {
      const w = pickHalf(rng, 2, 4);
      const h = pickHalf(rng, 2, 3.5);
      const x = pickHalf(rng, 4, 10);
      const y = pickHalf(rng, 4, 10);
      return rectPrimitive(id, x, y, w, h);
    }
    case 'ellipse': {
      const rx = pickHalf(rng, 1.5, 3);
      let ry = pickHalf(rng, 1.5, 2.5);
      // Осевые эллипсы, а не круги: круг — отдельное семейство.
      if (ry === rx) ry += 0.5;
      return ellipsePrimitive(
        id,
        pickHalf(rng, 8, 16),
        pickHalf(rng, 6, 10),
        rx,
        ry,
      );
    }
    case 'circle': {
      return circlePrimitive(
        id,
        pickHalf(rng, 8, 16),
        pickHalf(rng, 6, 10),
        pickHalf(rng, 1.5, 3),
      );
    }
    case 'arc': {
      const start = pickInt(rng, 0, 23) * 15;
      const sweep = pickInt(rng, 6, 16) * 15;
      return arcPrimitive(
        id,
        pickHalf(rng, 9, 15),
        pickHalf(rng, 6, 10),
        pickHalf(rng, 2, 3),
        pickHalf(rng, 1.5, 2.5),
        start,
        start + sweep,
        { closed: true, role: 'water' },
      );
    }
    case 'pathL': {
      // Off-grid четырёхугольник: на 0.5 он ушёл бы в polygon, а кейс — про path L.
      const cx = pickHalf(rng, 9, 15) + 0.25;
      const cy = pickHalf(rng, 6, 10) + 0.25;
      const a = pickHalf(rng, 1.5, 2.5);
      const b = pickHalf(rng, 1.5, 2.5);
      return lPathPrimitive(id, [
        [cx - a, cy - b],
        [cx + a + 0.25, cy - b],
        [cx + a, cy + b + 0.25],
        [cx - a - 0.25, cy + b],
      ]);
    }
    case 'pathA': {
      if (rng() < 0.5) {
        // Полный круг off-grid: bbox не на 0.5, поэтому только path с 2 A.
        return circlePathPrimitive(
          id,
          pickHalf(rng, 9, 15) + 0.25,
          pickHalf(rng, 6, 10) + 0.25,
          pickHalf(rng, 1.75, 2.75),
        );
      }
      return ellipsePathPrimitive(
        id,
        pickHalf(rng, 9, 15),
        pickHalf(rng, 6, 10),
        pickHalf(rng, 2, 3),
        pickHalf(rng, 1.5, 2.5),
        pickInt(rng, 1, 5) * 15,
      );
    }
    default:
      return null;
  }
}

const FUZZ_FAMILIES = [
  'rect',
  'ellipse',
  'circle',
  'arc',
  'pathL',
  'pathA',
] as const;

function sameShapeGeometry(
  left: ScenePrimitive,
  right: ScenePrimitive,
): boolean {
  return JSON.stringify(withoutIds(left)) === JSON.stringify(withoutIds(right));
}

/** Детерминированные fuzz-кейсы: 2–3 операнда, merge/subtract, L/A-семейства. */
export function generateFuzzCases(count = FUZZ_COUNT): FuzzCase[] {
  const rng = mulberry32(FUZZ_SEED);
  const cases: FuzzCase[] = [];
  for (let index = 0; index < count; index += 1) {
    const kind = rng() < 0.55 ? 'merge' : 'subtract';
    const operandCount = rng() < 0.5 ? 2 : 3;
    const shapes: ScenePrimitive[] = [];
    const families: string[] = [];
    for (let position = 0; position < operandCount; position += 1) {
      const family = FUZZ_FAMILIES[pickInt(rng, 0, FUZZ_FAMILIES.length - 1)];
      // Точное совпадение геометрии исключаем: это отдельный кейс корпуса,
      // а fuzz проверяет общий случай (иначе совпадение съедает проверку формы).
      let shape: ScenePrimitive | null = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = fuzzOperand(rng, family, shapeId());
        if (
          candidate &&
          !shapes.some((other) => sameShapeGeometry(other, candidate))
        ) {
          shape = candidate;
          break;
        }
      }
      if (!shape) {
        throw new Error(`fuzz: не удалось подобрать операнд ${family}`);
      }
      shapes.push(shape);
      families.push(family);
    }
    cases.push({ id: `fuzz-${index + 1}`, kind, shapes, families });
  }
  return cases;
}

export const FUZZ_CASES: readonly FuzzCase[] = generateFuzzCases();

// ─── Замеры ──────────────────────────────────────────────────────────────────

export type PerfFamily = 'simple' | 'denseL' | 'denseA';

export interface PerfScenario {
  id: string;
  family: PerfFamily;
  size: number;
  kind: 'merge' | 'subtract';
  shapes: ScenePrimitive[];
}

function simplePerfShapes(count: number): ScenePrimitive[] {
  // Цепочка перекрывающихся прямоугольников и кругов вдоль оси X: связный
  // результат с дугами, но без плотного пересечения всех со всеми.
  const shapes: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = 4.5 + index * 1.0;
    shapes.push(index % 2 === 0 ? rect(x, 7, 3, 2) : circle(x + 1.5, 8, 1.5));
  }
  return shapes;
}

function densePerfShapes(
  count: number,
  family: 'denseL' | 'denseA',
): ScenePrimitive[] {
  // N кластеров по 4 фигуры на кольце вокруг центра сцены. Внутри кластера
  // фигуры не пересекаются: один path — evenodd-регион, и перекрытие его
  // контуров вычитало бы друг друга, а не складывалось. Плотность даёт
  // перекрытие соседних кластеров: много пересечений и дуг на границе.
  const shapes: ScenePrimitive[] = [];
  const offsets: readonly XY[] =
    family === 'denseA'
      ? [
          [-1.0, -0.85],
          [1.0, -0.85],
          [-1.0, 0.85],
          [1.0, 0.85],
        ]
      : [
          [-0.95, -0.85],
          [0.95, -0.85],
          [-0.95, 0.85],
          [0.95, 0.85],
        ];
  for (let index = 0; index < count; index += 1) {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const cx = 12 + 2.6 * Math.cos(angle) + 0.25;
    const cy = 8 + 2.2 * Math.sin(angle) + 0.25;
    const contours: PathContourSpec[] = offsets.map(([dx, dy], slot) => {
      const centerX = cx + dx;
      const centerY = cy + dy;
      if (family === 'denseA') {
        const r = 0.55 + 0.05 * ((index + slot) % 3);
        return {
          closed: true,
          start: [centerX + r, centerY],
          segments: [
            arcTo(centerX - r, centerY, r, r),
            arcTo(centerX + r, centerY, r, r),
          ],
        };
      }
      const r = 0.75 + 0.05 * ((index + slot) % 3);
      const points: XY[] = [];
      for (let vertex = 0; vertex < 6; vertex += 1) {
        const vertexAngle = (Math.PI / 3) * vertex;
        points.push([
          centerX + r * Math.cos(vertexAngle),
          centerY + r * Math.sin(vertexAngle),
        ]);
      }
      return lContour(points);
    });
    shapes.push(pathPrimitive(shapeId(), contours));
  }
  return shapes;
}

/** Сценарии замеров: 2/5/10 фигур, простые и плотные L/A, merge и subtract. */
export function perfScenarios(): PerfScenario[] {
  const scenarios: PerfScenario[] = [];
  for (const size of [2, 5, 10]) {
    const families: readonly [PerfFamily, () => ScenePrimitive[]][] = [
      ['simple', () => simplePerfShapes(size)],
      ['denseL', () => densePerfShapes(size, 'denseL')],
      ['denseA', () => densePerfShapes(size, 'denseA')],
    ];
    for (const [family, build] of families) {
      for (const kind of ['merge', 'subtract'] as const) {
        scenarios.push({
          id: `${family}-${size}-${kind}`,
          family,
          size,
          kind,
          shapes: build(),
        });
      }
    }
  }
  return scenarios;
}

/**
 * Время `iterations` прогонов сцены (после прогрева); мс. В замер входит
 * только сама операция: проверки strict/инвариантов идут до и после цикла,
 * чтобы не искажать цифры и не делать тест хрупким по времени.
 */
export function timeBoolean(
  scene: SceneRecord,
  request: CsgRequest,
  iterations = 5,
): number[] {
  // Прогрев: JIT и первичная инициализация S0; заодно полный набор инвариантов.
  runBooleanOk(scene, request);
  const runs: number[] = [];
  let last: SceneRecord | null = null;
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    const result = booleanOperation(scene, request);
    const elapsed = performance.now() - started;
    if (!result.ok) {
      throw new Error(`замер: отказ ${result.reason}`);
    }
    runs.push(elapsed);
    last = result.scene;
  }
  if (last) expectStrictScene(last);
  return runs;
}

export function summarizeRuns(runs: readonly number[]): {
  median: number;
  max: number;
} {
  const sorted = [...runs].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];
  return { median, max: sorted[sorted.length - 1] };
}

// ─── Лимиты и ошибки: сцены-кейсы ───────────────────────────────────────────

export interface FailureCase {
  name: string;
  scene: SceneRecord;
  request: CsgRequest;
  reason: FailureReason;
  /** Ожидание `canBoolean` до операции (замкнутость ещё не значит «валидно»). */
  canBoolean: boolean;
}

/** Полилиния-«пила» на 0.5: ровно `count` точек бюджета, не операнд. */
function zigzagPolyline(
  id: string,
  count: number,
  row: number,
): SceneShapePrimitive {
  const points: XY[] = [];
  for (let index = 0; index < count; index += 1) {
    points.push([
      0.5 + (index % 16) * 0.5,
      8 + row * 0.5 + Math.floor(index / 16) * 0.5,
    ]);
  }
  return polylinePrimitive(id, points);
}

export function zigzagBudgetFillers(): ScenePrimitive[] {
  const fillers: ScenePrimitive[] = [];
  for (let row = 0; row < 9; row += 1) {
    fillers.push(zigzagPolyline(`sp_${String(3_000_000_000 + row)}`, 64, row));
  }
  fillers.push(zigzagPolyline('sp_3000000009', 14, 9));
  return fillers;
}

function fillerLabels(count: number): ScenePrimitive[] {
  const labels: ScenePrimitive[] = [];
  for (let index = 0; index < count; index += 1) {
    labels.push(
      labelPrimitive(
        `sp_${String(2_000_000_000 + index)}`,
        0.5 + (index % 46) * 0.5,
        12 + Math.floor(index / 46) * 0.5,
        'м',
      ),
    );
  }
  return labels;
}

/** Бюджет 600: остаток 590 + две оси-эллипса; результат (4 A) не влезает в 10. */
export function budgetOverflowCase(): FailureCase {
  const fillers = zigzagBudgetFillers();
  const first = ellipse(8, 8, 4, 2);
  const second = ellipse(8, 8, 2, 4);
  return {
    name: 'бюджет 600: результат из 4 дуг не влезает в остаток',
    scene: csgScene([...fillers, first, second]),
    request: requestFor([first, second], 'merge'),
    reason: 'limit',
    canBoolean: true,
  };
}

/** Бюджет 600: остаток 580 + те же два эллипса; результат укладывается. */
export function budgetFitCase(): {
  scene: SceneRecord;
  request: CsgRequest;
  first: ScenePrimitive;
  second: ScenePrimitive;
} {
  const fillers = zigzagBudgetFillers().filter((_, index) => index < 9);
  // 9 полилиний по 64 = 576; добавляем 4-точечную — итого 580.
  fillers.push(zigzagPolyline('sp_3000000010', 4, 9));
  const first = ellipse(8, 8, 4, 2);
  const second = ellipse(8, 8, 2, 4);
  return {
    scene: csgScene([...fillers, first, second]),
    request: requestFor([first, second], 'merge'),
    first,
    second,
  };
}

/** 300 примитивов: 298 меток + rect + path из 4 кругов; результат = 5 частей. */
export function primitivesLimitCase(): FailureCase {
  const base = rect(1, 1, 3, 2);
  const clip = multiCirclePath(
    [
      [7, 2],
      [9, 2],
      [7, 4],
      [9, 4],
    ],
    0.5,
  );
  return {
    name: '>300 примитивов: 298 меток + 5 частей результата',
    scene: csgScene([...fillerLabels(298), base, clip]),
    request: requestFor([base, clip], 'merge'),
    reason: 'limit',
    canBoolean: true,
  };
}

/** 32 круглых дырки + внешний контур = 33 контура одного path → limit. */
export function contoursLimitCase(): FailureCase {
  const base = rect(1, 1, 13, 7);
  const centers: XY[] = [];
  for (let row = 0; row < 4; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      centers.push([2 + column * 1.5, 2 + row * 1.5]);
    }
  }
  const clip = multiCirclePath(centers, 0.5);
  return {
    name: 'path >32 контуров: 32 круглые дырки',
    scene: csgScene([base, clip]),
    request: requestFor([base, clip], 'subtract'),
    reason: 'limit',
    canBoolean: true,
  };
}

const COMB_TEETH = 63;
const COMB_PITCH = 0.35;
const COMB_WIDTH = 0.12;
const COMB_START_X = 0.75;

/**
 * Гребёнка из 63 прямоугольных зубьев: сверху или снизу. Зубья входят в
 * базовый прямоугольник на 1 клетку, спина лежит вне него. Off-grid L-контур
 * на 255 сегментов (в лимите операнда) — из двух таких получается результат
 * на 508 сегментов, что больше 256.
 */
function combPath(id: string, side: 'top' | 'bottom'): ScenePathPrimitive {
  const segments = [];
  const teeth: { x: number; tip: number }[] = [];
  for (let index = 0; index < COMB_TEETH; index += 1) {
    const x = COMB_START_X + index * COMB_PITCH;
    teeth.push({
      x,
      tip: side === 'top' ? 2.0 : 14.0,
    });
  }
  const spineOuter = side === 'top' ? 0.25 : 15.75;
  const spineInner = side === 'top' ? 0.75 : 15.25;
  segments.push(lineTo(23.75, spineOuter));
  segments.push(lineTo(23.75, spineInner));
  for (let index = teeth.length - 1; index >= 0; index -= 1) {
    const tooth = teeth[index];
    segments.push(lineTo(tooth.x + COMB_WIDTH, spineInner));
    segments.push(lineTo(tooth.x + COMB_WIDTH, tooth.tip));
    segments.push(lineTo(tooth.x, tooth.tip));
    segments.push(lineTo(tooth.x, spineInner));
  }
  segments.push(lineTo(0.25, spineInner));
  return pathPrimitive(id, [
    { closed: true, start: [0.25, spineOuter], segments },
  ]);
}

/** Off-grid прямоугольник базой: 4 L, чтобы результат ушёл в path, а не polygon. */
function offGridBase(): ScenePathPrimitive {
  return lPathPrimitive('sp_3100000001', [
    [0.25, 1.0],
    [23.75, 1.0],
    [23.75, 15.0],
    [0.25, 15.0],
  ]);
}

/** >256 сегментов: две гребёнки по 63 зуба вырезают 508-сегментный контур. */
export function segmentsLimitCase(): FailureCase {
  const base = offGridBase();
  const top = combPath('sp_3100000002', 'top');
  const bottom = combPath('sp_3100000003', 'bottom');
  return {
    name: 'path >256 сегментов: две гребёнки по 63 зуба',
    scene: csgScene([top, bottom, base]),
    request: requestFor([top, bottom, base], 'subtract', base.id),
    reason: 'limit',
    canBoolean: true,
  };
}

/** Открытые/невалидные операнды: все обязаны дать `invalid_operands`. */
export function invalidOperandCases(): FailureCase[] {
  const base = () => rect(6, 6, 4, 4);
  const cases: FailureCase[] = [];
  const add = (
    name: string,
    shapes: ScenePrimitive[],
    kind: 'merge' | 'subtract',
    canBoolean: boolean,
    baseId?: string,
  ): void => {
    cases.push({
      name,
      scene: csgScene(shapes),
      request: requestFor(shapes, kind, baseId),
      reason: 'invalid_operands',
      canBoolean,
    });
  };

  const close = base();
  const line = polyline([
    [2, 2],
    [5, 5],
    [2, 5],
  ]);
  add('полилиния — не область', [close, line], 'merge', false);

  const openArc = arc(8, 8, 2, 2, 0, 180, {
    closed: false,
    width: 0.24,
    role: 'wall',
  });
  add('открытая дуга (стена) — не область', [close, openArc], 'merge', false);

  const open = openPath([
    [2, 2],
    [5, 2],
    [5, 5],
  ]);
  add('открытый path — не область', [close, open], 'merge', false);

  const openWall = openPath(
    [
      [2, 2],
      [5, 2],
      [5, 5],
    ],
    { role: 'wall' },
  );
  add('открытая стена-path — не область', [close, openWall], 'merge', false);

  const mark = label(2, 2, 'Метка');
  add('метка — не операнд', [close, mark], 'merge', false);

  add('меньше двух операндов', [close], 'merge', false);

  const other = circle(8, 8, 2);
  const unknownId = {
    kind: 'merge' as const,
    ids: [close.id, 'sp_9999999999'],
  };
  cases.push({
    name: 'неизвестный id операнда',
    scene: csgScene([close, other]),
    request: unknownId,
    reason: 'invalid_operands',
    canBoolean: false,
  });

  cases.push({
    name: 'baseId не входит в ids',
    scene: csgScene([close, other]),
    request: {
      kind: 'subtract',
      ids: [close.id, other.id],
      baseId: 'sp_9999999999',
    },
    reason: 'invalid_operands',
    canBoolean: true,
  });

  cases.push({
    name: 'дубликат id в ids',
    scene: csgScene([close, other]),
    request: { kind: 'merge', ids: [close.id, close.id] },
    reason: 'invalid_operands',
    canBoolean: false,
  });

  // Замкнутый контур из двух L туда-обратно: валиден по форме, но площадь 0.
  const zeroArea = pathPrimitive(shapeId(), [
    {
      closed: true,
      start: [8, 8],
      segments: [lineTo(10, 8), lineTo(8, 8)],
    },
  ]);
  cases.push({
    name: 'нулевая площадь операнда',
    scene: csgScene([close, zeroArea]),
    request: requestFor([close, zeroArea], 'merge'),
    reason: 'invalid_operands',
    canBoolean: true,
  });

  return cases;
}

// ─── Реэкспорт аналитики для тестов ─────────────────────────────────────────

export {
  circleArea,
  ellipseArea,
  lensArea,
  polygonArea,
  TAU,
} from './csg-shapes';
