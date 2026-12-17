import type { ScenePoint } from '../../model';
import {
  arcPointAtAngle,
  arcSweep,
  segmentLength,
  type CurveArc,
  type CurveContour,
  type CurveCubic,
  type CurveLoop,
  type CurveSegment,
} from './segments';
import { splitCubicAt, splitSegmentAt } from './split';
import { clamp01, CURVE_EPS } from './tolerances';

/**
 * ─── LANDMARK: CURVE FLATTEN ──────────────────────────────────────────────
 * Уплотнение L/A/C в ломаную с контролем стрелки, длина участка и обратная
 * инверсия параметра по длине. Нужно там, где движок явно просит полигоны
 * (Window по C-заливке, диорама, hit-test, оракул площадей) и для Window.
 * Ядро разбиения и пересечений остаётся строгим: flatten — отдельный слой,
 * который не подменяет сегменты.
 *
 * Детерминизм: никаких случайных сэмплов и времени; число точек зависит
 * только от геометрии и допуска.
 */

/** Потолок числа звеньев дуги: при r до 480 и tol=1e-4 полный круг — ~4900. */
const MAX_ARC_STEPS = 8192;
/** Потолок числа звеньев кубики на случай патологической кривизны. */
const MAX_CUBIC_STEPS = 8192;
/** Потолок глубины рекурсии деления кубики пополам (2^16 ветвей максимум). */
const MAX_CUBIC_DEPTH = 16;
/**
 * Запас 1% к шагу дуги: теоретическая оценка стрелки rMax·Δθ²/8 точна лишь
 * в пределе, а тесты и классификация границ ждут строгого «≤ tolerance»
 * даже на вытянутых эллипсах и при округлении.
 */
const ARC_STEP_SAFETY = 0.99;

function normalizeTolerance(tolerance: number): number {
  if (!Number.isFinite(tolerance) || tolerance <= 0) return CURVE_EPS.flatten;
  return tolerance;
}

// ─── Уплотнение ─────────────────────────────────────────────────────────────

/**
 * Дуга уплотняется равномерно по углу. Для P(θ) = C + R·(rx·cosθ, ry·sinθ)
 * вторая производная по модулю не больше rMax = max(rx, ry), поэтому
 * отклонение хорды от кривой на шаге Δθ не больше rMax·Δθ²/8; шаг
 * Δθ = 2·sqrt(2·tol/rMax) даёт стрелку ≤ tol. Концы берутся точными
 * значениями дуги, чтобы стыки соседних сегментов не разъезжались.
 */
function flattenArc(arc: CurveArc, tolerance: number): ScenePoint[] {
  const start = arcPointAtAngle(arc, arc.start);
  const end = arcPointAtAngle(arc, arc.end);
  const sweep = arcSweep(arc);
  const magnitude = Math.abs(sweep);
  const rMax = Math.max(arc.rx, arc.ry);
  if (
    !Number.isFinite(magnitude) ||
    !(rMax > 0) ||
    magnitude <= CURVE_EPS.length
  ) {
    return [start, end];
  }
  const step = 2 * Math.sqrt((2 * ARC_STEP_SAFETY * tolerance) / rMax);
  const estimated = Math.ceil(magnitude / step);
  const steps = Number.isFinite(estimated)
    ? Math.min(Math.max(1, estimated), MAX_ARC_STEPS)
    : MAX_ARC_STEPS;
  const points: ScenePoint[] = [start];
  for (let index = 1; index < steps; index += 1) {
    points.push(arcPointAtAngle(arc, arc.start + (sweep * index) / steps));
  }
  points.push(end);
  return points;
}

function distanceToSegmentSquared(
  p: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  const raw = lengthSq > 0 ? (apx * abx + apy * aby) / lengthSq : 0;
  const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  return dx * dx + dy * dy;
}

/**
 * Кубика «плоская», если оба контрольных пункта лежат не дальше tolerance от
 * хорды-отрезка p0–p3. Кривая лежит в выпуклой оболочке контрольных точек,
 * а расстояние до выпуклого множества (хорды) — выпуклая функция, поэтому
 * вся кривая уходит от хорды не дальше tolerance. Проверка именно до
 * отрезка, а не до прямой, отсекает петли и возвраты: там контрольные точки
 * уходят за концы хорды при нулевой стрелке относительно прямой, и без
 * этого кубика «схлопнулась» бы в хорду.
 */
function isCubicFlat(cubic: CurveCubic, toleranceSq: number): boolean {
  return (
    distanceToSegmentSquared(cubic.c1, cubic.p0, cubic.p3) <= toleranceSq &&
    distanceToSegmentSquared(cubic.c2, cubic.p0, cubic.p3) <= toleranceSq
  );
}

