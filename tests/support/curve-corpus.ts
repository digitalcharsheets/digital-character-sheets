import polygonClipping from 'polygon-clipping';

import type {
  CurveArc,
  CurveBooleanResult,
  CurveComponent,
  CurveContour,
  CurveCubic,
  CurveLine,
  CurveLoop,
  CurveRegion,
  CurveSegment,
  CurveSplitResult,
  ScenePoint,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CURVE CORPUS AND INDEPENDENT ORACLE ────────────────────────
 * Корпус фигур для S0-ядра кривых L/A/C и независимая проверка его снаружи.
 *
 * Почему оракул здесь свой, а не из ядра: `flatten.ts`, `region.ts` и
 * `boolean.ts` — это и есть проверяемый код. Если площадь результата считать
 * их же функциями, тест подтвердит сам себя. Поэтому уплотнение дуг и кубик,
 * площадь колец и точечные пробы реализованы в этом файле заново по
 * определению кривых, а булевы операции над приближёнными многоугольниками
 * делает `polygon-clipping` (MIT, уже в зависимостях; в `src/` не попадает).
 *
 * Формы строятся напрямую из мировых сегментов, без адаптеров сцены: корпус
 * проверяет ядро, а не маппинг примитивов. Ожидания площадей — замкнутые
 * формулы (πr², сегмент круга, линза, прямоугольник, точный интеграл Грина
 * для кубик), а не числа, снятые с реализации.
 *
 * Оракул неприменим там, где касание/совпадение рёбер/самопересечение делают
 * полигональное приближение неустойчивым: такие кейсы помечены
 * `oracle: false` и проверяются аналитикой, инвариантами и точечными пробами.
 */

// ─── Полигональный оракул ───────────────────────────────────────────────────

type Pair = [number, number];
type Ring = Pair[];
type Polygon = Ring[];
type MultiPolygon = Polygon[];

// Типы библиотеки объявлены ambient-модулем без default-экспорта, а ESM-сборка
// отдаёт объект по умолчанию; держим локальную форму, как и `polygon-geometry.ts`.
const pc = polygonClipping as unknown as {
  union: (
    geom: Polygon | MultiPolygon,
    ...rest: (Polygon | MultiPolygon)[]
  ) => MultiPolygon;
  intersection: (
    geom: Polygon | MultiPolygon,
    ...rest: (Polygon | MultiPolygon)[]
  ) => MultiPolygon;
  difference: (
    subject: Polygon | MultiPolygon,
    clip: Polygon | MultiPolygon,
  ) => MultiPolygon;
  xor: (
    geom: Polygon | MultiPolygon,
    ...rest: (Polygon | MultiPolygon)[]
  ) => MultiPolygon;
};

export type SegmentKind = 'L' | 'A' | 'C';
export type BooleanOpName = 'union' | 'intersect' | 'difference' | 'xor';

/**
 * Стрелка уплотнения оракула. Ошибка площади вписанного многоугольника для
 * окружности радиуса r примерно πr²·tol/(3r); при tol = 5e-5 и r = 2 это
 * ~1e-4, то есть на два порядка меньше допуска сверки с оракулом (1e-2).
 */
export const ORACLE_FLATTEN_TOL = 5e-5;

/** Допуск стыковки концов в петлях результата (в 10 раз мягче CURVE_EPS.point). */
export const LOOP_CLOSE_TOL = 1e-5;

/** Порог «нулевого» сегмента в результате. */
export const DEGENERATE_TOL = 1e-6;

/** Допуск полуплоскости для `splitRegionByLine` (в единицах расстояния до прямой). */
export const HALF_PLANE_TOL = 1e-4;

export interface OracleTopology {
  area: number;
  components: number;
  holes: number;
}

// ─── Детерминированный PRNG ─────────────────────────────────────────────────

/** mulberry32: 32-битный seed, одинаковые числа на любой платформе. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Независимая геометрия сегментов (по определению, не из ядра) ──────────

function pt(x: number, y: number): ScenePoint {
  return { x, y };
}

/** Точка эллиптической дуги P(θ) = C + R(rotation)·(rx·cosθ, ry·sinθ). */
export function arcPointAt(arc: CurveArc, theta: number): ScenePoint {
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const lx = arc.rx * Math.cos(theta);
  const ly = arc.ry * Math.sin(theta);
  return pt(arc.cx + lx * cosR - ly * sinR, arc.cy + lx * sinR + ly * cosR);
}

function cubicPointAt(cubic: CurveCubic, t: number): ScenePoint {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return pt(
    b0 * cubic.p0.x + b1 * cubic.c1.x + b2 * cubic.c2.x + b3 * cubic.p3.x,
    b0 * cubic.p0.y + b1 * cubic.c1.y + b2 * cubic.c2.y + b3 * cubic.p3.y,
  );
}

/** Точка сегмента при t∈[0,1]; независимая от ядра реализация. */
export function evalSegment(seg: CurveSegment, t: number): ScenePoint {
  if (seg.kind === 'L') {
    return pt(
      seg.a.x + (seg.b.x - seg.a.x) * t,
      seg.a.y + (seg.b.y - seg.a.y) * t,
    );
  }
  if (seg.kind === 'A') {
    return arcPointAt(seg, seg.start + (seg.end - seg.start) * t);
  }
  return cubicPointAt(seg, t);
}

export function segmentEndpoints(seg: CurveSegment): [ScenePoint, ScenePoint] {
  return [evalSegment(seg, 0), evalSegment(seg, 1)];
}

export function sampleSegment(
  seg: CurveSegment,
  fractions: readonly number[] = [0, 0.25, 0.5, 0.75, 1],
): ScenePoint[] {
  return fractions.map((t) => evalSegment(seg, t));
}

// ─── Независимое уплотнение L/A/C ───────────────────────────────────────────

function distanceToEdge(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function distancePointToSegment(
  point: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  return distanceToEdge(point.x, point.y, a.x, a.y, b.x, b.y);
}

/**
 * Дуга уплотняется равномерно по углу с шагом из стрелки хорды:
 * r·(1 − cos(Δ/2)) ≤ tol. Для эллипса берём rMax — консервативно.
 */
function appendArcPoints(
  arc: CurveArc,
  tolerance: number,
  out: ScenePoint[],
): void {
  const sweep = arc.end - arc.start;
  const rMax = Math.max(arc.rx, arc.ry);
  const ratio = 1 - tolerance / rMax;
  const maxStep = ratio > -1 ? 2 * Math.acos(Math.max(-1, ratio)) : Math.PI / 4;
  const step = Math.min(Math.PI / 6, Math.max(1e-6, maxStep));
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / step));
  for (let k = 1; k <= count; k += 1) {
    out.push(arcPointAt(arc, arc.start + (sweep * k) / count));
  }
}

function splitCubic(cubic: CurveCubic): [CurveCubic, CurveCubic] {
  const mid = (a: ScenePoint, b: ScenePoint): ScenePoint =>
    pt((a.x + b.x) / 2, (a.y + b.y) / 2);
  const p01 = mid(cubic.p0, cubic.c1);
  const p12 = mid(cubic.c1, cubic.c2);
  const p23 = mid(cubic.c2, cubic.p3);
  const p012 = mid(p01, p12);
  const p123 = mid(p12, p23);
  const center = mid(p012, p123);
  return [
    { kind: 'C', p0: cubic.p0, c1: p01, c2: p012, p3: center },
    { kind: 'C', p0: center, c1: p123, c2: p23, p3: cubic.p3 },
  ];
}

