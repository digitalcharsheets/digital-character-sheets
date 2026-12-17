/**
 * ─── LANDMARK: CURVE INTERSECTION MATH ─────────────────────────────────────
 * Общие примитивы пересечений кривых: типы записей, допуски, локальный кадр
 * эллипса, изоляция корней многочленов, проекции на кубику и уточнение пары
 * кубик. Модуль внутренний: публичные функции и типы живут в `intersect.ts`,
 * а `intersect-curves.ts` берёт отсюда математику для A×A/A×C/C×C.
 */

import type { ScenePoint } from '../../model';
import {
  segmentPointAt,
  segmentTangentAt,
  type CurveArc,
  type CurveCubic,
} from './segments';
import { clamp01, CURVE_EPS } from './tolerances';

export type IntersectionKind = 'cross' | 'touch' | 'overlap';

export interface RawRecord {
  t1: number;
  t2: number;
  kind: IntersectionKind;
}

export interface PolyRoot {
  t: number;
  odd: boolean;
}

export type EllipseLike = Pick<
  CurveArc,
  'cx' | 'cy' | 'rx' | 'ry' | 'rotation'
>;

export const TWO_PI = Math.PI * 2;
/** Порог «конец сегмента» для классификации cross/touch (параметр, не расстояние). */
export const ENDPOINT_TOL = 1e-7;
/**
 * Параметрический запас, в пределах которого два корня с совпадающей точкой
 * считаются одним узлом. Нужен для дубликатов из соседних листьев C×C и
 * двойных событий перекрытия; при этом узлы самопересечения с разными
 * параметрами, но одной точкой не склеиваются, если параметры разошлись.
 */
export const DEDUPE_PARAM = 1e-3;
/**
 * Геометрическая глубина, при которой почти касание считается касанием и два
 * близких корня сливаются в один. На порядок строже onCurve: реальные
 * пересечения с глубиной больше порога остаются двумя точками, а ошибка
 * округления дискриминанта на больших радиусах укладывается в порог.
 */
export const TANGENT_DEPTH = CURVE_EPS.onCurve * 0.1;
/** Синус угла между касательными, ниже которого пересечение кубик — касание. */
export const CUBIC_TANGENT_SIN = 1e-6;
/** Узлы рекурсии C×C: превышение — численный срыв, а не зависание. */
export const CUBIC_NODE_BUDGET = 4000;
export const CUBIC_MAX_DEPTH = 40;
/** Плоскостность листа C×C: кривая лежит в этих пределах от своей хорды. */
export const CUBIC_FLATNESS_TOL = CURVE_EPS.onCurve * 0.5;
/** Допуск на расстояние хорд листа: покрывает две плоскостности плюс onCurve. */
export const CUBIC_CHORD_TOL = CURVE_EPS.onCurve * 2;

// ─── Векторная арифметика ───────────────────────────────────────────────────

export function sub(p: ScenePoint, q: ScenePoint): ScenePoint {
  return { x: p.x - q.x, y: p.y - q.y };
}

export function cross(a: ScenePoint, b: ScenePoint): number {
  return a.x * b.y - a.y * b.x;
}

export function dot(a: ScenePoint, b: ScenePoint): number {
  return a.x * b.x + a.y * b.y;
}

export function dist(p: ScenePoint, q: ScenePoint): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

