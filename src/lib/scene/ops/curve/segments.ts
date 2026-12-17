import type { ScenePoint } from '../../model';
import { clamp01, CURVE_EPS } from './tolerances';

/**
 * ─── LANDMARK: CURVE SEGMENTS ─────────────────────────────────────────────
 * Мировые сегменты ядра L/A/C. Ядро не знает о примитивах сцены: сюда
 * приходят уже готовые линии, эллиптические дуги и кубические Безье в
 * координатах клеток. Дуга хранит центр/полуоси/поворот/углы, поэтому
 * разбиение и пересечения не теряют её тип и не превращают в ломаную.
 *
 * Соглашения:
 * - y направлена вниз (экранные координаты); положительное направление угла
 *   — по часовой стрелке на экране;
 * - точка дуги: P(θ) = C + R(rotation) · (rx·cosθ, ry·sinθ);
 * - `sweep = end − start`: положительный — обход по возрастанию θ,
 *   отрицательный — обращённая дуга (reverse меняет start/end местами);
 * - |sweep| ∈ (0, 2π]; полный оборот допустим только как внутреннее
 *   представление эллипса-операнда.
 */

export interface CurveLine {
  kind: 'L';
  a: ScenePoint;
  b: ScenePoint;
}

export interface CurveArc {
  kind: 'A';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Угол поворота осей эллипса, радианы. */
  rotation: number;
  /** Начальный угол траектории, радианы. */
  start: number;
  /** Конечный угол траектории, радианы. */
  end: number;
}

export interface CurveCubic {
  kind: 'C';
  p0: ScenePoint;
  c1: ScenePoint;
  c2: ScenePoint;
  p3: ScenePoint;
}

export type CurveSegment = CurveLine | CurveArc | CurveCubic;

export interface CurveContour {
  closed: boolean;
  segments: CurveSegment[];
}

/** Регион заливки: evenodd по всем замкнутым контурам. */
export interface CurveRegion {
  contours: CurveContour[];
}

/** Замкнутое кольцо из стыкующихся сегментов. */
export interface CurveLoop {
  segments: CurveSegment[];
}

/** Связная часть заливки: внешняя петля и её непосредственные дырки. */
export interface CurveComponent {
  outer: CurveLoop;
  holes: CurveLoop[];
}

export interface CurveBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const TWO_PI = Math.PI * 2;

function modTwoPi(angle: number): number {
  const wrapped = angle % TWO_PI;
  return wrapped < 0 ? wrapped + TWO_PI : wrapped;
}

function point(x: number, y: number): ScenePoint {
  return { x, y };
}

// ─── Точки и производные ────────────────────────────────────────────────────

export function arcSweep(arc: CurveArc): number {
  return arc.end - arc.start;
}

export function arcPointAtAngle(arc: CurveArc, theta: number): ScenePoint {
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const localX = arc.rx * Math.cos(theta);
  const localY = arc.ry * Math.sin(theta);
  return point(
    arc.cx + localX * cosR - localY * sinR,
    arc.cy + localX * sinR + localY * cosR,
  );
}

/** Угол точки в системе эллипса дуги (без проверки диапазона). */
export function arcAngleAtPoint(arc: CurveArc, p: ScenePoint): number {
  const dx = p.x - arc.cx;
  const dy = p.y - arc.cy;
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const localX = dx * cosR + dy * sinR;
  const localY = -dx * sinR + dy * cosR;
  return Math.atan2(localY / arc.ry, localX / arc.rx);
}

/**
 * Параметр t∈[0,1] дуги для угла θ или null, если угол вне траектории.
 * Учитывает знак sweep и полный оборот; концы траектории включаются с
 * угловым допуском.
 */
export function arcParamOfAngle(arc: CurveArc, theta: number): number | null {
  const sweep = arcSweep(arc);
  const magnitude = Math.abs(sweep);
  if (!Number.isFinite(sweep) || magnitude <= CURVE_EPS.angle) return null;
  let delta =
    sweep > 0 ? modTwoPi(theta - arc.start) : modTwoPi(arc.start - theta);
  // Точка чуть «до» старта по ходу обхода — это старт, а не конец круга.
  if (delta > TWO_PI - CURVE_EPS.angle) delta -= TWO_PI;
  if (delta < -CURVE_EPS.angle || delta > magnitude + CURVE_EPS.angle) {
    return null;
  }
  return clamp01(delta / magnitude);
}

