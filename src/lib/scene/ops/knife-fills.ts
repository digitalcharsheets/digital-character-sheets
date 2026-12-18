import { newScenePrimitiveId } from '@/lib/storage/shared';

import { pointInPolygon, polygonArea, segmentsIntersect } from '../geometry';
import { SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  ScenePathContour,
  ScenePoint,
  ScenePrimitive,
  SceneShapePrimitive,
} from '../model';
import {
  booleanCurved,
  curveComponentsArea,
  flattenContour,
  intersectSegments,
  pointInRegion,
  segmentPartialLength,
  splitRegionByLine,
  toCurveContours,
  toCurveRegion,
  type CurveArc,
  type CurveContour,
  type CurveSegment,
  type SegmentIntersection,
} from './curve';
import {
  abortKnifeGeometry,
  componentsToPathPrimitives,
  curveLineSegment,
  fillWidth,
  KNIFE_MIN_AREA,
  KNIFE_POINT_EPS,
  makeClosedArcPrimitive,
  makePathPrimitive,
  openContoursOfPath,
  pointDistance,
  styleFields,
} from './knife-curves';
import { ellipseGeometry, splitEllipseByLine } from './knife-ellipse';
import {
  clipping,
  closeRing,
  primitivePolygon,
  RING_POINT_LIMIT,
  ringToPoints,
  simplify,
  type MultiPolygon,
  type Polygon,
  type Ring,
} from './polygon-geometry';

/**
 * ─── LANDMARK: KNIFE FILLS ────────────────────────────────────────────────
 * Заливки под ножом: Split (полуплоскости) и Window (щель-полоса ширины
 * `windowSize` вдоль отрезка `a`–`b`, квадратные торцы, лишнее отсекается
 * фигурой).
 *
 * Правила по типам:
 *  - `ellipse` Split — две закрытые `arc` (дуга + хорда) с точными углами;
 *  - `arc` closed и `path` без кубик — ядро L/A/C: Split через
 *    `splitRegionByLine`, Window через `booleanCurved` (строгие дуги в
 *    результате `path`);
 *  - `rect`/`polygon` Window — `polygon-clipping`; если все вершины легли на
 *    шаг 0.5, результат остаётся `polygon`, иначе — off-grid `path` из `L`;
 *  - `path` с кубиками в замкнутых контурах (Window) — ВРЕМЕННО адаптивное
 *    уплотнение до `path` L: это осознанный компромисс до точного CSG,
 *    кубики/дуги в нём не сохраняются; Split кубики сохраняет (de Casteljau).
 *
 * Касание/промах/полностью съеденная фигура — `null` (no-op); сбой ядра или
 * вырожденный случай — `abortKnifeGeometry`, диспетчер отменяет операцию.
 */

/** Допуск уплотнения кубических заливок под Window (временный путь). */
const CUBIC_FILL_TOLERANCE = 0.01;
/** Полуширина полосы-щели: `windowSize` — полная ширина. */
const STRIP_HALF = 0.5;

type EllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

interface Strip {
  corners: ScenePoint[];
}

interface RingPart {
  outer: ScenePoint[];
  holes: ScenePoint[][];
  area: number;
}

/** Замкнутый прямолинейный контур (полоса-щель) как регион ядра. */
function polygonCurveRegion(points: readonly ScenePoint[]): {
  contours: CurveContour[];
} {
  const segments: CurveSegment[] = [];
  for (let index = 0; index < points.length; index += 1) {
    segments.push(
      curveLineSegment(points[index], points[(index + 1) % points.length]),
    );
  }
  return { contours: [{ closed: true, segments }] };
}

/** Координата лежит на шаге сетки 0.5 (для выбора `polygon` у прямых заливок). */
function isHalfGrid(value: number): boolean {
  return Math.abs(value * 2 - Math.round(value * 2)) <= 1e-6;
}

function buildStrip(
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): Strip | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 1e-9)) return null;
  const ux = dx / length;
  const uy = dy / length;
  // Нормаль к отрезку; полоса симметрична, знак не важен.
  const nx = -uy;
  const ny = ux;
  const half = windowSize * STRIP_HALF;
  return {
    corners: [
      { x: a.x + nx * half, y: a.y + ny * half },
      { x: b.x + nx * half, y: b.y + ny * half },
      { x: b.x - nx * half, y: b.y - ny * half },
      { x: a.x - nx * half, y: a.y - ny * half },
    ],
  };
}

