import type { ScenePoint } from '../../model';
import {
  CURVE_EPS,
  segmentStart,
  splitSegmentAt,
  type CurveCubic,
  type CurveSegment,
} from '../curve';

/**
 * ─── LANDMARK: CSG CUBIC MERGE ────────────────────────────────────────────
 * Точное слияние соседних C-сегментов петли и канонический старт петли.
 * S0 режет кубики в пересечениях и узлах классификации, поэтому один
 * исходный C в результате может лежать несколькими кусками; без слияния
 * путь получает лишние сегменты и раньше упирается в лимит 256. Обратная
 * задача de Casteljau восстанавливает исходный кубик и параметр разреза t,
 * но принимает его, только если прямой split даёт оба исходных сегмента в
 * допуске: рефит и усреднение контрольных запрещены, форма результата
 * обязана совпасть с формой операндов.
 *
 * L/A здесь не сливаются: коллинеарные L и дуги одного эллипса приходят из
 * S0 уже объединёнными, а маппинг переносит их как есть. Модуль внутренний —
 * снаружи импортируют `mapping-geometry.ts` (и тесты слияния).
 */

/** Сетка сцены в объёме, нужном для запаса контрольных точек C. */
type MergeGrid = { cols: number; rows: number };

/**
 * Допуск обратного чтения C: все восемь контрольных точек (четыре у каждого
 * сегмента) обязаны совпасть с прямым делением восстановленного кубика.
 * Точность double на клетках сцены ~1e-15, поэтому 1e-7 пропускает только
 * реальное воспроизведение, а не «похожий» кубик.
 */
const MERGE_CONTROL_TOL = 1e-7;

/**
 * Порог вырожденности коэффициентов квадратного уравнения после нормировки
 * на максимум: меньше — считаем коэффициент нулевым (прямая/дуга вместо
 * квадратики), иначе деление на почти нулевой старший коэффициент даёт
 * ложные корни.
 */
const MERGE_COEFFICIENT_EPS = 1e-12;

/** Одинаковые корни из двух координат не проверяем дважды. */
const MERGE_ROOT_EPS = 1e-12;

function pointDistance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointIsFinite(point: ScenePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * Циклический поворот к лексикографически минимальной вершине (min по x,
 * затем y): ориентация, порядок и типы не меняются. Нужен, чтобы результат
 * не зависел от порядка операндов и старта сборки петли в S0.
 */
export function rotateToMinVertex<T>(
  items: readonly T[],
  vertexAt: (item: T) => ScenePoint,
): T[] {
  let bestIndex = 0;
  let best = vertexAt(items[0]);
  for (let index = 1; index < items.length; index += 1) {
    const point = vertexAt(items[index]);
    if (point.x < best.x || (point.x === best.x && point.y < best.y)) {
      bestIndex = index;
      best = point;
    }
  }
  if (bestIndex === 0) return [...items];
  return [...items.slice(bestIndex), ...items.slice(0, bestIndex)];
}

export function rotateLoopToMinVertex(
  segments: readonly CurveSegment[],
): CurveSegment[] {
  return rotateToMinVertex(segments, segmentStart);
}

/**
 * Запас контрольных точек C — тот же, что у strict-валидатора
 * (`curveControlMargin`): `2 × max(cols, rows)` по каждой оси. Слияние и
 * сборка path проверяют один и тот же предел, иначе маппинг мог бы выдать
 * кубик, который парсер отвергнет.
 */
export function cubicControlsInMargin(
  cubic: CurveCubic,
  grid: MergeGrid,
): boolean {
  const margin = 2 * Math.max(grid.cols, grid.rows);
  return [cubic.c1, cubic.c2].every(
    (control) =>
      control.x >= -margin &&
      control.x <= grid.cols + margin &&
      control.y >= -margin &&
      control.y <= grid.rows + margin,
  );
}

/**
 * Корни `a·t² + b·t + c = 0` без отбора по (0,1): отбор и проверка split —
 * на вызывающей стороне. Устойчивая формула нужна, потому что малый корень
 * при больших |b| иначе теряет точность, а вместе с ним и параметр разреза.
 */
function quadraticRoots(a: number, b: number, c: number): number[] {
  const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (!(scale > 0) || !Number.isFinite(scale)) return [];
  const na = a / scale;
  const nb = b / scale;
  const nc = c / scale;
  if (Math.abs(na) <= MERGE_COEFFICIENT_EPS) {
    if (Math.abs(nb) <= MERGE_COEFFICIENT_EPS) return [];
    return [-nc / nb];
  }
  const discriminant = nb * nb - 4 * na * nc;
  if (discriminant < -MERGE_COEFFICIENT_EPS) return [];
  const root = Math.sqrt(Math.max(0, discriminant));
  const q = -0.5 * (nb + (nb >= 0 ? root : -root));
  if (q === 0) return [0];
  return [q / na, nc / q];
}

/**
 * Параметры разреза, при которых два соседних кубика могли бы быть
 * половинами одного: уравнение выводится из равенства общей точки Q1,
 * восстановленной слева (через Q0, R0) и справа (через R1, Q2). Векторное
 * равенство решаем по обеим осям: у вертикальной или горизонтальной
 * кубики одна из координат вырождается в тождество, и вторая даёт t.
 */
function candidateParams(left: CurveCubic, right: CurveCubic): number[] {
  const candidates: number[] = [];
  for (const axis of ['x', 'y'] as const) {
    const q0 = left.c1[axis];
    const r0 = left.c2[axis];
    const r1 = right.c1[axis];
    const q2 = right.c2[axis];
    const roots = quadraticRoots(q2 - q0, 2 * q0 - r0 - r1, r0 - q0);
    for (const t of roots) {
      if (Number.isFinite(t) && t > 0 && t < 1) candidates.push(t);
    }
  }
  candidates.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const t of candidates) {
    const last = unique[unique.length - 1];
    if (last === undefined || t - last > MERGE_ROOT_EPS) unique.push(t);
  }
  return unique;
}

