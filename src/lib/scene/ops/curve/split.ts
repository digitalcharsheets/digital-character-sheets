import type { ScenePoint } from '../../model';
import { intersectSegmentWithLine } from './intersect';
import {
  arcSweep,
  segmentLength,
  segmentPointAt,
  type CurveCubic,
  type CurveSegment,
} from './segments';
import { clamp01, CURVE_EPS } from './tolerances';

/**
 * ─── LANDMARK: CURVE SPLIT ────────────────────────────────────────────────
 * Разбиение сегментов L/A/C без уплотнения и снапа: линия — по параметру,
 * дуга — по углу (остаётся дугой на том же эллипсе с тем же знаком sweep),
 * кубика — de Casteljau (остаётся кубикой). Это нужно классификации границ
 * и ножу: после разбиения кусок обязан быть той же кривой, иначе площадь,
 * касательные и слияние соседних кусков теряют точность.
 *
 * Параметр t всюду в [0,1]; для дуги это доля sweep, а не угол.
 */

function cloneSegment(seg: CurveSegment): CurveSegment {
  if (seg.kind === 'L') {
    return { kind: 'L', a: { ...seg.a }, b: { ...seg.b } };
  }
  if (seg.kind === 'A') return { ...seg };
  return {
    kind: 'C',
    p0: { ...seg.p0 },
    c1: { ...seg.c1 },
    c2: { ...seg.c2 },
    p3: { ...seg.p3 },
  };
}

function lerpPoint(from: ScenePoint, to: ScenePoint, t: number): ScenePoint {
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
  };
}

/**
 * Делит кубику de Casteljau в точке t: левая часть — [0,t], правая — [t,1].
 * Экспортируется для flatten: рекурсивное уплотнение кубики делит её
 * пополам тем же алгоритмом, поэтому точки уплотнения лежат ровно на
 * исходной кривой. В публичный фасад (`index.ts`) не входит.
 */
export function splitCubicAt(
  cubic: CurveCubic,
  t: number,
): [CurveCubic, CurveCubic] {
  const u = Number.isFinite(t) ? clamp01(t) : 0;
  const p01 = lerpPoint(cubic.p0, cubic.c1, u);
  const p12 = lerpPoint(cubic.c1, cubic.c2, u);
  const p23 = lerpPoint(cubic.c2, cubic.p3, u);
  const p012 = lerpPoint(p01, p12, u);
  const p123 = lerpPoint(p12, p23, u);
  const mid = lerpPoint(p012, p123, u);
  return [
    { kind: 'C', p0: { ...cubic.p0 }, c1: p01, c2: p012, p3: mid },
    { kind: 'C', p0: { ...mid }, c1: p123, c2: p23, p3: { ...cubic.p3 } },
  ];
}

/** Кубика на участке [t0,t1] исходного параметра. */
function subCubic(cubic: CurveCubic, t0: number, t1: number): CurveCubic {
  if (t0 <= 0 && t1 >= 1) {
    return {
      kind: 'C',
      p0: { ...cubic.p0 },
      c1: { ...cubic.c1 },
      c2: { ...cubic.c2 },
      p3: { ...cubic.p3 },
    };
  }
  if (t0 <= 0) return splitCubicAt(cubic, t1)[0];
  if (t1 >= 1) return splitCubicAt(cubic, t0)[1];
  // Сначала отрезаем хвост после t1, затем внутри оставшегося [0,t1] отрезаем
  // начало до t0: локальный параметр второго деления равен t0/t1.
  const [head] = splitCubicAt(cubic, t1);
  return splitCubicAt(head, t0 / t1)[1];
}

function subSegment(seg: CurveSegment, t0: number, t1: number): CurveSegment {
  if (t0 <= 0 && t1 >= 1) return cloneSegment(seg);
  if (seg.kind === 'L') {
    return {
      kind: 'L',
      a: segmentPointAt(seg, t0),
      b: segmentPointAt(seg, t1),
    };
  }
  if (seg.kind === 'A') {
    const sweep = arcSweep(seg);
    return {
      ...seg,
      start: seg.start + sweep * t0,
      end: seg.start + sweep * t1,
    };
  }
  return subCubic(seg, t0, t1);
}