// ─── Кольца и площади ───────────────────────────────────────────────────────

function ringVertices(ring: Ring): ScenePoint[] {
  const points = ring.map(([x, y]) => ({ x, y }));
  if (
    points.length > 1 &&
    pointDistance(points[0], points[points.length - 1]) <= 1e-9
  ) {
    points.pop();
  }
  return points;
}

function dedupeRing(points: readonly ScenePoint[]): ScenePoint[] {
  const out: ScenePoint[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && pointDistance(last, point) <= 1e-9) continue;
    out.push({ x: point.x, y: point.y });
  }
  if (out.length > 1 && pointDistance(out[0], out[out.length - 1]) <= 1e-9) {
    out.pop();
  }
  return out;
}

function polygonAreaOf(polygon: Polygon): number {
  const outer = polygon[0];
  if (!outer) return 0;
  let area = polygonArea(dedupeRing(ringVertices(outer)));
  for (let index = 1; index < polygon.length; index += 1) {
    area -= polygonArea(dedupeRing(ringVertices(polygon[index])));
  }
  return Math.max(0, area);
}

function multiPolygonArea(polygons: readonly Polygon[]): number {
  let total = 0;
  for (const polygon of polygons) total += polygonAreaOf(polygon);
  return total;
}

function clampParam(t: number): number {
  return Math.min(1, Math.max(0, t));
}

function segmentCrossesRing(
  a: ScenePoint,
  b: ScenePoint,
  ring: readonly ScenePoint[],
): boolean {
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    if (segmentsIntersect(a, b, ring[index], next)) return true;
  }
  return false;
}

// ─── Split заливок ──────────────────────────────────────────────────────────

/**
 * Эллипс-заливка: две закрытые `arc` (дуга + хорда). Углы — из аналитики
 * пересечения прямой с эллипсом, поэтому концы точные (off-grid), а дуги
 * ровные; положительная сторона прямой идёт первой. Подпись — у большей
 * половины (при равенстве у первой). `null` — касание/промах.
 */
function splitEllipseFill(
  primitive: EllipsePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): ScenePrimitive[] | null {
  const geometry = ellipseGeometry({
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
  });
  const split = splitEllipseByLine(geometry, a, b);
  if (!split) return null;
  const parts: Array<{ arc: CurveArc; area: number }> = [];
  const minRadius = Math.min(geometry.rx, geometry.ry);
  for (const item of split) {
    // Кусок короче точки (r·sweep) или нулевой площади — касание/вырождение.
    if (!((item.end - item.start) * minRadius > KNIFE_POINT_EPS)) continue;
    if (!(item.area > 1e-9)) continue;
    parts.push({
      arc: {
        kind: 'A',
        cx: primitive.cx,
        cy: primitive.cy,
        rx: primitive.rx,
        ry: primitive.ry,
        rotation: 0,
        start: item.start,
        end: item.end,
      },
      area: item.area,
    });
  }
  if (parts.length === 0) return null;
  let labelIndex = 0;
  for (let index = 1; index < parts.length; index += 1) {
    if (parts[index].area > parts[labelIndex].area) labelIndex = index;
  }
  const created: ScenePrimitive[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const arc = makeClosedArcPrimitive(
      parts[index].arc,
      primitive,
      index === labelIndex ? primitive.label : undefined,
    );
    if (arc) created.push(arc);
  }
  return created.length > 0 ? created : null;
}

/**
 * Заливка `arc`/`path` без особого случая: полуплоскости ядра. Обе стороны
 * считаются до сборки; пустая сторона (касание/ребро вдоль прямой) — no-op.
 * Положительная сторона первой; компонента — отдельный замкнутый `path`
 * (дырки — внутренние контуры), открытые контуры исходного `path` остаются
 * за первой частью.
 */
function splitClosedRegionFill(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const region = toCurveRegion(primitive);
  if (!region) return null;
  const result = splitRegionByLine(region, curveLineSegment(a, b));
  if (!result.ok) abortKnifeGeometry();
  const positiveArea =
    result.positive.length === 0 ? 0 : curveComponentsArea(result.positive);
  const negativeArea =
    result.negative.length === 0 ? 0 : curveComponentsArea(result.negative);
  if (!(positiveArea > KNIFE_MIN_AREA) || !(negativeArea > KNIFE_MIN_AREA)) {
    return null;
  }
  const components = [...result.positive, ...result.negative];
  return componentsToPathPrimitives(
    components,
    primitive,
    fillWidth(primitive),
    openContoursOfPath(primitive),
    grid,
  );
}