export function lerpPoint(p: ScenePoint, q: ScenePoint, t: number): ScenePoint {
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

export function midPoint(p: ScenePoint, q: ScenePoint): ScenePoint {
  return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
}

export function isEndpoint(t: number): boolean {
  return t <= ENDPOINT_TOL || t >= 1 - ENDPOINT_TOL;
}

export function isFinitePoint(p: ScenePoint): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Проекция точки на прямую (без ограничения параметра). */
export function projectOnLine(
  a: ScenePoint,
  b: ScenePoint,
  p: ScenePoint,
): number {
  const d = sub(b, a);
  const dd = dot(d, d);
  return dd > 0 ? dot(sub(p, a), d) / dd : 0;
}

// ─── Эллипс: локальный кадр, невязка, ближайшая точка ──────────────────────

export function toLocalDir(e: EllipseLike, v: ScenePoint): ScenePoint {
  const cosR = Math.cos(e.rotation);
  const sinR = Math.sin(e.rotation);
  return { x: v.x * cosR + v.y * sinR, y: -v.x * sinR + v.y * cosR };
}

export function toLocal(e: EllipseLike, p: ScenePoint): ScenePoint {
  return toLocalDir(e, { x: p.x - e.cx, y: p.y - e.cy });
}

export function ellipsePoint(e: EllipseLike, theta: number): ScenePoint {
  const cosR = Math.cos(e.rotation);
  const sinR = Math.sin(e.rotation);
  const lx = e.rx * Math.cos(theta);
  const ly = e.ry * Math.sin(theta);
  return { x: e.cx + lx * cosR - ly * sinR, y: e.cy + lx * sinR + ly * cosR };
}

/** Нормированный неявный признак эллипса: <0 внутри, >0 снаружи, 0 на кривой. */
export function arcValue(e: EllipseLike, p: ScenePoint): number {
  const l = toLocal(e, p);
  const u = l.x / e.rx;
  const v = l.y / e.ry;
  return u * u + v * v - 1;
}

/**
 * Угол ближайшей к точке точки эллипса. Условие стационарности
 * h(θ) = (ry²−rx²)·sinθ·cosθ + u·rx·sinθ − v·ry·cosθ = 0; Ньютон стартует с
 * радиального угла и для точек вблизи эллипса сходится за пару шагов.
 */
export function closestEllipseAngle(e: EllipseLike, p: ScenePoint): number {
  const l = toLocal(e, p);
  const { rx, ry } = e;
  let theta = Math.atan2(l.y / ry, l.x / rx);
  for (let i = 0; i < 12; i += 1) {
    const s = Math.sin(theta);
    const c = Math.cos(theta);
    const h = (ry * ry - rx * rx) * s * c + l.x * rx * s - l.y * ry * c;
    const dh =
      (ry * ry - rx * rx) * (c * c - s * s) + l.x * rx * c + l.y * ry * s;
    if (!(Math.abs(dh) > 1e-15)) break;
    const step = h / dh;
    theta -= step;
    if (Math.abs(step) <= 1e-15) break;
  }
  return theta;
}

export function projectToEllipse(
  e: EllipseLike,
  p: ScenePoint,
): { theta: number; point: ScenePoint; distance: number } {
  const theta = closestEllipseAngle(e, p);
  const point = ellipsePoint(e, theta);
  return { theta, point, distance: dist(p, point) };
}

// ─── Полиномы: изоляция корней и кратность ─────────────────────────────────

/** Отбрасывает заведомо нулевые старшие коэффициенты (степень фактически ниже). */
export function trimPoly(coeffs: number[]): number[] {
  let scale = 0;
  for (const c of coeffs) scale = Math.max(scale, Math.abs(c));
  if (scale === 0) return [0];
  let size = coeffs.length;
  while (size > 1 && Math.abs(coeffs[size - 1]) <= scale * 1e-14) size -= 1;
  return coeffs.slice(0, size);
}

export function polyEval(coeffs: number[], t: number): number {
  let value = 0;
  for (let i = coeffs.length - 1; i >= 0; i -= 1) value = value * t + coeffs[i];
  return value;
}

export function polyDeriv(coeffs: number[]): number[] {
  if (coeffs.length <= 1) return [0];
  const out: number[] = [];
  for (let i = 1; i < coeffs.length; i += 1) out.push(coeffs[i] * i);
  return out;
}

export function polyAbsSum(coeffs: number[]): number {
  let sum = 0;
  for (const c of coeffs) sum += Math.abs(c);
  return sum;
}

export function uniqueSorted(values: number[], tol = 1e-12): number[] {
  const sorted = values.slice().sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (out.length === 0 || value - out[out.length - 1] > tol) out.push(value);
  }
  return out;
}

/** Бисекция корня на интервале, где знаки на концах противоположны. */
export function bisectRoot(
  fn: (x: number) => number,
  lo: number,
  hi: number,
  flo: number,
): number {
  let left = lo;
  let right = hi;
  let fLeft = flo;
  for (let i = 0; i < 80; i += 1) {
    const mid = (left + right) / 2;
    const fMid = fn(mid);
    if (fMid === 0 || right - left <= 1e-15) return mid;
    if ((fLeft < 0 && fMid < 0) || (fLeft > 0 && fMid > 0)) {
      left = mid;
      fLeft = fMid;
    } else {
      right = mid;
    }
  }
  return (left + right) / 2;
}