/**
 * Рекурсивное уплотнение кубики: пока контрольные точки не лежат в
 * «капсуле» радиуса tol вокруг хорды, кривая может отойти от хорды дальше
 * tol. Капсула выпукла, поэтому достаточно проверить c1 и c2.
 */
function appendCubicPoints(
  cubic: CurveCubic,
  tolerance: number,
  depth: number,
  out: ScenePoint[],
): void {
  const flat =
    distancePointToSegment(cubic.c1, cubic.p0, cubic.p3) <= tolerance &&
    distancePointToSegment(cubic.c2, cubic.p0, cubic.p3) <= tolerance;
  if (flat || depth <= 0) {
    out.push(cubic.p3);
    return;
  }
  const [left, right] = splitCubic(cubic);
  appendCubicPoints(left, tolerance, depth - 1, out);
  appendCubicPoints(right, tolerance, depth - 1, out);
}

function appendSegmentPoints(
  seg: CurveSegment,
  tolerance: number,
  out: ScenePoint[],
): void {
  if (seg.kind === 'L') {
    out.push(seg.b);
    return;
  }
  if (seg.kind === 'A') {
    appendArcPoints(seg, tolerance, out);
    return;
  }
  appendCubicPoints(seg, tolerance, 16, out);
}

/** Кольцо из замкнутой цепочки сегментов (без повторения первой точки). */
function ringFromSegments(segments: CurveSegment[], tolerance: number): Ring {
  if (segments.length === 0) return [];
  const points: ScenePoint[] = [evalSegment(segments[0], 0)];
  for (const seg of segments) appendSegmentPoints(seg, tolerance, points);
  if (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    // Соседние сегменты стыкуются с точностью вычислений; замыкающую точку
    // убираем, чтобы кольцо было без дубля (polygon-clipping замыкает сам).
    if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-3) points.pop();
  }
  return points.map((p) => [p.x, p.y] as Pair);
}

export function flattenLoopRing(
  loop: CurveLoop,
  tolerance = ORACLE_FLATTEN_TOL,
): Ring {
  return ringFromSegments(loop.segments, tolerance);
}

/** Кольца всех замкнутых контуров региона в порядке объявления (evenodd). */
export function flattenRegionRings(
  region: CurveRegion,
  tolerance = ORACLE_FLATTEN_TOL,
): Ring[] {
  return region.contours
    .filter((contour) => contour.closed)
    .map((contour) => ringFromSegments(contour.segments, tolerance));
}

/** Кольца результата: внешние и дырки всех компонент (evenodd по чётности). */
export function flattenComponentsRings(
  components: CurveComponent[],
  tolerance = ORACLE_FLATTEN_TOL,
): Ring[] {
  const rings: Ring[] = [];
  for (const component of components) {
    rings.push(flattenLoopRing(component.outer, tolerance));
    for (const hole of component.holes) {
      rings.push(flattenLoopRing(hole, tolerance));
    }
  }
  return rings;
}

// ─── Площади и точечные пробы по приближённым кольцам ──────────────────────

/** 0.5·∮(x dy − y dx) по кольцу; в экранных координатах «интерьер слева» < 0. */
export function ringSignedArea(ring: Ring): number {
  let sum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[(index + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function ringArea(ring: Ring): number {
  return Math.abs(ringSignedArea(ring));
}

/** Чётность пересечений луча +x со всеми кольцами: evenodd по контурам. */
export function pointInRings(point: ScenePoint, rings: Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > point.y !== yj > point.y) {
        const x = xj + ((point.y - yj) * (xi - xj)) / (yi - yj);
        if (x > point.x) inside = !inside;
      }
    }
  }
  return inside;
}

/** Минимальное расстояние от точки до уплотнённой границы (для отсева проб). */
export function distanceToRings(point: ScenePoint, rings: Ring[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index += 1) {
      const [ax, ay] = ring[index];
      const [bx, by] = ring[(index + 1) % ring.length];
      const d = distanceToEdge(point.x, point.y, ax, ay, bx, by);
      if (d < best) best = d;
    }
  }
  return best;
}

function multiTopology(multi: MultiPolygon): OracleTopology {
  let area = 0;
  let holes = 0;
  for (const polygon of multi) {
    polygon.forEach((ring, index) => {
      const value = ringArea(ring);
      if (index === 0) {
        area += value;
      } else {
        area -= value;
        holes += 1;
      }
    });
  }
  return { area, components: multi.length, holes };
}

/**
 * Evenodd-регион как MultiPolygon: каждый замкнутый контур — отдельный
 * полигон, чётность получается XOR всех контуров (дырки, вложенные острова).
 */
function ringsToEvenoddMulti(rings: Ring[]): MultiPolygon {
  if (rings.length === 0) return [];
  if (rings.length === 1) return [[rings[0]]];
  const polygons: Polygon[] = rings.map((ring) => [ring]);
  return pc.xor(polygons[0], ...polygons.slice(1));
}

function applyBooleanMulti(
  op: BooleanOpName,
  a: MultiPolygon,
  b: MultiPolygon,
): MultiPolygon {
  const aEmpty = a.length === 0;
  const bEmpty = b.length === 0;
  if (op === 'union') {
    if (aEmpty) return b;
    if (bEmpty) return a;
    return pc.union(a, b);
  }
  if (op === 'intersect') {
    if (aEmpty || bEmpty) return [];
    return pc.intersection(a, b);
  }
  if (op === 'difference') {
    if (aEmpty) return [];
    if (bEmpty) return a;
    return pc.difference(a, b);
  }
  if (aEmpty) return b;
  if (bEmpty) return a;
  return pc.xor(a, b);
}

/** Площадь и топология одиночного региона по оракулу. */
export function oracleRegion(
  region: CurveRegion,
  tolerance = ORACLE_FLATTEN_TOL,
): OracleTopology {
  return multiTopology(
    ringsToEvenoddMulti(flattenRegionRings(region, tolerance)),
  );
}

/** Площадь и топология результата булевой операции по оракулу. */
export function oracleBoolean(
  op: BooleanOpName,
  a: CurveRegion,
  b: CurveRegion,
  tolerance = ORACLE_FLATTEN_TOL,
): OracleTopology {
  const multiA = ringsToEvenoddMulti(flattenRegionRings(a, tolerance));
  const multiB = ringsToEvenoddMulti(flattenRegionRings(b, tolerance));
  return multiTopology(applyBooleanMulti(op, multiA, multiB));
}

/** Площадь компонент результата по уплотнённым кольцам (без ядра). */
export function oracleComponentsArea(
  components: CurveComponent[],
  tolerance = ORACLE_FLATTEN_TOL,
): number {
  let area = 0;
  for (const component of components) {
    area += Math.abs(
      ringSignedArea(flattenLoopRing(component.outer, tolerance)),
    );
    for (const hole of component.holes) {
      area -= Math.abs(ringSignedArea(flattenLoopRing(hole, tolerance)));
    }
  }
  return area;
}

/** Ожидаемое членство точки в результате операции по независимым кольцам. */
export function oracleBooleanContains(
  op: BooleanOpName,
  point: ScenePoint,
  ringsA: Ring[],
  ringsB: Ring[],
): boolean {
  const inA = pointInRings(point, ringsA);
  const inB = pointInRings(point, ringsB);
  if (op === 'union') return inA || inB;
  if (op === 'intersect') return inA && inB;
  if (op === 'difference') return inA && !inB;
  return inA !== inB;
}

/**
 * Детерминированная сетка проб по габариту операндов с запасом за его
 * пределами: без запаса у узкой полосы (ширина 2 при шаге 0.6) все пробы
 * оказывались бы внутри, и проверка «снаружи» была бы вырожденной. Смещения
 * 0.13/0.17 и шаг 0.6 не попадают на осевые линии корпуса (y = 0, x = 0.25).
 */