/** Split заливки (`ellipse`, closed `arc`, `path` с замкнутым контуром). */
export function splitFillPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  if (primitive.kind === 'ellipse') return splitEllipseFill(primitive, a, b);
  if (primitive.kind === 'arc') {
    return primitive.closed
      ? splitClosedRegionFill(primitive, a, b, grid)
      : null;
  }
  if (primitive.kind === 'path') {
    return splitClosedRegionFill(primitive, a, b, grid);
  }
  return null;
}

// ─── Window: щель в заливках ────────────────────────────────────────────────

function partsFromMultiPolygon(
  polygons: readonly Polygon[],
  mapRing: (ring: Ring) => ScenePoint[],
): RingPart[] {
  const parts: RingPart[] = [];
  for (const polygon of polygons) {
    const outer = polygon[0] ? mapRing(polygon[0]) : [];
    if (outer.length < 3) continue;
    const holes = polygon
      .slice(1)
      .map(mapRing)
      .filter((ring) => ring.length >= 3);
    const area =
      polygonArea(outer) -
      holes.reduce((sum, hole) => sum + polygonArea(hole), 0);
    if (!(area > 1e-9)) continue;
    parts.push({ outer, holes, area });
  }
  return parts;
}

function labelIndexByArea(parts: readonly RingPart[]): number {
  let labelIndex = 0;
  for (let index = 1; index < parts.length; index += 1) {
    if (parts[index].area > parts[labelIndex].area) labelIndex = index;
  }
  return labelIndex;
}

function polygonPartsToPrimitives(
  parts: readonly RingPart[],
  source: SceneShapePrimitive,
): ScenePrimitive[] | null {
  if (parts.length === 0) return null;
  const labelIndex = labelIndexByArea(parts);
  return parts.map((part, index) => ({
    id: newScenePrimitiveId(),
    ...styleFields(source),
    ...(index === labelIndex && source.label !== undefined
      ? { label: source.label }
      : {}),
    kind: 'polygon' as const,
    points: part.outer,
    ...(part.holes.length === 0 ? {} : { holes: part.holes }),
  }));
}

/** Равномерно проредить кольцо до `target` вершин (первая и последняя). */
function resampleRing(
  points: readonly ScenePoint[],
  target: number,
): ScenePoint[] {
  if (target >= points.length) return points.map((point) => ({ ...point }));
  const count = Math.max(3, target);
  if (points.length <= count) return points.map((point) => ({ ...point }));
  const out: ScenePoint[] = [];
  for (let index = 0; index < count; index += 1) {
    const source = Math.round((index * (points.length - 1)) / (count - 1));
    out.push({ ...points[source] });
  }
  return out;
}

function contourFromRing(
  points: readonly ScenePoint[],
): ScenePathContour | null {
  if (points.length < 3) return null;
  const start = points[0];
  return {
    closed: true,
    start: { x: start.x, y: start.y },
    segments: points
      .slice(1)
      .map((point) => ({ type: 'L' as const, x: point.x, y: point.y })),
  };
}

/**
 * Кольца части → замкнутые L-контуры `path` в пределах лимитов модели:
 * при превышении 256 сегментов кольца равномерно прореживаются (вершины
 * остаются на уплотнённой кривой). Не уложились — геометрический сбой.
 */
function pathContoursFromPart(
  part: RingPart,
  extraContours: ScenePathContour[],
): ScenePathContour[] {
  const rings = [part.outer, ...part.holes];
  const counts = rings.map((ring) => ring.length);
  if (
    counts.length + extraContours.length >
    SCENE_LIMITS.pathContoursPerPrimitive
  ) {
    abortKnifeGeometry();
  }
  const segments = (): number =>
    counts.reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  while (segments() > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    let largest = 0;
    for (let index = 1; index < counts.length; index += 1) {
      if (counts[index] > counts[largest]) largest = index;
    }
    if (counts[largest] <= 3) break;
    counts[largest] = Math.max(3, Math.floor(counts[largest] * 0.8));
  }
  if (segments() > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    abortKnifeGeometry();
  }
  const contours: ScenePathContour[] = [];
  for (let index = 0; index < rings.length; index += 1) {
    // Уже подходящие кольца не трогаем: прореживание только при переборе.
    const points =
      counts[index] >= rings[index].length
        ? rings[index]
        : resampleRing(rings[index], counts[index]);
    const contour = contourFromRing(points);
    if (!contour) abortKnifeGeometry();
    contours.push(contour);
  }
  contours.push(...extraContours);
  return contours;
}