export function quadraticRoots(c: number[]): PolyRoot[] {
  const a = c[2];
  const b = c[1];
  const cc = c[0];
  if (Math.abs(a) <= 1e-300) {
    if (Math.abs(b) <= 1e-300) return [];
    return [{ t: -cc / b, odd: true }];
  }
  const disc = b * b - 4 * a * cc;
  const rel = 1e-14 * (b * b + Math.abs(4 * a * cc));
  if (disc < -rel) return [];
  if (disc <= rel) return [{ t: -b / (2 * a), odd: false }];
  const root = Math.sqrt(disc);
  // Устойчивая формула Виета: без вычитания близких величин.
  const q = -0.5 * (b + (b >= 0 ? root : -root));
  const t1 = q / a;
  const t2 = q !== 0 ? cc / q : -b / (2 * a);
  return [
    { t: Math.min(t1, t2), odd: true },
    { t: Math.max(t1, t2), odd: true },
  ];
}

/**
 * Корни многочлена на [0,1], где он меняет знак, плюс корни, попавшие точно
 * в критические точки (касания/кратные корни). Нужны критические точки
 * степени 6 в A×C: там важны все экстремумы, а кратность не требуется.
 */
export function oddRootsIn01(coeffs: number[]): number[] {
  const c = trimPoly(coeffs);
  const deg = c.length - 1;
  if (deg <= 0) return [];
  if (deg === 1) {
    const t = -c[0] / c[1];
    return t >= -1e-12 && t <= 1 + 1e-12 ? [clamp01(t)] : [];
  }
  if (deg === 2) {
    return quadraticRoots(c)
      .map((r) => r.t)
      .filter((t) => t >= -1e-12 && t <= 1 + 1e-12)
      .map(clamp01);
  }
  const zeroTol = polyAbsSum(c) * 1e-12;
  const critical = oddRootsIn01(polyDeriv(c)).filter((t) => t > 0 && t < 1);
  const pts = uniqueSorted([0, ...critical, 1]);
  const vals = pts.map((t) => polyEval(c, t));
  const roots: number[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    if (Math.abs(vals[i]) <= zeroTol) roots.push(pts[i]);
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (vals[i] * vals[i + 1] < 0) {
      roots.push(
        bisectRoot((t) => polyEval(c, t), pts[i], pts[i + 1], vals[i]),
      );
    }
  }
  return uniqueSorted(roots);
}

/**
 * Чётность кратности корня в конце отрезка: первая ненулевая производная
 * нечётного порядка — кривая пересекает прямую, чётного — касается.
 */
export function endpointOdd(c: number[], t: number): boolean {
  let d = c;
  for (let order = 1; order <= 6; order += 1) {
    d = polyDeriv(d);
    const scale = polyAbsSum(d);
    if (scale === 0) return true;
    if (Math.abs(polyEval(d, t)) > scale * 1e-9) return order % 2 === 1;
  }
  return true;
}

/**
 * Корни кубического (или вырожденного) многочлена F(t)=cross(d, C(t)-a) на
 * [0,1] с признаком пересечения. gapScale = |d| переводит значения F в
 * геометрическое расстояние до прямой, поэтому пороги касания заданы в клетках,
 * а не в масштабе коэффициентов. Провал внутрь прямой даёт два корня по смене
 * знака; касание/тройной корень ловится в критической точке.
 */
