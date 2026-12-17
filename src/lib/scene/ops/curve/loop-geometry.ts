import type { ScenePoint } from '../../model';
import {
  arcAngleAtPoint,
  arcContainsAngle,
  arcPointAtAngle,
  reverseSegment,
  segmentBounds,
  segmentPointAt,
  type CurveArc,
  type CurveBounds,
  type CurveCubic,
  type CurveSegment,
} from './segments';
import { CURVE_EPS } from './tolerances';

const TWO_PI = Math.PI * 2;

/**
 * ─── LANDMARK: CURVE LOOP GEOMETRY ────────────────────────────────────────
 * Внутренние помощники сборки и вложенности петель: углы и кривизна для
 * tie-break в узлах касания, расстояние от точки до сегмента (нужно, чтобы
 * внутренняя точка одной петли не оказалась на границе другой) и ориентация
 * петли по глубине. Вынесено из `loops.ts`, чтобы тот укладывался в бюджет
 * строк; снаружи модуль не экспортируется.
 */

export function pointDistance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Приводит угол к (−π, π]; нужен, чтобы «ровно назад» не превращалось в 2π. */
export function wrapToPi(angle: number): number {
  let wrapped = angle % TWO_PI;
  if (wrapped <= -Math.PI) wrapped += TWO_PI;
  else if (wrapped > Math.PI) wrapped -= TWO_PI;
  return wrapped;
}

/**
 * Знаковая кривизна сегмента в параметре t: cross(T, A)/|T|³, где T и A —
 * первая и вторая производные по t. Положительная — касательная вращается по
 * часовой стрелке (в экранных координатах), то есть кривая загибает вправо.
 * Нужна только для tie-break в узлах касания, поэтому считается лениво.
 */
export function signedCurvatureAt(seg: CurveSegment, t: number): number {
  if (seg.kind === 'L') return 0;
  let tx: number;
  let ty: number;
  let ax: number;
  let ay: number;
  if (seg.kind === 'A') {
    const sweep = seg.end - seg.start;
    const theta = seg.start + sweep * t;
    const cosR = Math.cos(seg.rotation);
    const sinR = Math.sin(seg.rotation);
    const dLocalX = -seg.rx * Math.sin(theta) * sweep;
    const dLocalY = seg.ry * Math.cos(theta) * sweep;
    const ddLocalX = -seg.rx * Math.cos(theta) * sweep * sweep;
    const ddLocalY = -seg.ry * Math.sin(theta) * sweep * sweep;
    tx = dLocalX * cosR - dLocalY * sinR;
    ty = dLocalX * sinR + dLocalY * cosR;
    ax = ddLocalX * cosR - ddLocalY * sinR;
    ay = ddLocalX * sinR + ddLocalY * cosR;
  } else {
    const u = 1 - t;
    tx =
      3 * u * u * (seg.c1.x - seg.p0.x) +
      6 * u * t * (seg.c2.x - seg.c1.x) +
      3 * t * t * (seg.p3.x - seg.c2.x);
    ty =
      3 * u * u * (seg.c1.y - seg.p0.y) +
      6 * u * t * (seg.c2.y - seg.c1.y) +
      3 * t * t * (seg.p3.y - seg.c2.y);
    ax =
      6 *
      (u * (seg.p0.x - 2 * seg.c1.x + seg.c2.x) +
        t * (seg.c1.x - 2 * seg.c2.x + seg.p3.x));
    ay =
      6 *
      (u * (seg.p0.y - 2 * seg.c1.y + seg.c2.y) +
        t * (seg.c1.y - 2 * seg.c2.y + seg.p3.y));
  }
  const speed = Math.hypot(tx, ty);
  if (!(speed > 1e-12)) return 0;
  return (tx * ay - ty * ax) / (speed * speed * speed);
}

function distancePointToSegment(
  point: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!(lengthSquared > 0)) return pointDistance(point, a);
  let t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/**
 * Расстояние от точки до дуги. Для точки, чей параметрический угол лежит на
 * дуге, берём |F|/|∇F| для неявного уравнения эллипса: оценка верна первого
 * порядка и не врёт на вытянутом эллипсе, где радиальная проекция из центра
 * даёт ошибку в разы. Концы дуги проверяются отдельно.
 */