function pathPartsToPrimitives(
  parts: readonly RingPart[],
  source: SceneShapePrimitive,
  extraContours: ScenePathContour[],
  grid: SceneGrid,
): ScenePrimitive[] | null {
  if (parts.length === 0) return null;
  const labelIndex = labelIndexByArea(parts);
  const width = fillWidth(source);
  const created: ScenePrimitive[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const contours = pathContoursFromPart(
      parts[index],
      index === 0 ? extraContours : [],
    );
    const total = contours.reduce(
      (sum, contour) => sum + contour.segments.length,
      0,
    );
    if (
      total <= 0 ||
      total > SCENE_LIMITS.pathSegmentsPerPrimitive ||
      contours.length > SCENE_LIMITS.pathContoursPerPrimitive
    ) {
      abortKnifeGeometry();
    }
    created.push(
      makePathPrimitive(
        contours,
        source,
        index === labelIndex ? source.label : undefined,
        width,
        grid,
      ),
    );
  }
  return created.length > 0 ? created : null;
}
/**
 * Прямые заливки (`rect`, `polygon`): вычитание полосы `polygon-clipping`.
 * Если все вершины результата легли на шаг 0.5 — это `polygon` (как старые
 * формы); диагональная/дробная полоса даёт off-grid вершины и остаётся
 * `path` из `L`, чтобы не снапить её к сетке.
 */
function windowStraightFill(
  primitive: SceneShapePrimitive,
  strip: Strip,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const polygon = primitivePolygon(primitive);
  if (!polygon) return null;
  const stripPolygon: Polygon = [closeRing(strip.corners)];
  const originalArea = polygonAreaOf(polygon);
  let result: MultiPolygon;
  try {
    result = clipping.difference(polygon, stripPolygon);
  } catch {
    abortKnifeGeometry();
  }
  if (result.length === 0) return null;
  const resultArea = multiPolygonArea(result);
  if (
    !(resultArea > KNIFE_MIN_AREA) ||
    originalArea - resultArea <= KNIFE_MIN_AREA
  ) {
    return null;
  }
  const allHalfGrid = result.every((part) =>
    part.every((ring) =>
      ringVertices(ring).every(
        (point) => isHalfGrid(point.x) && isHalfGrid(point.y),
      ),
    ),
  );
  if (allHalfGrid) {
    const parts = partsFromMultiPolygon(result, (ring) =>
      simplify(ringToPoints(ring, grid.cols, grid.rows), RING_POINT_LIMIT),
    );
    return polygonPartsToPrimitives(parts, primitive);
  }
  const parts = partsFromMultiPolygon(result, (ring) =>
    dedupeRing(ringVertices(ring)),
  );
  return pathPartsToPrimitives(parts, primitive, [], grid);
}

/**
 * Кривые заливки без кубик (`ellipse`, closed `arc`, `path` из L/A):
 * пересечение с полосой проверяет, что щель реально задела фигуру, а
 * вычитание даёт строгие дуги в `path` (дырки/части сохраняются).
 */
function windowCurvedFill(
  primitive: SceneShapePrimitive,
  strip: Strip,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const region = toCurveRegion(primitive);
  if (!region) return null;
  const stripRegion = polygonCurveRegion(strip.corners);
  const intersection = booleanCurved('intersect', region, stripRegion);
  if (intersection.ok && !(intersection.area > KNIFE_MIN_AREA)) return null;
  // Кромка щели ровно на ребре/хорде ломает сборку пересечения (open-loop),
  // хотя вычитание определено: тогда «задела ли щель» решаем по убыли площади.
  let before = 0;
  if (!intersection.ok) {
    const baseline = booleanCurved('union', region, { contours: [] });
    if (!baseline.ok) abortKnifeGeometry();
    before = baseline.area;
  }
  const difference = booleanCurved('difference', region, stripRegion);
  if (!difference.ok) abortKnifeGeometry();
  if (
    difference.components.length === 0 ||
    !(difference.area > KNIFE_MIN_AREA)
  ) {
    return null;
  }
  if (!intersection.ok && !(before - difference.area > KNIFE_MIN_AREA)) {
    return null;
  }
  return componentsToPathPrimitives(
    difference.components,
    primitive,
    fillWidth(primitive),
    openContoursOfPath(primitive),
    grid,
  );
}