export function arcContainsAngle(arc: CurveArc, theta: number): boolean {
  return arcParamOfAngle(arc, theta) !== null;
}

export function segmentStart(seg: CurveSegment): ScenePoint {
  if (seg.kind === 'L') return { x: seg.a.x, y: seg.a.y };
  if (seg.kind === 'A') return arcPointAtAngle(seg, seg.start);
  return { x: seg.p0.x, y: seg.p0.y };
}

export function segmentEnd(seg: CurveSegment): ScenePoint {
  if (seg.kind === 'L') return { x: seg.b.x, y: seg.b.y };
  if (seg.kind === 'A') return arcPointAtAngle(seg, seg.end);
  return { x: seg.p3.x, y: seg.p3.y };
}

export function segmentPointAt(seg: CurveSegment, t: number): ScenePoint {
  const u = clamp01(t);
  if (seg.kind === 'L') {
    return point(
      seg.a.x + (seg.b.x - seg.a.x) * u,
      seg.a.y + (seg.b.y - seg.a.y) * u,
    );
  }
  if (seg.kind === 'A') {
    return arcPointAtAngle(seg, seg.start + (seg.end - seg.start) * u);
  }
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return point(
    a * seg.p0.x + b * seg.c1.x + c * seg.c2.x + d * seg.p3.x,
    a * seg.p0.y + b * seg.c1.y + c * seg.c2.y + d * seg.p3.y,
  );
}