export function cubicRoots(coeffs: number[], gapScale: number): PolyRoot[] {
  const c = trimPoly(coeffs);
  const deg = c.length - 1;
  if (deg <= 0) return [];
  if (deg === 1) {
    const t = -c[0] / c[1];
    return t >= -1e-12 && t <= 1 + 1e-12 ? [{ t: clamp01(t), odd: true }] : [];
  }
  if (deg === 2) {
    return quadraticRoots(c)
      .filter((r) => r.t >= -1e-12 && r.t <= 1 + 1e-12)
      .map((r) => ({ t: clamp01(r.t), odd: r.odd }));
  }
  const clearedTol = TANGENT_DEPTH * gapScale;
  const crit = quadraticRoots(polyDeriv(c))
    .map((r) => r.t)
    .filter((t) => t > 0 && t < 1);
  const pts = uniqueSorted([0, ...crit, 1]);
  const vals = pts.map((t) => polyEval(c, t));
  const last = pts.length - 1;
  // «Очищенная» точка — кривая проходит в пределах TANGENT_DEPTH от прямой:
  // корень здесь считается касанием, а соседние интервалы не ищут пару корней.
  const cleared = vals.map((v) => Math.abs(v) <= clearedTol);
  const roots: PolyRoot[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const gap = Math.abs(vals[i]) / gapScale;
    if (i === 0 || i === last) {
      if (gap <= CURVE_EPS.onCurve) {
        roots.push({
          t: pts[i],
          odd: cleared[i] ? endpointOdd(c, pts[i]) : false,
        });
      }
      continue;
    }
    if (cleared[i]) {
      const lm = polyEval(c, (pts[i - 1] + pts[i]) / 2);
      const rm = polyEval(c, (pts[i] + pts[i + 1]) / 2);
      roots.push({
        t: pts[i],
        odd: lm !== 0 && rm !== 0 && Math.sign(lm) !== Math.sign(rm),
      });
      continue;
    }
    const isMin = vals[i] <= vals[i - 1] && vals[i] <= vals[i + 1];
    const isMax = vals[i] >= vals[i - 1] && vals[i] >= vals[i + 1];
    // Касание снаружи (минимум над прямой) или изнутри (максимум под прямой).
    if (
      gap <= CURVE_EPS.onCurve &&
      ((isMin && vals[i] > 0) || (isMax && vals[i] < 0))
    ) {
      roots.push({ t: pts[i], odd: false });
    }
  }
  for (let i = 0; i < last; i += 1) {
    if (cleared[i] || cleared[i + 1]) continue;
    if (vals[i] * vals[i + 1] < 0) {
      roots.push({
        t: bisectRoot((t) => polyEval(c, t), pts[i], pts[i + 1], vals[i]),
        odd: true,
      });
    }
  }
  roots.sort((a, b) => a.t - b.t);
  const out: PolyRoot[] = [];
  for (const root of roots) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(root.t - prev.t) <= 1e-9) {
      prev.odd = prev.odd || root.odd;
      continue;
    }
    out.push({ ...root });
  }
  return out;
}

// ─── Кубика: коэффициенты, проекция, плоскостность, деление ─────────────────

/** Степенные коэффициенты P(t) = P0 + P1·t + P2·t² + P3·t³. */
export function cubicPower(
  cubic: CurveCubic,
): [ScenePoint, ScenePoint, ScenePoint, ScenePoint] {
  const { p0, c1, c2, p3 } = cubic;
  return [
    { x: p0.x, y: p0.y },
    { x: 3 * (c1.x - p0.x), y: 3 * (c1.y - p0.y) },
    { x: 3 * (p0.x - 2 * c1.x + c2.x), y: 3 * (p0.y - 2 * c1.y + c2.y) },
    {
      x: -p0.x + 3 * c1.x - 3 * c2.x + p3.x,
      y: -p0.y + 3 * c1.y - 3 * c2.y + p3.y,
    },
  ];
}

export function cubicControls(cubic: CurveCubic): ScenePoint[] {
  return [cubic.p0, cubic.c1, cubic.c2, cubic.p3];
}

export interface CubicFrame {
  p: ScenePoint;
  d1: ScenePoint;
  d2: ScenePoint;
}

export function cubicFrame(cubic: CurveCubic, t: number): CubicFrame {
  const v = 1 - t;
  const p = segmentPointAt(cubic, t);
  const d1 = segmentTangentAt(cubic, t);
  const d2 = {
    x:
      6 *
      (v * (cubic.p0.x - 2 * cubic.c1.x + cubic.c2.x) +
        t * (cubic.c1.x - 2 * cubic.c2.x + cubic.p3.x)),
    y:
      6 *
      (v * (cubic.p0.y - 2 * cubic.c1.y + cubic.c2.y) +
        t * (cubic.c1.y - 2 * cubic.c2.y + cubic.p3.y)),
  };
  return { p, d1, d2 };
}

/** Ньютоновская проекция точки на кубику из подсказки; distance — гейт качества. */
export function refineCubicProjection(
  cubic: CurveCubic,
  p: ScenePoint,
  start: number,
): { t: number; distance: number } {
  let t = clamp01(start);
  let bestT = t;
  let bestD = dist(segmentPointAt(cubic, t), p);
  for (let i = 0; i < 16; i += 1) {
    const frame = cubicFrame(cubic, t);
    const rel = sub(frame.p, p);
    const f1 = dot(rel, frame.d1);
    const f2 = dot(frame.d1, frame.d1) + dot(rel, frame.d2);
    if (!(Math.abs(f2) > 1e-18)) break;
    const step = f1 / f2;
    t = clamp01(t - step);
    const d = dist(segmentPointAt(cubic, t), p);
    if (d < bestD) {
      bestD = d;
      bestT = t;
    }
    if (Math.abs(step) <= 1e-14) break;
  }
  return { t: bestT, distance: bestD };
}