/**
 * Группировка уплотнённых колец по evenodd-вложенности: чётная глубина —
 * внешнее кольцо, нечётная — дырка непосредственного родителя. Нужна для
 * временного уплотнения кубических заливок, где `polygon-clipping` ждёт
 * готовые полигоны с дырками.
 */
function groupRingsEvenodd(
  rings: readonly ScenePoint[][],
): Array<{ outer: ScenePoint[]; holes: ScenePoint[][] }> {
  const depths = rings.map((ring, index) => {
    let depth = 0;
    for (let other = 0; other < rings.length; other += 1) {
      if (other === index) continue;
      if (pointInPolygon(ring[0], rings[other])) depth += 1;
    }
    return depth;
  });
  const groups: Array<{ outer: ScenePoint[]; holes: ScenePoint[][] }> = [];
  for (let index = 0; index < rings.length; index += 1) {
    if (depths[index] % 2 !== 0) continue;
    const outer = rings[index];
    const holes: ScenePoint[][] = [];
    for (let other = 0; other < rings.length; other += 1) {
      if (depths[other] !== depths[index] + 1) continue;
      if (pointInPolygon(rings[other][0], outer)) holes.push(rings[other]);
    }
    groups.push({ outer, holes });
  }
  return groups;
}

/**
 * Заливка-`path` с кубиками в замкнутых контурах: ВРЕМЕННО уплотняем
 * кубики/дуги адаптивно (стрелка 0.01 клетки) и вычитаем полосу
 * `polygon-clipping`; результат — только L-контуры `path` (off-grid). Это
 * осознанный компромисс до точного CSG: строгие дуги/кубики здесь не
 * сохраняются, зато щель честная и без 0.5-ступенек. Открытые контуры
 * исходного `path` переносятся как есть.
 */
function windowFlattenedFill(
  primitive: SceneShapePrimitive,
  strip: Strip,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const closedContours = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (closedContours.length === 0) return null;
  const rings: ScenePoint[][] = [];
  for (const contour of closedContours) {
    const ring = dedupeRing(flattenContour(contour, CUBIC_FILL_TOLERANCE));
    if (ring.length >= 3) rings.push(ring);
  }
  if (rings.length === 0) return null;
  const groups = groupRingsEvenodd(rings);
  const stripPolygon: Polygon = [closeRing(strip.corners)];
  let originalArea = 0;
  const result: MultiPolygon = [];
  for (const group of groups) {
    const subject: Polygon = [
      closeRing(group.outer),
      ...group.holes.map((hole) => closeRing(hole)),
    ];
    originalArea += polygonAreaOf(subject);
    let difference: MultiPolygon;
    try {
      difference = clipping.difference(subject, stripPolygon);
    } catch {
      abortKnifeGeometry();
    }
    result.push(...difference);
  }
  const resultArea = multiPolygonArea(result);
  if (
    !(resultArea > KNIFE_MIN_AREA) ||
    originalArea - resultArea <= KNIFE_MIN_AREA
  ) {
    return null;
  }
  const parts = partsFromMultiPolygon(result, (ring) =>
    dedupeRing(ringVertices(ring)),
  );
  return pathPartsToPrimitives(
    parts,
    primitive,
    openContoursOfPath(primitive),
    grid,
  );
}

function hasCubicClosedFill(primitive: SceneShapePrimitive): boolean {
  if (primitive.kind !== 'path') return false;
  return toCurveContours(primitive).some(
    (contour) =>
      contour.closed &&
      contour.segments.some((segment) => segment.kind === 'C'),
  );
}

/**
 * Window по заливке: вычитает полосу ширины `windowSize` вдоль `a`–`b`.
 * `rect`/`polygon` — `polygon-clipping`; L/A-кривые — S0 `booleanCurved`
 * (строгие дуги); `path` с `C` — временное уплотнение до `path` L.
 * `null` — щель не задела заливку или съела её целиком (фигура не меняется).
 */