/** Производная dP/dt (не нормирована; для дуги — с множителем sweep). */
export function segmentTangentAt(seg: CurveSegment, t: number): ScenePoint {
  const u = clamp01(t);
  if (seg.kind === 'L') {
    return point(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
  }
  if (seg.kind === 'A') {
    const sweep = seg.end - seg.start;
    const theta = seg.start + sweep * u;
    const cosR = Math.cos(seg.rotation);
    const sinR = Math.sin(seg.rotation);
    const dLocalX = -seg.rx * Math.sin(theta) * sweep;
    const dLocalY = seg.ry * Math.cos(theta) * sweep;
    return point(
      dLocalX * cosR - dLocalY * sinR,
      dLocalX * sinR + dLocalY * cosR,
    );
  }
  const v = 1 - u;
  const k0 = 3 * v * v;
  const k1 = 6 * v * u;
  const k2 = 3 * u * u;
  return point(
    k0 * (seg.c1.x - seg.p0.x) +
      k1 * (seg.c2.x - seg.c1.x) +
      k2 * (seg.p3.x - seg.c2.x),
    k0 * (seg.c1.y - seg.p0.y) +
      k1 * (seg.c2.y - seg.c1.y) +
      k2 * (seg.p3.y - seg.c2.y),
  );
}

function unit(v: ScenePoint): ScenePoint | null {
  const length = Math.hypot(v.x, v.y);
  if (!(length > 1e-12)) return null;
  return { x: v.x / length, y: v.y / length };
}

/**
 * Единичная касательная; при нулевой производной (вырожденный первый
 * контрольный пункт кубики) — по конечной разности, затем по хорде. Нужна
 * сборке петель: выбор следующего ребра в узле идёт по касательным.
 */
export function segmentUnitTangent(seg: CurveSegment, t: number): ScenePoint {
  const direct = unit(segmentTangentAt(seg, t));
  if (direct) return direct;
  const u = clamp01(t);
  const h = 1e-6;
  const from = segmentPointAt(seg, Math.max(0, u - h));
  const to = segmentPointAt(seg, Math.min(1, u + h));
  const fallback = unit(point(to.x - from.x, to.y - from.y));
  if (fallback) return fallback;
  const start = segmentStart(seg);
  const end = segmentEnd(seg);
  return unit(point(end.x - start.x, end.y - start.y)) ?? { x: 1, y: 0 };
}

// ─── Длина ──────────────────────────────────────────────────────────────────

const GAUSS_LEGENDRE_X = [
  -0.9602898564975363, -0.7966664774136267, -0.525532409916329,
  -0.1834346424956498, 0.1834346424956498, 0.525532409916329,
  0.7966664774136267, 0.9602898564975363,
];
const GAUSS_LEGENDRE_W = [
  0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362,
  0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763,
];

function gaussLegendre(
  fn: (t: number) => number,
  from: number,
  to: number,
  panels: number,
): number {
  const step = (to - from) / panels;
  let sum = 0;
  for (let panel = 0; panel < panels; panel += 1) {
    const mid = from + (panel + 0.5) * step;
    const half = step / 2;
    for (let index = 0; index < GAUSS_LEGENDRE_X.length; index += 1) {
      sum += GAUSS_LEGENDRE_W[index] * fn(mid + half * GAUSS_LEGENDRE_X[index]);
    }
    // Переводим сумму из [-1,1] в [mid−half, mid+half].
  }
  return sum * (step / 2);
}

function arcSpeed(arc: CurveArc, theta: number): number {
  return Math.hypot(arc.rx * Math.sin(theta), arc.ry * Math.cos(theta));
}

/** Длина эллиптической дуги: адаптивное удвоение панелей Гаусса до сходимости. */
export function arcLength(arc: CurveArc): number {
  const sweep = arc.end - arc.start;
  const magnitude = Math.abs(sweep);
  if (magnitude <= CURVE_EPS.length) return 0;
  if (Math.abs(arc.rx - arc.ry) <= 1e-12) return arc.rx * magnitude;
  const from = Math.min(arc.start, arc.end);
  const to = Math.max(arc.start, arc.end);
  const fn = (theta: number) => arcSpeed(arc, theta);
  let previous = gaussLegendre(fn, from, to, 8);
  for (let panels = 16; panels <= 128; panels *= 2) {
    const current = gaussLegendre(fn, from, to, panels);
    if (Math.abs(current - previous) <= 1e-10 * Math.max(1, current)) {
      return current;
    }
    previous = current;
  }
  return previous;
}

function cubicSpeed(cubic: CurveCubic, t: number): number {
  const v = 1 - t;
  const dx =
    3 * v * v * (cubic.c1.x - cubic.p0.x) +
    6 * v * t * (cubic.c2.x - cubic.c1.x) +
    3 * t * t * (cubic.p3.x - cubic.c2.x);
  const dy =
    3 * v * v * (cubic.c1.y - cubic.p0.y) +
    6 * v * t * (cubic.c2.y - cubic.c1.y) +
    3 * t * t * (cubic.p3.y - cubic.c2.y);
  return Math.hypot(dx, dy);
}

/** Длина кубики: адаптивная квадратура Симпсона по скорости. */
export function cubicLength(cubic: CurveCubic): number {
  return adaptiveSimpson((t) => cubicSpeed(cubic, t), 0, 1, 1e-10, 18);
}

function adaptiveSimpson(
  fn: (t: number) => number,
  from: number,
  to: number,
  tolerance: number,
  maxDepth: number,
): number {
  const mid = (from + to) / 2;
  const fa = fn(from);
  const fm = fn(mid);
  const fb = fn(to);
  const whole = ((to - from) / 6) * (fa + 4 * fm + fb);
  const step = (
    a: number,
    b: number,
    f0: number,
    f1: number,
    f2: number,
    approx: number,
    depth: number,
  ): number => {
    const m = (a + b) / 2;
    const lm = (a + m) / 2;
    const rm = (m + b) / 2;
    const flm = fn(lm);
    const frm = fn(rm);
    const left = ((m - a) / 6) * (f0 + 4 * flm + f1);
    const right = ((b - m) / 6) * (f1 + 4 * frm + f2);
    if (depth <= 0 || Math.abs(left + right - approx) <= 15 * tolerance) {
      return left + right + (left + right - approx) / 15;
    }
    return (
      step(a, m, f0, flm, f1, left, depth - 1) +
      step(m, b, f1, frm, f2, right, depth - 1)
    );
  };
  return step(from, to, fa, fm, fb, whole, maxDepth);
}

export function segmentLength(seg: CurveSegment): number {
  if (seg.kind === 'L') return Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
  if (seg.kind === 'A') return arcLength(seg);
  return cubicLength(seg);
}

// ─── Обращение, перенос, эллипсы ────────────────────────────────────────────

export function reverseSegment(seg: CurveSegment): CurveSegment {
  if (seg.kind === 'L') {
    return { kind: 'L', a: { ...seg.b }, b: { ...seg.a } };
  }
  if (seg.kind === 'A') {
    return { ...seg, start: seg.end, end: seg.start };
  }
  return {
    kind: 'C',
    p0: { ...seg.p3 },
    c1: { ...seg.c2 },
    c2: { ...seg.c1 },
    p3: { ...seg.p0 },
  };
}

export function translateSegment(
  seg: CurveSegment,
  dx: number,
  dy: number,
): CurveSegment {
  if (seg.kind === 'L') {
    return {
      kind: 'L',
      a: point(seg.a.x + dx, seg.a.y + dy),
      b: point(seg.b.x + dx, seg.b.y + dy),
    };
  }
  if (seg.kind === 'A') {
    return { ...seg, cx: seg.cx + dx, cy: seg.cy + dy };
  }
  return {
    kind: 'C',
    p0: point(seg.p0.x + dx, seg.p0.y + dy),
    c1: point(seg.c1.x + dx, seg.c1.y + dy),
    c2: point(seg.c2.x + dx, seg.c2.y + dy),
    p3: point(seg.p3.x + dx, seg.p3.y + dy),
  };
}

/** Каноническая запись дуги: эллипс с поворотом в [0, π/2) и углы в его кадре. */
export interface CanonicalArc {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  rotation: number;
  start: number;
  end: number;
}

/**
 * Приводит эллипс дуги к одному представлению: круг — rotation 0; у эллипса
 * оси упорядочены так, что поворот лежит в [0, π/2), а углы траектории
 * пересчитаны в этот кадр. Нужно, чтобы две дуги одного эллипса, записанные
 * с поворотом, отличающимся на π или с переставленными осями, сравнивались и
 * пересекались как совпадающие.
 */
export function canonicalizeArc(arc: CurveArc): CanonicalArc {
  let { rx, ry } = arc;
  if (Math.abs(rx - ry) <= CURVE_EPS.point) {
    const radius = (Math.abs(rx) + Math.abs(ry)) / 2;
    return {
      cx: arc.cx,
      cy: arc.cy,
      rx: radius,
      ry: radius,
      rotation: 0,
      start: arc.start + arc.rotation,
      end: arc.end + arc.rotation,
    };
  }
  let rotation = arc.rotation;
  let shift = 0;
  if (rotation < 0 || rotation >= Math.PI) {
    const turns = Math.floor(rotation / Math.PI);
    rotation -= turns * Math.PI;
    if (rotation < 0) rotation += Math.PI;
    shift += turns * Math.PI;
  }
  if (rotation >= Math.PI / 2) {
    rotation -= Math.PI / 2;
    const swap = rx;
    rx = ry;
    ry = swap;
    shift += Math.PI / 2;
    if (rotation < 0 && rotation > -CURVE_EPS.angle) rotation = 0;
  }
  return {
    cx: arc.cx,
    cy: arc.cy,
    rx,
    ry,
    rotation,
    start: arc.start + shift,
    end: arc.end + shift,
  };
}

function sameEllipse(
  a: CanonicalArc,
  b: CanonicalArc,
  tolerance: number,
): boolean {
  return (
    Math.abs(a.cx - b.cx) <= tolerance &&
    Math.abs(a.cy - b.cy) <= tolerance &&
    Math.abs(a.rx - b.rx) <= tolerance &&
    Math.abs(a.ry - b.ry) <= tolerance &&
    Math.abs(a.rotation - b.rotation) <= Math.max(tolerance, CURVE_EPS.angle)
  );
}

/** Лежат ли две дуги на одном и том же эллипсе (с точностью до π и осей). */
export function arcsShareEllipse(a: CurveArc, b: CurveArc): boolean {
  return sameEllipse(canonicalizeArc(a), canonicalizeArc(b), CURVE_EPS.point);
}

/**
 * Переводит SVG-описание дуги (`A` из path/arc-сегмента: конец, радиусы,
 * поворот осей в градусах, флаги largeArc/sweep) в центр-параметрическую дугу
 * нашего ядра. Алгоритм SVG F.6.5/F.6.6: при слишком малых радиусах они
 * масштабируются вверх, как в SVG. `null` — вырожденный случай (совпавшие
 * концы или нулевые радиусы): дуга как сегмент не определена.
 *
 * Положительный sweep в SVG (`true`) — возрастание угла, то есть по часовой
 * стрелке на экране; это совпадает с положительным `sweep` нашего `CurveArc`.
 */
export function svgArcCenter(
  start: ScenePoint,
  rxInput: number,
  ryInput: number,
  rotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  end: ScenePoint,
): CurveArc | null {
  if (
    ![start.x, start.y, end.x, end.y, rxInput, ryInput, rotationDeg].every(
      (value) => Number.isFinite(value),
    )
  ) {
    return null;
  }
  if (Math.hypot(end.x - start.x, end.y - start.y) <= CURVE_EPS.length) {
    return null;
  }
  let rx = Math.abs(rxInput);
  let ry = Math.abs(ryInput);
  if (rx <= CURVE_EPS.length || ry <= CURVE_EPS.length) return null;
  const phi = (rotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (start.x - end.x) / 2;
  const dy = (start.y - end.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const coef =
    den <= 0
      ? 0
      : (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (start.x + end.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (start.y + end.y) / 2;
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const theta1 = Math.atan2(uy, ux);
  let delta = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  if (!sweep && delta > 0) delta -= Math.PI * 2;
  else if (sweep && delta < 0) delta += Math.PI * 2;
  if (Math.abs(delta) <= CURVE_EPS.angle) return null;
  return {
    kind: 'A',
    cx,
    cy,
    rx,
    ry,
    rotation: phi,
    start: theta1,
    end: theta1 + delta,
  };
}

// ─── Границы ────────────────────────────────────────────────────────────────

export function segmentBounds(seg: CurveSegment): CurveBounds {
  if (seg.kind === 'L') {
    return {
      minX: Math.min(seg.a.x, seg.b.x),
      minY: Math.min(seg.a.y, seg.b.y),
      maxX: Math.max(seg.a.x, seg.b.x),
      maxY: Math.max(seg.a.y, seg.b.y),
    };
  }
  if (seg.kind === 'A') {
    const start = arcPointAtAngle(seg, seg.start);
    const end = arcPointAtAngle(seg, seg.end);
    let minX = Math.min(start.x, end.x);
    let maxX = Math.max(start.x, end.x);
    let minY = Math.min(start.y, end.y);
    let maxY = Math.max(start.y, end.y);
    const cosR = Math.cos(seg.rotation);
    const sinR = Math.sin(seg.rotation);
    // dx/dθ = −rx·cosφ·sinθ − ry·sinφ·cosθ = 0 → tanθ = −ry·sinφ / (rx·cosφ).
    const xAxis = Math.atan2(seg.ry * sinR, -seg.rx * cosR);
    const yAxis = Math.atan2(-seg.ry * cosR, -seg.rx * sinR);
    for (const theta of [xAxis, xAxis + Math.PI, yAxis, yAxis + Math.PI]) {
      if (!arcContainsAngle(seg, theta)) continue;
      const p = arcPointAtAngle(seg, theta);
      // Кандидат, совпавший с концом дуги (например, θ=2π при start=0),
      // ничего не добавляет, зато sin(2π) даёт −1e-15 и портит точный bounds.
      if (
        Math.hypot(p.x - start.x, p.y - start.y) <= CURVE_EPS.point ||
        Math.hypot(p.x - end.x, p.y - end.y) <= CURVE_EPS.point
      ) {
        continue;
      }
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    return { minX, minY, maxX, maxY };
  }
  const start = seg.p0;
  const end = seg.p3;
  let minX = Math.min(start.x, end.x);
  let maxX = Math.max(start.x, end.x);
  let minY = Math.min(start.y, end.y);
  let maxY = Math.max(start.y, end.y);
  for (const axis of ['x', 'y'] as const) {
    const p0 = seg.p0[axis];
    const p1 = seg.c1[axis];
    const p2 = seg.c2[axis];
    const p3 = seg.p3[axis];
    const a = -p0 + 3 * p1 - 3 * p2 + p3;
    const b = 2 * (p0 - 2 * p1 + p2);
    const c = p1 - p0;
    const roots: number[] = [];
    if (Math.abs(a) <= 1e-12) {
      if (Math.abs(b) > 1e-12) roots.push(-c / b);
    } else {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        roots.push((-b - root) / (2 * a), (-b + root) / (2 * a));
      }
    }
    for (const t of roots) {
      if (t <= 0 || t >= 1) continue;
      const p = segmentPointAt(seg, t);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, maxX, maxY };
}

export function boundsUnion(a: CurveBounds, b: CurveBounds): CurveBounds {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

export function boundsIntersect(
  a: CurveBounds,
  b: CurveBounds,
  pad = 0,
): boolean {
  return (
    a.minX - pad <= b.maxX &&
    b.minX - pad <= a.maxX &&
    a.minY - pad <= b.maxY &&
    b.minY - pad <= a.maxY
  );
}