function flattenCubic(cubic: CurveCubic, tolerance: number): ScenePoint[] {
  const points: ScenePoint[] = [{ ...cubic.p0 }];
  const toleranceSq = tolerance * tolerance;
  // Бюджет с запасом на «висящие» правые ветви по пути рекурсии: когда он
  // исчерпан, каждая такая ветвь ещё раз выдаст хорду, и суммарное число
  // звеньев не превысит MAX_CUBIC_STEPS, а точек — MAX_CUBIC_STEPS + 1.
  let budget = MAX_CUBIC_STEPS - MAX_CUBIC_DEPTH;
  const visit = (part: CurveCubic, depth: number): void => {
    // Глубина и бюджет страхуют от кубик с бесконечно дробящейся кривизной:
    // лучше остановиться на хорде, чем получить тысячи точек или рекурсию.
    if (
      depth >= MAX_CUBIC_DEPTH ||
      budget <= 0 ||
      isCubicFlat(part, toleranceSq)
    ) {
      budget -= 1;
      points.push({ ...part.p3 });
      return;
    }
    const [left, right] = splitCubicAt(part, 0.5);
    visit(left, depth + 1);
    visit(right, depth + 1);
  };
  visit(cubic, 0);
  // Последняя точка — точный конец исходной кубики: у правых потомков он
  // совпадает, но копия из исходника исключает накопление округления.
  points[points.length - 1] = { ...cubic.p3 };
  return points;
}

/**
 * Ломаная сегмента: [start ... end]. L — без уплотнения; A — равномерно по
 * углу; C — рекурсивно de Casteljau по плоскостности. Для вырожденной дуги
 * или нулевого сегмента возвращаются обе концевые точки (они совпадают),
 * чтобы контракт «[start ... end]» выполнялся всегда.
 */
export function flattenSegment(
  seg: CurveSegment,
  tolerance: number = CURVE_EPS.flatten,
): ScenePoint[] {
  const tol = normalizeTolerance(tolerance);
  if (seg.kind === 'L') return [{ ...seg.a }, { ...seg.b }];
  if (seg.kind === 'A') return flattenArc(seg, tol);
  return flattenCubic(seg, tol);
}

function flattenChain(
  segments: CurveSegment[],
  tolerance: number,
  closed: boolean,
): ScenePoint[] {
  const points: ScenePoint[] = [];
  const append = (p: ScenePoint): void => {
    const previous = points[points.length - 1];
    // Нулевые сегменты и почти совпавшие стыки не должны плодить дубли:
    // иначе кольцо получает повторяющиеся вершины, а площадь и hit-test —
    // лишние рёбра нулевой длины.
    if (
      previous &&
      Math.hypot(p.x - previous.x, p.y - previous.y) <= CURVE_EPS.point
    ) {
      return;
    }
    points.push(p);
  };
  for (const seg of segments) {
    const sampled = flattenSegment(seg, tolerance);
    // Стык сегментов общий по инварианту: первая точка каждого следующего
    // сегмента дублирует последнюю точку предыдущего, поэтому её пропускаем.
    const from = points.length === 0 ? 0 : 1;
    for (let index = from; index < sampled.length; index += 1) {
      append(sampled[index]);
    }
  }
  if (closed) {
    const first = points[0];
    const last = points[points.length - 1];
    // Замкнутый контур/петля: последняя точка совпадает с первой, но в
    // кольце её быть не должно — иначе первая вершина повторяется и
    // замыкающее ребро становится нулевым.
    if (
      points.length > 1 &&
      Math.hypot(last.x - first.x, last.y - first.y) <= CURVE_EPS.point
    ) {
      points.pop();
    }
  }
  return points;
}

/**
 * Замкнутый контур — кольцо без повторения первой точки (замыкающее ребро
 * подразумевается от последней точки к первой); открытый — [start ... end].
 */
export function flattenContour(
  contour: CurveContour,
  tolerance: number = CURVE_EPS.flatten,
): ScenePoint[] {
  return flattenChain(
    contour.segments,
    normalizeTolerance(tolerance),
    contour.closed,
  );
}

/** Петля всегда замкнута: кольцо без повторения первой точки. */
export function flattenLoop(
  loop: CurveLoop,
  tolerance: number = CURVE_EPS.flatten,
): ScenePoint[] {
  return flattenChain(loop.segments, normalizeTolerance(tolerance), true);
}

// ─── Длина участка и инверсия по длине ──────────────────────────────────────

/**
 * Длина участка [0,t] (t зажимается в [0,1]); для линии — аналитически
 * (L·t), для дуги и кубики — длина усечённого сегмента тем же адаптивным
 * интегралом, что и полная длина, поэтому сумма частей согласована с целым.
 */
export function segmentPartialLength(seg: CurveSegment, t: number): number {
  const u = Number.isFinite(t) ? clamp01(t) : 0;
  if (seg.kind === 'L') {
    return Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) * u;
  }
  if (u <= 0) return 0;
  if (u >= 1) return segmentLength(seg);
  const [head] = splitSegmentAt(seg, u);
  return segmentLength(head);
}

/**
 * Параметр t, на котором длина от начала равна distance (0…length), с
 * зажимом distance в [0,length]. Для линии — аналитически; для дуги и
 * кубики — бисекция по монотонной длине участка (скорость неотрицательна),
 * до ширины параметра 1e-12, что даёт точность по длине заметно лучше 1e-9.
 * Нулевой сегмент возвращает 0: любая точка на нём имеет длину 0.
 */
export function segmentParamAtLength(
  seg: CurveSegment,
  distance: number,
): number {
  const total = segmentLength(seg);
  if (total <= CURVE_EPS.length) return 0;
  if (!(distance > 0)) return 0;
  if (distance >= total) return 1;
  if (seg.kind === 'L') return clamp01(distance / total);
  let low = 0;
  let high = 1;
  for (let index = 0; index < 64 && high - low > 1e-12; index += 1) {
    const mid = (low + high) / 2;
    if (segmentPartialLength(seg, mid) < distance) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