export function probePoints(
  rings: Ring[],
  step = 0.6,
  pad = 0.75,
): ScenePoint[] {
  if (rings.length === 0) return [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const points: ScenePoint[] = [];
  for (let x = minX - pad + 0.13; x <= maxX + pad; x += step) {
    for (let y = minY - pad + 0.17; y <= maxY + pad; y += step) {
      points.push(pt(x, y));
    }
  }
  return points;
}

// ─── Независимые проверки структуры результата ─────────────────────────────

/** Все сегменты результата: внешние петли и дырки. */
export function segmentsInComponents(
  components: CurveComponent[],
): CurveSegment[] {
  const segments: CurveSegment[] = [];
  for (const component of components) {
    segments.push(...component.outer.segments);
    for (const hole of component.holes) segments.push(...hole.segments);
  }
  return segments;
}

/** Множество видов сегментов в результате, по алфавиту: 'A' < 'C' < 'L'. */
export function kindsInComponents(components: CurveComponent[]): SegmentKind[] {
  const kinds = new Set<SegmentKind>();
  for (const seg of segmentsInComponents(components)) kinds.add(seg.kind);
  return [...kinds].sort();
}

export function holesInComponents(components: CurveComponent[]): number {
  return components.reduce((sum, component) => sum + component.holes.length, 0);
}

function finiteSegment(seg: CurveSegment): boolean {
  if (seg.kind === 'L') {
    return [seg.a.x, seg.a.y, seg.b.x, seg.b.y].every(Number.isFinite);
  }
  if (seg.kind === 'A') {
    return [
      seg.cx,
      seg.cy,
      seg.rx,
      seg.ry,
      seg.rotation,
      seg.start,
      seg.end,
    ].every(Number.isFinite);
  }
  return [
    seg.p0.x,
    seg.p0.y,
    seg.c1.x,
    seg.c1.y,
    seg.c2.x,
    seg.c2.y,
    seg.p3.x,
    seg.p3.y,
  ].every(Number.isFinite);
}

function degenerateReason(seg: CurveSegment): string | null {
  if (seg.kind === 'L') {
    const length = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    return length > DEGENERATE_TOL ? null : `нулевая длина линии ${length}`;
  }
  if (seg.kind === 'A') {
    if (!(seg.rx > 0) || !(seg.ry > 0)) {
      return `неположительные полуоси rx=${seg.rx}, ry=${seg.ry}`;
    }
    const sweep = Math.abs(seg.end - seg.start);
    if (sweep <= DEGENERATE_TOL) return `нулевой sweep дуги ${sweep}`;
    // Полный оборот в петле результата запрещён: эллипс-операнд приходит
    // двумя дугами, и слияние не должно склеивать их в одну 2π-дугу.
    if (sweep > 2 * Math.PI - 1e-6) {
      return `полный оборот в одной дуге sweep=${seg.end - seg.start}`;
    }
    return null;
  }
  const controlLength =
    Math.hypot(seg.c1.x - seg.p0.x, seg.c1.y - seg.p0.y) +
    Math.hypot(seg.c2.x - seg.c1.x, seg.c2.y - seg.c1.y) +
    Math.hypot(seg.p3.x - seg.c2.x, seg.p3.y - seg.c2.y);
  return controlLength > DEGENERATE_TOL
    ? null
    : `вырожденная кубика длиной ${controlLength}`;
}

function checkLoop(
  loop: CurveLoop,
  label: string,
  role: 'outer' | 'hole',
  problems: string[],
): void {
  if (loop.segments.length === 0) {
    problems.push(`${label}: пустая петля`);
    return;
  }
  loop.segments.forEach((seg, index) => {
    if (!finiteSegment(seg)) {
      problems.push(`${label}[${index}]: нечисловые координаты`);
      return;
    }
    const reason = degenerateReason(seg);
    if (reason) problems.push(`${label}[${index}] (${seg.kind}): ${reason}`);
    const next = loop.segments[(index + 1) % loop.segments.length];
    const end = evalSegment(seg, 1);
    const start = evalSegment(next, 0);
    const gap = Math.hypot(end.x - start.x, end.y - start.y);
    if (!(gap <= LOOP_CLOSE_TOL)) {
      problems.push(
        `${label}: разрыв ${gap.toExponential(2)} между сегментами ${index} и ${(index + 1) % loop.segments.length}`,
      );
    }
  });
  const signed = ringSignedArea(flattenLoopRing(loop));
  // Петли ориентированы «интерьер слева»: в экранных координатах это
  // отрицательная площадь у внешней петли и положительная у дырки.
  if (role === 'outer' && !(signed < -1e-4)) {
    problems.push(
      `${label}: внешняя петля не интерьер-слева (площадь ${signed})`,
    );
  }
  if (role === 'hole' && !(signed > 1e-4)) {
    problems.push(`${label}: дырка не интерьер-слева (площадь ${signed})`);
  }
}

/**
 * Полная структурная проверка результата: замкнутость петель, отсутствие
 * вырожденных сегментов, ориентация «интерьер слева». Возвращает список
 * проблем; пустой список — норма.
 */
export function checkComponentsStructure(
  components: CurveComponent[],
): string[] {
  const problems: string[] = [];
  components.forEach((component, componentIndex) => {
    checkLoop(
      component.outer,
      `компонент ${componentIndex}.outer`,
      'outer',
      problems,
    );
    component.holes.forEach((hole, holeIndex) => {
      checkLoop(
        hole,
        `компонент ${componentIndex}.hole ${holeIndex}`,
        'hole',
        problems,
      );
    });
  });
  return problems;
}

/** Знаковое расстояние до прямой с учётом направления a→b: cross(b−a, p−a)/|b−a|. */
export function signedDistanceToLine(
  line: CurveLine,
  point: ScenePoint,
): number {
  const dx = line.b.x - line.a.x;
  const dy = line.b.y - line.a.y;
  const length = Math.hypot(dx, dy);
  return (dx * (point.y - line.a.y) - dy * (point.x - line.a.x)) / length;
}

// ─── Хелперы ожиданий результата ────────────────────────────────────────────

/**
 * Разворачивает `{ ok: false }` в понятную ошибку теста: иначе Vitest покажет
 * только «ожидалось true», а причина отказа ядра потеряется. Общий хелпер для
 * обоих файлов корпуса, чтобы текст ошибки не дублировался.
 */
export function expectBooleanOk(result: CurveBooleanResult) {
  if (!result.ok) {
    throw new Error(
      `booleanCurved отказал: ${result.reason}${result.message ? ` (${result.message})` : ''}`,
    );
  }
  return result;
}

/** То же для разреза региона прямой. */
export function expectSplitOk(result: CurveSplitResult) {
  if (!result.ok) {
    throw new Error(
      `splitRegionByLine отказал: ${result.reason}${result.message ? ` (${result.message})` : ''}`,
    );
  }
  return result;
}

// ─── Точный интеграл Грина для L/C (для аналитических площадей кубик) ──────

const GL_X = [
  -0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831,
  0.906179845938664,
];
const GL_W = [
  0.2369268850561891, 0.4786286704993665, 0.5688888888888889,
  0.4786286704993665, 0.2369268850561891,
];

/** 0.5·∮(x dy − y dx) по замкнутому контуру из L/C; 5 точек Гаусса точны до степени 9. */
function greenLoopSignedArea(segments: CurveSegment[]): number {
  let integral = 0;
  for (const seg of segments) {
    if (seg.kind === 'L') {
      integral += seg.a.x * seg.b.y - seg.a.y * seg.b.x;
      continue;
    }
    if (seg.kind === 'A') {
      throw new Error('greenLoopSignedArea поддерживает только L/C');
    }
    for (let index = 0; index < GL_X.length; index += 1) {
      const t = (GL_X[index] + 1) / 2;
      const u = 1 - t;
      const x = cubicPointAt(seg, t).x;
      const y = cubicPointAt(seg, t).y;
      const dx =
        3 * u * u * (seg.c1.x - seg.p0.x) +
        6 * u * t * (seg.c2.x - seg.c1.x) +
        3 * t * t * (seg.p3.x - seg.c2.x);
      const dy =
        3 * u * u * (seg.c1.y - seg.p0.y) +
        6 * u * t * (seg.c2.y - seg.c1.y) +
        3 * t * t * (seg.p3.y - seg.c2.y);
      // Веса Гаусса заданы для ∫_{−1}^{1}; переход к t∈[0,1] даёт множитель 1/2.
      integral += 0.5 * GL_W[index] * (x * dy - y * dx);
    }
  }
  return integral / 2;
}

// ─── Аналитические формулы площадей ────────────────────────────────────────

const PI = Math.PI;
const SQRT3 = Math.sqrt(3);

/**
 * Площадь кругового сегмента, отсечённого хордой на расстоянии d от центра:
 * r²·acos(d/r) − d·√(r²−d²). Формула верна и для d < 0 (большой сегмент).
 */
function circularSegmentArea(r: number, d: number): number {
  return r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d);
}