function distancePointToArc(point: ScenePoint, arc: CurveArc): number {
  const start = arcPointAtAngle(arc, arc.start);
  const end = arcPointAtAngle(arc, arc.end);
  let best = Math.min(pointDistance(point, start), pointDistance(point, end));
  const theta = arcAngleAtPoint(arc, point);
  if (!arcContainsAngle(arc, theta)) return best;
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const dx = point.x - arc.cx;
  const dy = point.y - arc.cy;
  const localX = dx * cosR + dy * sinR;
  const localY = -dx * sinR + dy * cosR;
  const fx = localX / arc.rx;
  const fy = localY / arc.ry;
  const implicit = fx * fx + fy * fy - 1;
  const gradient = Math.hypot((2 * fx) / arc.rx, (2 * fy) / arc.ry);
  if (gradient > 1e-12) best = Math.min(best, Math.abs(implicit) / gradient);
  return best;
}

const CUBIC_DISTANCE_SAMPLES = 32;

/** Расстояние от точки до кубики: грубая сетка по t + золотое сечение вокруг лучшей пробы. */
function distancePointToCubic(point: ScenePoint, cubic: CurveCubic): number {
  const distanceSquared = (t: number): number => {
    const p = segmentPointAt(cubic, t);
    const dx = p.x - point.x;
    const dy = p.y - point.y;
    return dx * dx + dy * dy;
  };
  let bestT = 0;
  let best = Infinity;
  for (let index = 0; index <= CUBIC_DISTANCE_SAMPLES; index += 1) {
    const t = index / CUBIC_DISTANCE_SAMPLES;
    const value = distanceSquared(t);
    if (value < best) {
      best = value;
      bestT = t;
    }
  }
  // Кривая может пройти близко к точке между пробами: уточняем интервал
  // шириной в два шага сетки вокруг лучшей пробы.
  const step = 1 / CUBIC_DISTANCE_SAMPLES;
  let a = Math.max(0, bestT - step);
  let b = Math.min(1, bestT + step);
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = distanceSquared(c);
  let fd = distanceSquared(d);
  for (let iteration = 0; iteration < 40; iteration += 1) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = distanceSquared(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = distanceSquared(d);
    }
  }
  best = Math.min(best, fc, fd, distanceSquared((a + b) / 2));
  return Math.sqrt(best);
}

/**
 * Минимальное расстояние от точки до петли, но не больше limit: сегменты,
 * чей bbox с запасом limit не накрывает точку, пропускаются. Нужно только для
 * проверки «точка не лежит вплотную к чужой границе».
 */
export function distanceToLoop(
  point: ScenePoint,
  segments: CurveSegment[],
  limit: number,
): number {
  let best = limit;
  for (const seg of segments) {
    const box = segmentBounds(seg);
    if (
      point.x < box.minX - limit ||
      point.x > box.maxX + limit ||
      point.y < box.minY - limit ||
      point.y > box.maxY + limit
    ) {
      continue;
    }
    let distance: number;
    if (seg.kind === 'L')
      distance = distancePointToSegment(point, seg.a, seg.b);
    else if (seg.kind === 'A') distance = distancePointToArc(point, seg);
    else distance = distancePointToCubic(point, seg);
    if (distance < best) best = distance;
  }
  return best;
}

/** Лежит ли bbox inner внутри bbox outer (допуск — на касание границ). */
export function boundsContain(outer: CurveBounds, inner: CurveBounds): boolean {
  const tolerance = CURVE_EPS.point;
  return (
    inner.minX >= outer.minX - tolerance &&
    inner.maxX <= outer.maxX + tolerance &&
    inner.minY >= outer.minY - tolerance &&
    inner.maxY <= outer.maxY + tolerance
  );
}

/**
 * Ориентация петли по глубине: чётная глубина — внешняя петля (интерьер
 * слева → отрицательная знаковая площадь), нечётная — дырка (положительная).
 * Входные петли по контракту уже ориентированы, но нормализация по глубине
 * дёшева и гарантирует инвариант компонент даже при перевёрнутой петле.
 */
export function orientLoop(
  segments: CurveSegment[],
  signedArea: number,
  depth: number,
): CurveSegment[] {
  if (signedArea === 0) return segments;
  const expectNegative = depth % 2 === 0;
  if (signedArea < 0 === expectNegative) return segments;
  return segments.slice().reverse().map(reverseSegment);
}