/** Параметр ближайшей к точке точки кубики; при плохой подсказке — грубый перебор. */
export function closestParamOnCubic(
  cubic: CurveCubic,
  p: ScenePoint,
  hint = 0.5,
): number {
  let best = refineCubicProjection(cubic, p, hint);
  if (best.distance > CURVE_EPS.onCurve) {
    for (let i = 0; i <= 16; i += 1) {
      const candidate = refineCubicProjection(cubic, p, i / 16);
      if (candidate.distance < best.distance) best = candidate;
    }
  }
  return best.t;
}

/** Деление кубики пополам по де Кастельо. */
export function splitCubic(cubic: CurveCubic): [CurveCubic, CurveCubic] {
  const { p0, c1, c2, p3 } = cubic;
  const m01 = midPoint(p0, c1);
  const m12 = midPoint(c1, c2);
  const m23 = midPoint(c2, p3);
  const m012 = midPoint(m01, m12);
  const m123 = midPoint(m12, m23);
  const mid = midPoint(m012, m123);
  return [
    { kind: 'C', p0: { ...p0 }, c1: m01, c2: m012, p3: mid },
    { kind: 'C', p0: { ...mid }, c1: m123, c2: m23, p3: { ...p3 } },
  ];
}

/** Насколько контрольный многоугольник отклоняется от хорды (мера плоскостности). */
export function cubicFlatness(cubic: CurveCubic): number {
  const chord = sub(cubic.p3, cubic.p0);
  const chordLen = Math.hypot(chord.x, chord.y);
  if (chordLen > 1e-12) {
    const d1 = Math.abs(cross(chord, sub(cubic.c1, cubic.p0))) / chordLen;
    const d2 = Math.abs(cross(chord, sub(cubic.c2, cubic.p0))) / chordLen;
    return Math.max(d1, d2);
  }
  // Замкнутая или вырожденная хорда: мера — размах контрольного многоугольника.
  return Math.max(
    dist(cubic.p0, cubic.c1),
    dist(cubic.p0, cubic.c2),
    dist(cubic.p0, cubic.p3),
  );
}

/**
 * Разделяет ли контрольные многоугольники двух кубик по какой-либо оси.
 * Любая найденная ось — доказательство, что кривые (лежащие в выпуклых
 * оболочках контрольных точек) разнесены; не найденная — лишь «не знаем»,
 * поэтому тест безопасен и для невыпуклых контрольных многоугольников.
 */
export function polygonsSeparated(
  p: ScenePoint[],
  q: ScenePoint[],
  pad: number,
): boolean {
  const axes: ScenePoint[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
  ];
  for (const ring of [p, q]) {
    for (let i = 0; i < ring.length; i += 1) {
      const edge = sub(ring[(i + 1) % ring.length], ring[i]);
      const length = Math.hypot(edge.x, edge.y);
      if (length > 1e-12)
        axes.push({ x: -edge.y / length, y: edge.x / length });
    }
  }
  for (const axis of axes) {
    let pMin = Infinity;
    let pMax = -Infinity;
    let qMin = Infinity;
    let qMax = -Infinity;
    for (const point of p) {
      const value = dot(point, axis);
      if (value < pMin) pMin = value;
      if (value > pMax) pMax = value;
    }
    for (const point of q) {
      const value = dot(point, axis);
      if (value < qMin) qMin = value;
      if (value > qMax) qMax = value;
    }
    if (pMax + pad < qMin || qMax + pad < pMin) return true;
  }
  return false;
}

/** Ближайшие параметры двух отрезков; нужны как затравка для хорд листа C×C. */
export function closestSegmentParams(
  a0: ScenePoint,
  a1: ScenePoint,
  b0: ScenePoint,
  b1: ScenePoint,
): { u: number; v: number } {
  const d1 = sub(a1, a0);
  const d2 = sub(b1, b0);
  const r = sub(a0, b0);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  if (a <= 1e-18 && e <= 1e-18) return { u: 0, v: 0 };
  if (a <= 1e-18) return { u: 0, v: clamp01(f / e) };
  const c = dot(d1, r);
  if (e <= 1e-18) return { u: clamp01(-c / a), v: 0 };
  const b = dot(d1, d2);
  const denom = a * e - b * b;
  let u = denom > 1e-18 ? clamp01((b * f - c * e) / denom) : 0;
  let v = (b * u + f) / e;
  if (v < 0) {
    v = 0;
    u = clamp01(-c / a);
  } else if (v > 1) {
    v = 1;
    u = clamp01((b - c) / a);
  }
  return { u, v };
}