/**
 * Площадь линзы пересечения двух кругов радиуса r с расстоянием d между
 * центрами: 2r²·acos(d/(2r)) − (d/2)·√(4r² − d²).
 */
function circleLensArea(r: number, d: number): number {
  return (
    2 * r * r * Math.acos(d / (2 * r)) - (d / 2) * Math.sqrt(4 * r * r - d * d)
  );
}

/** Площадь линзы из двух кубик cubicWide: 2·∫y_top dx = 2·(24/5)·(57/100) = 684/125. */
const CUBIC_LENS_AREA = 684 / 125;
const CUBIC_LENS_BIG_AREA = CUBIC_LENS_AREA * (3 / 2) ** 2;

/** S-образная кривая x(t) = −3+6t, y(t) = 1 + 6.6t(1−t)(1−2t); среднее y = 1. */
const S_CURVE_AREA = 12;
const S_RECT_AREA = 14;
// ∫₀³ y_S dx = 6·∫_{1/2}¹ (1 + 6.6t(1−t)(1−2t)) dt = 141/80; площадь A∩R = 9 − 141/80.
const S_INTERSECT_AREA = 579 / 80;
const S_UNION_AREA = 1501 / 80;
const S_DIFFERENCE_AREA = 381 / 80;
const S_DIFFERENCE_REVERSE_AREA = 541 / 80;
const S_XOR_AREA = 461 / 40;

// ─── Построители форм из мировых сегментов ─────────────────────────────────

function lineSeg(ax: number, ay: number, bx: number, by: number): CurveLine {
  return { kind: 'L', a: pt(ax, ay), b: pt(bx, by) };
}

function arcSeg(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
  start: number,
  end: number,
): CurveArc {
  return { kind: 'A', cx, cy, rx, ry, rotation, start, end };
}

function cubicSeg(
  p0: [number, number],
  c1: [number, number],
  c2: [number, number],
  p3: [number, number],
): CurveCubic {
  return {
    kind: 'C',
    p0: pt(...p0),
    c1: pt(...c1),
    c2: pt(...c2),
    p3: pt(...p3),
  };
}

function closed(segments: CurveSegment[]): CurveContour {
  return { closed: true, segments };
}

function regionOf(...contours: CurveContour[]): CurveRegion {
  return { contours };
}

function rectContour(x: number, y: number, w: number, h: number): CurveContour {
  // Обход по часовой стрелке на экране, как у адаптера rect; для evenodd
  // направления контуров-операндов не важны.
  return closed([
    lineSeg(x, y, x + w, y),
    lineSeg(x + w, y, x + w, y + h),
    lineSeg(x + w, y + h, x, y + h),
    lineSeg(x, y + h, x, y),
  ]);
}

function rectRegion(x: number, y: number, w: number, h: number): CurveRegion {
  return regionOf(rectContour(x, y, w, h));
}

function circleContour(cx: number, cy: number, r: number): CurveContour {
  // Полный круг — две дуги [0,π] и [π,2π], как и в адаптере ellipse: шов на
  // горизонтальной оси, без 2π-дуги.
  return closed([
    arcSeg(cx, cy, r, r, 0, 0, PI),
    arcSeg(cx, cy, r, r, 0, PI, 2 * PI),
  ]);
}

function circleRegion(cx: number, cy: number, r: number): CurveRegion {
  return regionOf(circleContour(cx, cy, r));
}

function ellipseRegion(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation: number,
): CurveRegion {
  return regionOf(
    closed([
      arcSeg(cx, cy, rx, ry, rotation, 0, PI),
      arcSeg(cx, cy, rx, ry, rotation, PI, 2 * PI),
    ]),
  );
}

interface ShapeOptions {
  oracle?: boolean;
  components?: number;
  holes?: number;
}

// ─── Формы корпуса ──────────────────────────────────────────────────────────

export interface ShapeSpec {
  id: string;
  region: CurveRegion;
  /** Аналитическая площадь региона (замкнутая формула или точный интеграл Грина). */
  area: number;
  components: number;
  holes: number;
  /** Виды сегментов в контурах формы. */
  kinds: SegmentKind[];
  /** Можно ли сверять регион с полигональным оракулом. */
  oracle: boolean;
}

function defineShape(
  id: string,
  region: CurveRegion,
  area: number,
  kinds: SegmentKind[],
  options: ShapeOptions = {},
): ShapeSpec {
  return {
    id,
    region,
    area,
    kinds,
    components: options.components ?? 1,
    holes: options.holes ?? 0,
    oracle: options.oracle ?? true,
  };
}

const ARC_CUT_ANGLE = Math.acos(0.25);
const ARC_CUT_Y = 2 * Math.sin(ARC_CUT_ANGLE);

const cubicWideRegion = regionOf(
  closed([
    cubicSeg([-1.5, 0], [-1.2, 1.6], [1.2, 1.6], [1.5, 0]),
    cubicSeg([1.5, 0], [1.2, -1.6], [-1.2, -1.6], [-1.5, 0]),
  ]),
);

const cubicTallRegion = regionOf(
  closed([
    cubicSeg([0, -1.5], [-1.6, -1.2], [-1.6, 1.2], [0, 1.5]),
    cubicSeg([0, 1.5], [1.6, 1.2], [1.6, -1.2], [0, -1.5]),
  ]),
);

const cubicLensBigRegion = regionOf(
  closed([
    cubicSeg([-2.25, 0], [-1.8, 2.4], [1.8, 2.4], [2.25, 0]),
    cubicSeg([2.25, 0], [1.8, -2.4], [-1.8, -2.4], [-2.25, 0]),
  ]),
);

// Замкнутая S-кривая + прямые: S-кубика сверху (y_S ∈ [0.365, 1.635]),
// боковые стороны x = ±3 и низ y = 3. Площадь = ∫(3 − y_S)dx = 18 − 6 = 12.
const sCurveRegion = regionOf(
  closed([
    cubicSeg([-3, 1], [-1, 3.2], [1, -1.2], [3, 1]),
    lineSeg(3, 1, 3, 3),
    lineSeg(3, 3, -3, 3),
    lineSeg(-3, 3, -3, 1),
  ]),
);