/**
 * Делит сегмент на два в параметре t (с зажимом в [0,1]). Тип сохраняется:
 * L→L, A→A на том же эллипсе с тем же знаком sweep, C→C. При t=0 или t=1
 * один из кусков вырождается в точку — `splitSegmentAtParams` такие куски
 * отбрасывает, а прямой вызов сохраняет структурный тип ради вызывающих,
 * которым нужны обе половины.
 */
export function splitSegmentAt(
  seg: CurveSegment,
  t: number,
): [CurveSegment, CurveSegment] {
  const u = Number.isFinite(t) ? clamp01(t) : 0;
  if (seg.kind === 'L') {
    const cut = segmentPointAt(seg, u);
    return [
      { kind: 'L', a: { ...seg.a }, b: { ...cut } },
      { kind: 'L', a: { ...cut }, b: { ...seg.b } },
    ];
  }
  if (seg.kind === 'A') {
    const cutAngle = seg.start + arcSweep(seg) * u;
    return [
      { ...seg, start: seg.start, end: cutAngle },
      { ...seg, start: cutAngle, end: seg.end },
    ];
  }
  return splitCubicAt(seg, u);
}

/**
 * Режет сегмент в наборе внутренних параметров. Параметры сортируются,
 * дубликаты в пределах `CURVE_EPS.param` и концы [0,1] отбрасываются;
 * куски нулевой длины (вырожденный исходный сегмент или почти совпавшие
 * параметры на кубике с нулевой скоростью) не возвращаются. Результат
 * покрывает сегмент слева направо без пропусков и наложений.
 */
export function splitSegmentAtParams(
  seg: CurveSegment,
  params: number[],
): CurveSegment[] {
  const interior: number[] = [];
  for (const raw of params) {
    if (!Number.isFinite(raw)) continue;
    // Концы уже границы сегмента; почти нулевой отступ дал бы кусок, который
    // всё равно отбрасывается ниже, поэтому сразу отсекаем его.
    if (raw <= CURVE_EPS.param || raw >= 1 - CURVE_EPS.param) continue;
    interior.push(raw);
  }
  interior.sort((a, b) => a - b);
  const cuts: number[] = [];
  for (const t of interior) {
    const last = cuts[cuts.length - 1];
    if (last === undefined || t - last > CURVE_EPS.param) cuts.push(t);
  }
  const knots = [0, ...cuts, 1];
  const parts: CurveSegment[] = [];
  for (let index = 0; index + 1 < knots.length; index += 1) {
    const part = subSegment(seg, knots[index], knots[index + 1]);
    if (segmentLength(part) > CURVE_EPS.length) parts.push(part);
  }
  return parts;
}

/**
 * Режет сегмент бесконечной прямой lineA–lineB: параметры пересечений даёт
 * `intersectSegmentWithLine` (включая касания — для разбиения границы
 * касательная точка тоже узел), сортировку и отбрасывание концов/нулевых
 * кусков делает `splitSegmentAtParams`. Вырожденная прямая (нулевое
 * направление) не режет: сегмент возвращается целым (или пустым, если он
 * сам нулевой длины).
 */
export function splitSegmentByLine(
  seg: CurveSegment,
  lineA: ScenePoint,
  lineB: ScenePoint,
): CurveSegment[] {
  const length = Math.hypot(lineB.x - lineA.x, lineB.y - lineA.y);
  // Тот же порог вырожденности, что у `splitPiecesByLine` в boundary.ts:
  // иначе нож и разбиение границы расходились бы на почти нулевой прямой.
  if (!(length > CURVE_EPS.length)) return splitSegmentAtParams(seg, []);
  const crossings = intersectSegmentWithLine(seg, lineA, lineB);
  return splitSegmentAtParams(
    seg,
    crossings.map((crossing) => crossing.t),
  );
}