function cubicMatches(actual: CurveCubic, expected: CurveCubic): boolean {
  return (
    pointDistance(actual.p0, expected.p0) <= MERGE_CONTROL_TOL &&
    pointDistance(actual.c1, expected.c1) <= MERGE_CONTROL_TOL &&
    pointDistance(actual.c2, expected.c2) <= MERGE_CONTROL_TOL &&
    pointDistance(actual.p3, expected.p3) <= MERGE_CONTROL_TOL
  );
}

/**
 * Восстановить исходный кубик по половинам и t: P1 из Q0 = (1−t)P0 + tP1,
 * P2 из Q2 = (1−t)P2 + tP3. Кандидат принимается только после обратной
 * проверки: `splitSegmentAt` в том же t обязан дать ровно A и B. Контрольные
 * merged — конечные и в запасе сетки, иначе маппинг не имеет права их
 * выдать (а без запаса слияние выкинуло бы кривую, которую парсер отвергнет).
 */
function restoreCubic(
  left: CurveCubic,
  right: CurveCubic,
  t: number,
  grid: MergeGrid,
): CurveCubic | null {
  const rest = 1 - t;
  const c1: ScenePoint = {
    x: (left.c1.x - rest * left.p0.x) / t,
    y: (left.c1.y - rest * left.p0.y) / t,
  };
  const c2: ScenePoint = {
    x: (right.c2.x - t * right.p3.x) / rest,
    y: (right.c2.y - t * right.p3.y) / rest,
  };
  if (!pointIsFinite(c1) || !pointIsFinite(c2)) return null;
  const merged: CurveCubic = {
    kind: 'C',
    p0: { ...left.p0 },
    c1,
    c2,
    p3: { ...right.p3 },
  };
  if (!cubicControlsInMargin(merged, grid)) return null;
  const [first, second] = splitSegmentAt(merged, t);
  if (first.kind !== 'C' || second.kind !== 'C') return null;
  if (!cubicMatches(first, left) || !cubicMatches(second, right)) return null;
  return merged;
}

/**
 * Слить пару соседних кубиков, только если это точное деление одного
 * кубика. Стык проверяется по `CURVE_EPS.point` (как замкнутость петли),
 * корни — по одному в порядке возрастания; первый, прошедший обратную
 * проверку, и есть разрез.
 */
function mergeCubicPair(
  left: CurveCubic,
  right: CurveCubic,
  grid: MergeGrid,
): CurveCubic | null {
  if (pointDistance(left.p3, right.p0) > CURVE_EPS.point) return null;
  for (const t of candidateParams(left, right)) {
    const merged = restoreCubic(left, right, t, grid);
    if (merged) return merged;
  }
  return null;
}

/**
 * Слить все точные соседние C-пары петли, включая циклическую last→first.
 * Каждое успешное слияние уменьшает число сегментов на один, поэтому цикл
 * конечен без счётчика; порядок прохода детерминирован — слева направо,
 * затем замыкающая пара. После циклического слияния merged встаёт в начало
 * порядка: он начинается там, где начинался последний сегмент, и
 * заканчивается там, где заканчивался первый, — так кольцо остаётся
 * замкнутым без разрыва на стыке.
 */
export function mergeCubicLoop(
  segments: readonly CurveSegment[],
  grid: MergeGrid,
): CurveSegment[] {
  let list = [...segments];
  let merged = true;
  while (merged && list.length >= 2) {
    merged = false;
    for (let index = 0; index + 1 < list.length; index += 1) {
      const left = list[index];
      const right = list[index + 1];
      if (left.kind !== 'C' || right.kind !== 'C') continue;
      const cubic = mergeCubicPair(left, right, grid);
      if (!cubic) continue;
      list.splice(index, 2, cubic);
      merged = true;
      break;
    }
    if (merged) continue;
    const last = list[list.length - 1];
    const first = list[0];
    if (last.kind !== 'C' || first.kind !== 'C') continue;
    const cubic = mergeCubicPair(last, first, grid);
    if (!cubic) continue;
    list = [cubic, ...list.slice(1, list.length - 1)];
    merged = true;
  }
  return list;
}