// Дырка: квадрат 8×8 с вырезанным квадратом 4×4 (evenodd, два контура).
const donutRegion = regionOf(
  rectContour(-4, -4, 8, 8),
  rectContour(-2, -2, 4, 4),
);

// Bowtie: самопересекающийся контур из четырёх линий; evenodd даёт два
// треугольника, сходящихся в начале координат: |y| ≤ |x|, |x| ≤ 2.
const bowtieRegion = regionOf(
  closed([
    lineSeg(-2, -2, 2, 2),
    lineSeg(2, 2, 2, -2),
    lineSeg(2, -2, -2, 2),
    lineSeg(-2, 2, -2, -2),
  ]),
);

// Круговой сегмент: круг r=2, отсечённый хордой x = 0.5 (d = 0.5).
const circularSegmentRegion = regionOf(
  closed([
    arcSeg(0, 0, 2, 2, 0, -ARC_CUT_ANGLE, ARC_CUT_ANGLE),
    lineSeg(0.5, ARC_CUT_Y, 0.5, -ARC_CUT_Y),
  ]),
);

const halfDiskA = regionOf(
  closed([arcSeg(0, 0, 2, 2, 0, -PI / 2, PI / 2), lineSeg(0, 2, 0, -2)]),
);
const halfDiskB = regionOf(
  closed([arcSeg(1, 0, 2, 2, 0, -PI / 2, PI / 2), lineSeg(1, 2, 1, -2)]),
);

export const SHAPES = {
  circleR2: defineShape('circleR2', circleRegion(0, 0, 2), 4 * PI, ['A']),
  stripRect: defineShape('stripRect', rectRegion(-1, -4, 2, 8), 16, ['L']),
  circleLeft: defineShape('circleLeft', circleRegion(-1, 0, 2), 4 * PI, ['A']),
  circleRight: defineShape('circleRight', circleRegion(1, 0, 2), 4 * PI, ['A']),
  circleExtA: defineShape('circleExtA', circleRegion(-2, 0, 2), 4 * PI, ['A']),
  circleExtB: defineShape('circleExtB', circleRegion(2, 0, 2), 4 * PI, ['A']),
  circleBig: defineShape('circleBig', circleRegion(0, 0, 3), 9 * PI, ['A']),
  circleInner: defineShape('circleInner', circleRegion(1, 0, 2), 4 * PI, ['A']),
  ellipseLeft: defineShape(
    'ellipseLeft',
    ellipseRegion(-2, 0, 3, 2, 0.4),
    6 * PI,
    ['A'],
  ),
  ellipseRight: defineShape(
    'ellipseRight',
    ellipseRegion(2, 0, 3, 2, 0.4),
    6 * PI,
    ['A'],
  ),
  halfDiskA: defineShape('halfDiskA', halfDiskA, 2 * PI, ['A', 'L']),
  halfDiskB: defineShape('halfDiskB', halfDiskB, 2 * PI, ['A', 'L']),
  cubicWide: defineShape('cubicWide', cubicWideRegion, CUBIC_LENS_AREA, ['C']),
  cubicTall: defineShape('cubicTall', cubicTallRegion, CUBIC_LENS_AREA, ['C']),
  cubicLensBig: defineShape(
    'cubicLensBig',
    cubicLensBigRegion,
    CUBIC_LENS_BIG_AREA,
    ['C'],
  ),
  sCurve: defineShape('sCurve', sCurveRegion, S_CURVE_AREA, ['C', 'L']),
  sRect: defineShape('sRect', rectRegion(0, 0, 4, 3.5), S_RECT_AREA, ['L']),
  donut: defineShape('donut', donutRegion, 48, ['L'], {
    components: 1,
    holes: 1,
  }),
  innerSquare: defineShape('innerSquare', rectRegion(-1, -1, 2, 2), 4, ['L']),
  holesRect: defineShape('holesRect', rectRegion(0, -5, 5, 10), 50, ['L']),
  // Evenodd-регион bowtie — два треугольника, сходящихся в точке (0,0);
  // для оракула самопересекающийся контур не годится.
  bowtie: defineShape('bowtie', bowtieRegion, 8, ['L'], {
    oracle: false,
    components: 2,
  }),
  bowtieRect: defineShape('bowtieRect', rectRegion(-2, -1, 4, 2), 8, ['L']),
  squareA: defineShape('squareA', rectRegion(-2, -2, 4, 4), 16, ['L']),
  squareB: defineShape('squareB', rectRegion(-2, -2, 4, 4), 16, ['L']),
  leftSquare: defineShape('leftSquare', rectRegion(-2, -2, 2, 4), 8, ['L']),
  rightSquare: defineShape('rightSquare', rectRegion(0, -2, 2, 4), 8, ['L']),
  disjointCircleA: defineShape('disjointCircleA', circleRegion(-3, 0, 1), PI, [
    'A',
  ]),
  disjointCircleB: defineShape(
    'disjointCircleB',
    circleRegion(4, 0, 2),
    4 * PI,
    ['A'],
  ),
  sameCircleA: defineShape(
    'sameCircleA',
    circleRegion(0.5, 0.25, 1.5),
    2.25 * PI,
    ['A'],
  ),
  sameCircleB: defineShape(
    'sameCircleB',
    circleRegion(0.5, 0.25, 1.5),
    2.25 * PI,
    ['A'],
  ),
  circularSegment: defineShape(
    'circularSegment',
    circularSegmentRegion,
    circularSegmentArea(2, 0.5),
    ['A', 'L'],
  ),
  splitRect: defineShape('splitRect', rectRegion(-2, -1, 4, 4), 16, ['L']),
} as const;

export type ShapeId = keyof typeof SHAPES;

// ─── Ожидания по операциям и кейсы корпуса ──────────────────────────────────

export interface OpExpectation {
  /**
   * Аналитическая площадь; null — замкнутой формулы для этой операции нет,
   * площадь сверяется с оракулом и инвариантами.
   */
  area: number | null;
  components: number;
  holes: number;
  kinds: SegmentKind[];
}

export interface CaseExpectations {
  union: OpExpectation;
  intersect: OpExpectation;
  /** A − B. */
  difference: OpExpectation;
  /** B − A (те же операнды в обратном порядке). */
  differenceReverse: OpExpectation;
  xor: OpExpectation;
}

export type CaseOpName = keyof CaseExpectations;

export interface CaseRun {
  name: CaseOpName;
  op: BooleanOpName;
  swap: boolean;
}

/** Пять прогонов на кейс: A∪B, A∩B, A−B, B−A, A⊕B. */
export const CASE_RUNS: readonly CaseRun[] = [
  { name: 'union', op: 'union', swap: false },
  { name: 'intersect', op: 'intersect', swap: false },
  { name: 'difference', op: 'difference', swap: false },
  { name: 'differenceReverse', op: 'difference', swap: true },
  { name: 'xor', op: 'xor', swap: false },
];

export interface CorpusCase {
  id: string;
  a: ShapeSpec;
  b: ShapeSpec;
  /** Можно ли сверять площади/топологию результата с полигональным оракулом. */
  oracle: boolean;
  expected: CaseExpectations;
}

function expectOp(
  area: number | null,
  components: number,
  holes: number,
  kinds: SegmentKind[],
): OpExpectation {
  return { area, components, holes, kinds };
}

const LENS_R2_D2 = circleLensArea(2, 2);