/**
 * Уточнение пары параметров кубик по системе стационарности расстояния
 * D·P'=0, D·Q'=0 (D=P−Q). Для трансверсального пересечения она невырождена и
 * Ньютон сходится квадратично; у касания гессиан вырождается, и тогда шаг
 * берётся из регуляризованного Гаусса-Ньютона по D — он сохраняет спуск вдоль
 * общей касательной. Демпфирование по фактическому |D| не даёт шагу ухудшить
 * невязку, поэтому процедура безопасна и для почти касающихся кривых.
 */
export function refineCubicPair(
  a: CurveCubic,
  b: CurveCubic,
  startT1: number,
  startT2: number,
): { t1: number; t2: number; residual: number } {
  let x = clamp01(startT1);
  let y = clamp01(startT2);
  let bestX = x;
  let bestY = y;
  let bestR = dist(segmentPointAt(a, x), segmentPointAt(b, y));
  // Цель по невязке на два порядка строже onCurve: у касания невязка ~ u²,
  // поэтому остановка на 0.01·onCurve оставляла бы параметр на 1e-5 от точки.
  const target = CURVE_EPS.onCurve * 1e-7;
  for (let iter = 0; iter < 80; iter += 1) {
    if (bestR <= target) break;
    const fa = cubicFrame(a, x);
    const fb = cubicFrame(b, y);
    const d = sub(fa.p, fb.p);
    const r1 = Math.hypot(d.x, d.y);
    const g1 = dot(d, fa.d1);
    const g2 = dot(d, fb.d1);
    const j11 = dot(fa.d1, fa.d1) + dot(d, fa.d2);
    const j12 = -dot(fb.d1, fa.d1);
    const j21 = dot(fa.d1, fb.d1);
    const j22 = -dot(fb.d1, fb.d1) + dot(d, fb.d2);
    const det = j11 * j22 - j12 * j21;
    const detScale = Math.abs(j11 * j22) + Math.abs(j12 * j21) + 1e-300;
    let dx = 0;
    let dy = 0;
    // Порог вырождения близок к машинной точности: у касания det ~ u², и
    // слишком ранний переход на Гаусса-Ньютона останавливал уточнение на
    // расстоянии ~5e-7 от точки касания (невязка уже мала, параметр — нет).
    if (Math.abs(det) > detScale * 1e-15) {
      dx = (-g1 * j22 + g2 * j12) / det;
      dy = (-g2 * j11 + g1 * j21) / det;
    } else {
      const a11 = dot(fa.d1, fa.d1);
      const a12 = -dot(fa.d1, fb.d1);
      const a22 = dot(fb.d1, fb.d1);
      const mu = 1e-10 * (a11 + a22 + 1);
      const m11 = a11 + mu;
      const m22 = a22 + mu;
      const md = m11 * m22 - a12 * a12;
      if (!(Math.abs(md) > 1e-300)) break;
      const b1 = -dot(fa.d1, d);
      const b2 = dot(fb.d1, d);
      dx = (b1 * m22 - b2 * a12) / md;
      dy = (m11 * b2 - a12 * b1) / md;
    }
    if (!(Math.abs(dx) + Math.abs(dy) > 1e-18)) break;
    let scale = 1;
    let improved = false;
    for (let k = 0; k < 12; k += 1) {
      const nx = clamp01(x + dx * scale);
      const ny = clamp01(y + dy * scale);
      const nr = dist(segmentPointAt(a, nx), segmentPointAt(b, ny));
      if (nr < r1) {
        x = nx;
        y = ny;
        if (nr < bestR) {
          bestR = nr;
          bestX = nx;
          bestY = ny;
        }
        improved = true;
        break;
      }
      scale *= 0.5;
    }
    if (!improved) break;
  }
  return { t1: bestX, t2: bestY, residual: bestR };
}

export function sameCubic(a: CurveCubic, b: CurveCubic): boolean {
  return (
    dist(a.p0, b.p0) <= CURVE_EPS.onCurve &&
    dist(a.c1, b.c1) <= CURVE_EPS.onCurve &&
    dist(a.c2, b.c2) <= CURVE_EPS.onCurve &&
    dist(a.p3, b.p3) <= CURVE_EPS.onCurve
  );
}