export function windowFillPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const strip = buildStrip(a, b, windowSize);
  if (!strip) return null;
  if (primitive.kind === 'rect' || primitive.kind === 'polygon') {
    return windowStraightFill(primitive, strip, grid);
  }
  if (primitive.kind === 'path' && hasCubicClosedFill(primitive)) {
    return windowFlattenedFill(primitive, strip, grid);
  }
  return windowCurvedFill(primitive, strip, grid);
}

/**
 * Window по мировой заливке: матричный операнд уже приведён к identity-`path`
 * (`knife-world`), поэтому полоса вычитается точным ядром `booleanCurved` для
 * любой формы. В отличие от v7-пути, где `path` с C уплотняется, здесь
 * кубики и дуги остаются строгими сегментами результата — мир обязан быть
 * таким же точным, как операнд.
 */
export function windowWorldFillPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  grid: SceneGrid,
): ScenePrimitive[] | null {
  const strip = buildStrip(a, b, windowSize);
  if (!strip) return null;
  return windowCurvedFill(primitive, strip, grid);
}

/**
 * Точки пересечения конечного отрезка `a`–`b` с контуром как позиции по
 * длине дуги от начала контура; нужны «Окну» стен (`knife-walls`). Касания
 * и наложения учитываются: для окна важен сам факт задевания контура.
 */
export function contourSegmentHitPositions(
  segments: readonly CurveSegment[],
  lengths: readonly number[],
  total: number,
  a: ScenePoint,
  b: ScenePoint,
  closed: boolean,
): number[] {
  const line = curveLineSegment(a, b);
  const positions: number[] = [];
  let cumulative = 0;
  for (let index = 0; index < segments.length; index += 1) {
    const seg = segments[index];
    const segLength = lengths[index];
    let intersections: SegmentIntersection[];
    try {
      intersections = intersectSegments(seg, line);
    } catch {
      abortKnifeGeometry();
    }
    for (const hit of intersections) {
      const t = clampParam(hit.t1);
      // Для A/C длина участка [0,t] — тем же интегралом, что и полная длина.
      const offset =
        seg.kind === 'L' ? segLength * t : segmentPartialLength(seg, t);
      positions.push(cumulative + offset);
    }
    cumulative += segLength;
  }
  if (positions.length === 0) return [];
  const normalized = positions.map((pos) => {
    if (!(pos > 0)) return 0;
    // У замкнутого контура конец — та же точка, что начало.
    if (closed && pos >= total - 1e-7) return 0;
    if (!closed && pos > total) return total;
    return pos;
  });
  normalized.sort((left, right) => left - right);
  const unique: number[] = [];
  for (const pos of normalized) {
    const last = unique[unique.length - 1];
    if (last !== undefined && pos - last <= 1e-7) continue;
    unique.push(pos);
  }
  if (
    closed &&
    unique.length > 1 &&
    total - (unique[unique.length - 1] - unique[0]) <= 1e-7
  ) {
    unique.pop();
  }
  return unique;
}

/**
 * Задевает ли отрезок `a`–`b` заливку для выбора цели «Окна»: пересечение
 * контура/области или конец (или сам отрезок) внутри заливки. Дырки
 * учитываются как область: отрезок целиком в дырке фигуру не задевает.
 */
export function fillCrossedBySegment(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  if (primitive.kind === 'rect' || primitive.kind === 'polygon') {
    const polygon = primitivePolygon(primitive);
    if (!polygon) return false;
    const rings = polygon
      .map((ring) => dedupeRing(ringVertices(ring)))
      .filter((ring) => ring.length >= 3);
    const outer = rings[0];
    if (!outer) return false;
    const holes = rings.slice(1);
    const inside = (point: ScenePoint): boolean =>
      pointInPolygon(point, outer) &&
      !holes.some((hole) => pointInPolygon(point, hole));
    if (inside(a) || inside(b)) return true;
    return rings.some((ring) => segmentCrossesRing(a, b, ring));
  }
  const region = toCurveRegion(primitive);
  if (!region) return false;
  try {
    if (pointInRegion(a, region) || pointInRegion(b, region)) return true;
    const line = curveLineSegment(a, b);
    for (const contour of region.contours) {
      for (const segment of contour.segments) {
        if (intersectSegments(segment, line).length > 0) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}