// Эллипсы — аффинный образ единичных кругов при масштабе (3,2) и повороте 0.4;
// площадь линзы умножается на det = 6. Расстояние между центрами в системе
// кругов — это |M⁻¹·Δ|, а не 4: поворот поворачивает вектор центров (4,0),
// поэтому d = |diag(1/3, 1/2)·R(−0.4)·(4,0)| = hypot(4cos0.4/3, 4sin0.4/2).
const ELLIPSE_ROTATION = 0.4;
const ELLIPSE_CENTER_OFFSET = 4;
const ELLIPSE_LENS_DISTANCE = Math.hypot(
  (ELLIPSE_CENTER_OFFSET * Math.cos(ELLIPSE_ROTATION)) / 3,
  (ELLIPSE_CENTER_OFFSET * Math.sin(ELLIPSE_ROTATION)) / 2,
);
const ELLIPSE_LENS_AREA = 6 * circleLensArea(1, ELLIPSE_LENS_DISTANCE);

export const CORPUS_CASES: readonly CorpusCase[] = [
  {
    // Круг r=2 и вертикальная полоса |x| ≤ 1: дуги режутся в θ = ±π/3, ±2π/3
    // (не на швах дуг); пересечение — 4π/3 + 2√3.
    id: 'circle-rect',
    a: SHAPES.circleR2,
    b: SHAPES.stripRect,
    oracle: true,
    expected: {
      union: expectOp((8 * PI) / 3 + 16 - 2 * SQRT3, 1, 0, ['A', 'L']),
      intersect: expectOp((4 * PI) / 3 + 2 * SQRT3, 1, 0, ['A', 'L']),
      difference: expectOp((8 * PI) / 3 - 2 * SQRT3, 2, 0, ['A', 'L']),
      differenceReverse: expectOp(16 - (4 * PI) / 3 - 2 * SQRT3, 2, 0, [
        'A',
        'L',
      ]),
      xor: expectOp((4 * PI) / 3 + 16 - 4 * SQRT3, 4, 0, ['A', 'L']),
    },
  },
  {
    // Два круга r=2 с центрами на расстоянии 2: линза 8π/3 − 2√3; A−B и B−A
    // равны по площади из симметрии; xor — два серпа, касающихся в точках
    // пересечения.
    id: 'circle-circle-crossing',
    a: SHAPES.circleLeft,
    b: SHAPES.circleRight,
    oracle: true,
    expected: {
      union: expectOp((16 * PI) / 3 + 2 * SQRT3, 1, 0, ['A']),
      intersect: expectOp(LENS_R2_D2, 1, 0, ['A']),
      difference: expectOp(4 * PI - LENS_R2_D2, 1, 0, ['A']),
      differenceReverse: expectOp(4 * PI - LENS_R2_D2, 1, 0, ['A']),
      xor: expectOp((8 * PI) / 3 + 4 * SQRT3, 2, 0, ['A']),
    },
  },
  {
    // Внешнее касание в (0,0): пересечение пусто (нулевая площадь), union и
    // xor — две компоненты; оракул на касании неустойчив.
    id: 'circle-tangent-external',
    a: SHAPES.circleExtA,
    b: SHAPES.circleExtB,
    oracle: false,
    expected: {
      union: expectOp(8 * PI, 2, 0, ['A']),
      intersect: expectOp(0, 0, 0, []),
      difference: expectOp(4 * PI, 1, 0, ['A']),
      differenceReverse: expectOp(4 * PI, 1, 0, ['A']),
      xor: expectOp(8 * PI, 2, 0, ['A']),
    },
  },
  {
    // Внутреннее касание в (3,0): r=2 внутри r=3. Разность — полумесяц с
    // дыркой, касающейся внешней границы в точке касания (1 компонента,
    // 1 дырка); xor совпадает с разностью, B−A пусто.
    id: 'circle-tangent-internal',
    a: SHAPES.circleBig,
    b: SHAPES.circleInner,
    oracle: false,
    expected: {
      union: expectOp(9 * PI, 1, 0, ['A']),
      intersect: expectOp(4 * PI, 1, 0, ['A']),
      difference: expectOp(5 * PI, 1, 1, ['A']),
      differenceReverse: expectOp(0, 0, 0, []),
      xor: expectOp(5 * PI, 1, 1, ['A']),
    },
  },
  {
    // Два эллипса rx=3, ry=2, повёрнутые на 0.4, с центрами (±2,0): линза
    // считается через аффинный образ кругов r=1 на расстоянии 4/3.
    id: 'ellipse-ellipse',
    a: SHAPES.ellipseLeft,
    b: SHAPES.ellipseRight,
    oracle: true,
    expected: {
      union: expectOp(12 * PI - ELLIPSE_LENS_AREA, 1, 0, ['A']),
      intersect: expectOp(ELLIPSE_LENS_AREA, 1, 0, ['A']),
      difference: expectOp(6 * PI - ELLIPSE_LENS_AREA, 1, 0, ['A']),
      differenceReverse: expectOp(6 * PI - ELLIPSE_LENS_AREA, 1, 0, ['A']),
      xor: expectOp(12 * PI - 2 * ELLIPSE_LENS_AREA, 2, 0, ['A']),
    },
  },
  {
    // Два полудиска (дуга + хорда), сдвинутые на 1 по x: A−B и B−A по 2π/3+√3,
    // xor — две области, касающиеся в точках (1, ±√3).
    id: 'arc-arc',
    a: SHAPES.halfDiskA,
    b: SHAPES.halfDiskB,
    oracle: true,
    expected: {
      union: expectOp((8 * PI) / 3 + SQRT3, 1, 0, ['A', 'L']),
      intersect: expectOp((4 * PI) / 3 - SQRT3, 1, 0, ['A', 'L']),
      difference: expectOp((2 * PI) / 3 + SQRT3, 1, 0, ['A', 'L']),
      differenceReverse: expectOp((2 * PI) / 3 + SQRT3, 1, 0, ['A', 'L']),
      xor: expectOp((4 * PI) / 3 + 2 * SQRT3, 2, 0, ['A', 'L']),
    },
  },
  {
    // Круг r=2 и кубическая линза 1.5×cubicWide: кубики пересекают окружность
    // в четырёх точках; площадь операций — через оракул и инварианты.
    id: 'arc-cubic',
    a: SHAPES.circleR2,
    b: SHAPES.cubicLensBig,
    oracle: true,
    expected: {
      union: expectOp(null, 1, 0, ['A', 'C']),
      intersect: expectOp(null, 1, 0, ['A', 'C']),
      difference: expectOp(null, 2, 0, ['A', 'C']),
      differenceReverse: expectOp(null, 2, 0, ['A', 'C']),
      xor: expectOp(null, 4, 0, ['A', 'C']),
    },
  },
  {
    // Горизонтальная и вертикальная кубические линзы (поворот на 90°):
    // пересечение и объединение связны, разности — по два «хвоста», xor — 4.
    id: 'cubic-cubic',
    a: SHAPES.cubicWide,
    b: SHAPES.cubicTall,
    oracle: true,
    expected: {
      union: expectOp(null, 1, 0, ['C']),
      intersect: expectOp(null, 1, 0, ['C']),
      difference: expectOp(null, 2, 0, ['C']),
      differenceReverse: expectOp(null, 2, 0, ['C']),
      xor: expectOp(null, 4, 0, ['C']),
    },
  },
  {
    // S-кривая + прямые против прямоугольника [0,4]×[0,3.5]: S-кубика
    // пересекает левую сторону прямоугольника в (0,1), низ контура — в (0,3).
    id: 's-curve-rect',
    a: SHAPES.sCurve,
    b: SHAPES.sRect,
    oracle: true,
    expected: {
      union: expectOp(S_UNION_AREA, 1, 0, ['C', 'L']),
      intersect: expectOp(S_INTERSECT_AREA, 1, 0, ['C', 'L']),
      difference: expectOp(S_DIFFERENCE_AREA, 1, 0, ['C', 'L']),
      differenceReverse: expectOp(S_DIFFERENCE_REVERSE_AREA, 1, 0, ['C', 'L']),
      xor: expectOp(S_XOR_AREA, 2, 0, ['C', 'L']),
    },
  },
  {
    // Квадрат с дыркой и квадрат внутри дырки: union — две компоненты и одна
    // дырка, пересечение пусто, xor совпадает с union.
    id: 'holes-nested',
    a: SHAPES.donut,
    b: SHAPES.innerSquare,
    oracle: true,
    expected: {
      union: expectOp(52, 2, 1, ['L']),
      intersect: expectOp(0, 0, 0, []),
      difference: expectOp(48, 1, 1, ['L']),
      differenceReverse: expectOp(4, 1, 0, ['L']),
      xor: expectOp(52, 2, 1, ['L']),
    },
  },
  {
    // Полоса x ∈ [0,5] режет кольцо: union получает новую дырку (карман
    // x∈[−2,0)), пересечение — C-образный кусок без дырки, B−A — два куска
    // (кусок дырки и внешняя кайма), xor — три компоненты.
    id: 'holes-clipped',
    a: SHAPES.donut,
    b: SHAPES.holesRect,
    oracle: true,
    expected: {
      union: expectOp(74, 1, 1, ['L']),
      intersect: expectOp(24, 1, 0, ['L']),
      difference: expectOp(24, 1, 0, ['L']),
      differenceReverse: expectOp(26, 2, 0, ['L']),
      xor: expectOp(50, 3, 0, ['L']),
    },
  },
  {
    // Два одинаковых квадрата: полное совпадение рёбер; разности и xor пусты.
    id: 'edge-coincident',
    a: SHAPES.squareA,
    b: SHAPES.squareB,
    oracle: false,
    expected: {
      union: expectOp(16, 1, 0, ['L']),
      intersect: expectOp(16, 1, 0, ['L']),
      difference: expectOp(0, 0, 0, []),
      differenceReverse: expectOp(0, 0, 0, []),
      xor: expectOp(0, 0, 0, []),
    },
  },
  {
    // Два квадрата с общей стороной x = 0: общая сторона не должна попасть в
    // границу union/xor как внутреннее ребро; пересечение — пусто.
    id: 'edge-shared',
    a: SHAPES.leftSquare,
    b: SHAPES.rightSquare,
    oracle: false,
    expected: {
      union: expectOp(16, 1, 0, ['L']),
      intersect: expectOp(0, 0, 0, []),
      difference: expectOp(8, 1, 0, ['L']),
      differenceReverse: expectOp(8, 1, 0, ['L']),
      xor: expectOp(16, 1, 0, ['L']),
    },
  },
  {
    // Два одинаковых круга: совпадающие дуги; union/intersect — круг из двух
    // дуг (не одна 2π-дуга), разности и xor пусты.
    id: 'coincident-circles',
    a: SHAPES.sameCircleA,
    b: SHAPES.sameCircleB,
    oracle: false,
    expected: {
      union: expectOp(2.25 * PI, 1, 0, ['A']),
      intersect: expectOp(2.25 * PI, 1, 0, ['A']),
      difference: expectOp(0, 0, 0, []),
      differenceReverse: expectOp(0, 0, 0, []),
      xor: expectOp(0, 0, 0, []),
    },
  },
  {
    // Два непересекающихся круга: union даёт две компоненты, пересечение пусто.
    id: 'disjoint-circles',
    a: SHAPES.disjointCircleA,
    b: SHAPES.disjointCircleB,
    oracle: true,
    expected: {
      union: expectOp(5 * PI, 2, 0, ['A']),
      intersect: expectOp(0, 0, 0, []),
      difference: expectOp(PI, 1, 0, ['A']),
      differenceReverse: expectOp(4 * PI, 1, 0, ['A']),
      xor: expectOp(5 * PI, 2, 0, ['A']),
    },
  },
  {
    // Bowtie (самопересечение) против полосы y ∈ [−1,1]: площадки 8 и 8,
    // пересечение 6 (два треугольника, касающихся в начале координат),
    // B−R и R−B по 2, xor 4 — шесть областей, попарно касающихся в точках.
    id: 'self-intersection-bowtie',
    a: SHAPES.bowtie,
    b: SHAPES.bowtieRect,
    oracle: false,
    expected: {
      union: expectOp(10, 1, 0, ['L']),
      intersect: expectOp(6, 2, 0, ['L']),
      difference: expectOp(2, 4, 0, ['L']),
      differenceReverse: expectOp(2, 2, 0, ['L']),
      xor: expectOp(4, 6, 0, ['L']),
    },
  },
] as const;

// ─── Разрез региона прямой ──────────────────────────────────────────────────

export interface SplitSideExpectation {
  area: number;
  components: number;
  holes: number;
  kinds: SegmentKind[];
}

export interface SplitCase {
  id: string;
  region: CurveRegion;
  /** Аналитическая площадь исходного региона. */
  area: number;
  line: CurveLine;
  /** Сторона cross(b−a, p−a) < 0. */
  negative: SplitSideExpectation;
  /** Сторона cross(b−a, p−a) > 0. */
  positive: SplitSideExpectation;
}

const SEGMENT_HALF_AREA = circularSegmentArea(2, 0.5) / 2;

export const SPLIT_CASES: readonly SplitCase[] = [
  {
    // Круг r=2 пополам горизонтальной прямой y=0: по полукругу (дуга + хорда).
    id: 'split-circle',
    region: SHAPES.circleR2.region,
    area: 4 * PI,
    line: lineSeg(-5, 0, 5, 0),
    negative: { area: 2 * PI, components: 1, holes: 0, kinds: ['A', 'L'] },
    positive: { area: 2 * PI, components: 1, holes: 0, kinds: ['A', 'L'] },
  },
  {
    // Прямоугольник [−2,2]×[−1,3] ножом x = 0.25: negative — правая часть
    // (cross = −10·(px − 0.25)), площадь 1.75·4 = 7; positive — левая, 2.25·4 = 9.
    id: 'split-rect',
    region: SHAPES.splitRect.region,
    area: 16,
    line: lineSeg(0.25, -5, 0.25, 5),
    negative: { area: 7, components: 1, holes: 0, kinds: ['L'] },
    positive: { area: 9, components: 1, holes: 0, kinds: ['L'] },
  },
  {
    // Кольцо 8×8 с дыркой 4×4 ножом x = 3: правая полоса 1×8 = 8 без дырки,
    // левая часть 40 сохраняет дырку.
    id: 'split-donut',
    region: SHAPES.donut.region,
    area: 48,
    line: lineSeg(3, -5, 3, 5),
    negative: { area: 8, components: 1, holes: 0, kinds: ['L'] },
    positive: { area: 40, components: 1, holes: 1, kinds: ['L'] },
  },
  {
    // Дуговой контур (круговой сегмент r=2, d=0.5) пополам прямой y = 0:
    // каждая половина — дуга + две прямые, площадь = половина сегмента.
    id: 'split-arc-contour',
    region: SHAPES.circularSegment.region,
    area: circularSegmentArea(2, 0.5),
    line: lineSeg(-5, 0, 5, 0),
    negative: {
      area: SEGMENT_HALF_AREA,
      components: 1,
      holes: 0,
      kinds: ['A', 'L'],
    },
    positive: {
      area: SEGMENT_HALF_AREA,
      components: 1,
      holes: 0,
      kinds: ['A', 'L'],
    },
  },
] as const;

/**
 * Большой четырёхугольник в полуплоскости прямой: negative — сторона
 * cross(b−a, p−a) < 0, positive — > 0. Нужен, чтобы получить площадь стороны
 * разреза независимым оракулом (пересечение региона с полуплоскостью).
 */
export function halfPlaneRegion(
  line: CurveLine,
  side: 'negative' | 'positive',
  reach = 60,
): CurveRegion {
  const dx = line.b.x - line.a.x;
  const dy = line.b.y - line.a.y;
  const length = Math.hypot(dx, dy);
  const dirX = dx / length;
  const dirY = dy / length;
  // Единичная нормаль в сторону positive: u·(p−a) = cross(b−a, p−a)/|b−a|.
  const ux = -dirY;
  const uy = dirX;
  const sign = side === 'negative' ? -1 : 1;
  const corner = (along: number, across: number): [number, number] => [
    line.a.x + along * dirX + across * sign * ux,
    line.a.y + along * dirY + across * sign * uy,
  ];
  const points = [
    corner(reach, 0),
    corner(reach, reach),
    corner(-reach, reach),
    corner(-reach, 0),
  ];
  const segments = points.map((point, index) =>
    lineSeg(
      point[0],
      point[1],
      points[(index + 1) % points.length][0],
      points[(index + 1) % points.length][1],
    ),
  );
  return regionOf(closed(segments));
}

// ─── Fuzz: детерминированные случайные формы ────────────────────────────────

export type FuzzKind = 'circle' | 'ellipse' | 'arc' | 'rect' | 'cubic';

export interface FuzzShape {
  kind: FuzzKind;
  region: CurveRegion;
  /** Аналитическая площадь (замкнутая формула / масштаб базовой площади). */
  area: number;
}

export interface FuzzCase {
  id: string;
  seed: number;
  a: FuzzShape;
  b: FuzzShape;
}

export const FUZZ_SEED = 0x51ce5eed;
export const FUZZ_COUNT = 30;

const FUZZ_KINDS: readonly FuzzKind[] = [
  'circle',
  'ellipse',
  'arc',
  'rect',
  'cubic',
];

const CENTER_RANGE = 3.5;

function centered(rng: () => number): number {
  return -CENTER_RANGE + rng() * CENTER_RANGE * 2;
}

function fuzzCircle(rng: () => number): FuzzShape {
  const cx = centered(rng);
  const cy = centered(rng);
  const r = 1.8 + rng() * 1.4;
  return { kind: 'circle', region: circleRegion(cx, cy, r), area: PI * r * r };
}

function fuzzEllipse(rng: () => number): FuzzShape {
  const cx = centered(rng);
  const cy = centered(rng);
  const rx = 1.8 + rng() * 1.4;
  const ry = 1.8 + rng() * 1.4;
  const rotation = rng() * PI;
  return {
    kind: 'ellipse',
    region: ellipseRegion(cx, cy, rx, ry, rotation),
    area: PI * rx * ry,
  };
}

function fuzzArc(rng: () => number): FuzzShape {
  const cx = centered(rng);
  const cy = centered(rng);
  const rx = 1.8 + rng() * 1.4;
  const ry = 1.8 + rng() * 1.4;
  const rotation = rng() * PI;
  const start = rng() * 2 * PI;
  const magnitude = 0.9 + rng() * 4.3;
  const sweep = rng() < 0.5 ? -magnitude : magnitude;
  const arc = arcSeg(cx, cy, rx, ry, rotation, start, start + sweep);
  const from = arcPointAt(arc, arc.end);
  const to = arcPointAt(arc, arc.start);
  // Площадь эллиптического сегмента (дуга + хорда): аффинный образ кругового
  // сегмента, 0.5·rx·ry·(Δ − sinΔ); верно и для большого сегмента (Δ > π).
  return {
    kind: 'arc',
    region: regionOf(closed([arc, lineSeg(from.x, from.y, to.x, to.y)])),
    area: 0.5 * rx * ry * (magnitude - Math.sin(magnitude)),
  };
}

function fuzzRect(rng: () => number): FuzzShape {
  const cx = centered(rng);
  const cy = centered(rng);
  const w = 2 + rng() * 2.5;
  const h = 2 + rng() * 2.5;
  return {
    kind: 'rect',
    region: rectRegion(cx - w / 2, cy - h / 2, w, h),
    area: w * h,
  };
}

// Базовая гладкая замкнутая кубическая «капля»: ромб со скруглёнными
// касательными; случайно масштабируется, поворачивается и переносится.
const CUBIC_BLOB_BASE: readonly (readonly [
  [number, number],
  [number, number],
  [number, number],
  [number, number],
])[] = [
  [
    [1.3, 0],
    [1.3, 0.55],
    [0.65, 1.1],
    [0, 1.1],
  ],
  [
    [0, 1.1],
    [-0.65, 1.1],
    [-1.3, 0.55],
    [-1.3, 0],
  ],
  [
    [-1.3, 0],
    [-1.3, -0.55],
    [-0.65, -1.1],
    [0, -1.1],
  ],
  [
    [0, -1.1],
    [0.65, -1.1],
    [1.3, -0.55],
    [1.3, 0],
  ],
];

const CUBIC_BLOB_BASE_AREA = Math.abs(
  greenLoopSignedArea(
    CUBIC_BLOB_BASE.map(([p0, c1, c2, p3]) =>
      cubicSeg([...p0], [...c1], [...c2], [...p3]),
    ),
  ),
);

function fuzzCubic(rng: () => number): FuzzShape {
  const cx = centered(rng);
  const cy = centered(rng);
  const scale = 1.2 + rng() * 1.4;
  const angle = rng() * 2 * PI;
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const place = ([x, y]: [number, number]): [number, number] => [
    cx + scale * (x * cosA - y * sinA),
    cy + scale * (x * sinA + y * cosA),
  ];
  const segments = CUBIC_BLOB_BASE.map(([p0, c1, c2, p3]) =>
    cubicSeg(place(p0), place(c1), place(c2), place(p3)),
  );
  return {
    kind: 'cubic',
    region: regionOf(closed(segments)),
    area: scale * scale * CUBIC_BLOB_BASE_AREA,
  };
}

function buildFuzzShape(kind: FuzzKind, rng: () => number): FuzzShape {
  if (kind === 'circle') return fuzzCircle(rng);
  if (kind === 'ellipse') return fuzzEllipse(rng);
  if (kind === 'arc') return fuzzArc(rng);
  if (kind === 'rect') return fuzzRect(rng);
  return fuzzCubic(rng);
}

/**
 * Детерминированный набор fuzz-пар: вид A циклится по списку, вид B — один
 * из четырёх остальных, чтобы за 30 кейсов встретились все сочетания L/A/C.
 */
export function generateFuzzCases(count = FUZZ_COUNT): FuzzCase[] {
  const cases: FuzzCase[] = [];
  for (let index = 0; index < count; index += 1) {
    const seed = (FUZZ_SEED + index * 7919) >>> 0;
    const rng = mulberry32(seed);
    const kindA = FUZZ_KINDS[index % FUZZ_KINDS.length];
    const kindB =
      FUZZ_KINDS[
        (index + 1 + Math.floor(rng() * (FUZZ_KINDS.length - 1))) %
          FUZZ_KINDS.length
      ];
    const a = buildFuzzShape(kindA, rng);
    const b = buildFuzzShape(kindB, rng);
    cases.push({
      id: `fuzz-${String(index + 1).padStart(2, '0')}-${kindA}-${kindB}`,
      seed,
      a,
      b,
    });
  }
  return cases;
}

export const FUZZ_CASES: readonly FuzzCase[] = generateFuzzCases();
