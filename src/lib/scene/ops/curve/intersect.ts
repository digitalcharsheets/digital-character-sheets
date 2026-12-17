import type { ScenePoint } from '../../model';
import {
  closestParamOnCubic,
  cross,
  cubicControls,
  cubicPower,
  cubicRoots,
  DEDUPE_PARAM,
  dist,
  dot,
  EllipseLike,
  IntersectionKind,
  isEndpoint,
  isFinitePoint,
  lerpPoint,
  midPoint,
  projectOnLine,
  projectToEllipse,
  RawRecord,
  sub,
  TANGENT_DEPTH,
  toLocal,
  toLocalDir,
} from './intersect-base';
import {
  intersectArcArc,
  intersectArcCubic,
  intersectCubicCubic,
} from './intersect-curves';
import {
  arcParamOfAngle,
  segmentPointAt,
  type CurveArc,
  type CurveCubic,
  type CurveLine,
  type CurveSegment,
} from './segments';
import { clamp01, CURVE_EPS, CurveGeometryError } from './tolerances';

/**
 * ─── LANDMARK: CURVE INTERSECTIONS ────────────────────────────────────────
 * Пересечения мировых сегментов L/A/C: все пары типов, касания, перекрытия
 * и пересечения с бесконечной прямой. Публичный фасад модуля: здесь
 * аналитические пары (L×L, L×A, L×C), самопересечения, пересечения с прямой,
 * финальная проверка остатком и диспетчер; численные A×A/A×C/C×C и общая
 * математика вынесены в `intersect-curves.ts` и `intersect-base.ts`.
 *
 * Ядро чистое и детерминированное: только аналитика и фиксированные сетки
 * сэмплов, без случайных проб и времени. Каждая запись проходит проверку
 * остатком: точки на первом и втором сегменте обязаны сойтись в пределах
 * CURVE_EPS.onCurve. Запись, не прошедшая проверку, отбрасывается: «почти
 * пересечение» без подтверждения ломает разбиение и сборку петель сильнее,
 * чем пропущенный вырожденный узел.
 */

export interface SegmentIntersection {
  point: ScenePoint;
  /** Параметр на первом сегменте, [0,1]. */
  t1: number;
  /** Параметр на втором сегменте, [0,1]. */
  t2: number;
  kind: IntersectionKind;
}

export interface LineCrossing {
  point: ScenePoint;
  t: number;
  /** true — кривая реально переходит на другую сторону прямой (нечётная кратность). */
  crossing: boolean;
}

// ─── Финализация: сортировка, остаток, дедупликация ─────────────────────────

function swapRecords(records: RawRecord[]): RawRecord[] {
  return records.map((record) => ({
    t1: record.t2,
    t2: record.t1,
    kind: record.kind,
  }));
}

function finalizeIntersections(
  a: CurveSegment,
  b: CurveSegment,
  raw: RawRecord[],
): SegmentIntersection[] {
  const sorted = raw
    .map((record, index) => ({ ...record, index }))
    .sort((x, y) => x.t1 - y.t1 || x.t2 - y.t2 || x.index - y.index);
  // Приоритет вида пересечения при слиянии дубликатов: overlap важнее cross,
  // cross важнее touch (пересечение не должно теряться из-за касания).
  const kindPriority: Record<IntersectionKind, number> = {
    touch: 0,
    cross: 1,
    overlap: 2,
  };
  const out: SegmentIntersection[] = [];
  for (const record of sorted) {
    const t1 = clamp01(record.t1) + 0;
    const t2 = clamp01(record.t2) + 0;
    const p1 = segmentPointAt(a, t1);
    const p2 = segmentPointAt(b, t2);
    if (dist(p1, p2) > CURVE_EPS.onCurve) continue;
    const point = midPoint(p1, p2);
    let merged = false;
    for (const prev of out) {
      const samePoint = dist(prev.point, point) <= CURVE_EPS.point;
      const closeParams =
        Math.abs(prev.t1 - t1) <= DEDUPE_PARAM &&
        Math.abs(prev.t2 - t2) <= DEDUPE_PARAM;
      if (samePoint && closeParams) {
        if (kindPriority[record.kind] > kindPriority[prev.kind]) {
          prev.kind = record.kind;
        }
        merged = true;
        break;
      }
    }
    if (merged) continue;
    out.push({ point, t1, t2, kind: record.kind });
  }
  return out;
}

function finalizeCrossings(raw: LineCrossing[]): LineCrossing[] {
  const sorted = raw
    .map((hit, index) => ({ ...hit, index }))
    .sort((x, y) => x.t - y.t || x.index - y.index);
  const out: LineCrossing[] = [];
  for (const hit of sorted) {
    const t = clamp01(hit.t) + 0;
    const prev = out[out.length - 1];
    if (
      prev &&
      (Math.abs(prev.t - t) <= 1e-9 ||
        (dist(prev.point, hit.point) <= CURVE_EPS.onCurve &&
          Math.abs(prev.t - t) <= 1e-5))
    ) {
      prev.crossing = prev.crossing || hit.crossing;
      continue;
    }
    out.push({ t, point: hit.point, crossing: hit.crossing });
  }
  return out;
}

// ─── L×L ────────────────────────────────────────────────────────────────────

function intersectLineLine(a: CurveLine, b: CurveLine): RawRecord[] {
  const d1 = sub(a.b, a.a);
  const d2 = sub(b.b, b.a);
  const len1 = Math.hypot(d1.x, d1.y);
  const len2 = Math.hypot(d2.x, d2.y);
  if (len1 <= 1e-12 && len2 <= 1e-12) {
    return dist(a.a, b.a) <= CURVE_EPS.onCurve
      ? [{ t1: 0, t2: 0, kind: 'touch' }]
      : [];
  }
  if (len1 <= 1e-12) {
    const t2 = clamp01(dot(sub(a.a, b.a), d2) / (len2 * len2));
    return dist(a.a, segmentPointAt(b, t2)) <= CURVE_EPS.onCurve
      ? [{ t1: 0, t2, kind: 'touch' }]
      : [];
  }
  if (len2 <= 1e-12) {
    const t1 = clamp01(dot(sub(b.a, a.a), d1) / (len1 * len1));
    return dist(b.a, segmentPointAt(a, t1)) <= CURVE_EPS.onCurve
      ? [{ t1, t2: 0, kind: 'touch' }]
      : [];
  }
  const denom = cross(d1, d2);
  if (Math.abs(denom) <= CURVE_EPS.angle * len1 * len2) {
    // Параллельны: коллинеарность проверяем по обоим концам b.
    const off =
      Math.max(
        Math.abs(cross(d1, sub(b.a, a.a))),
        Math.abs(cross(d1, sub(b.b, a.a))),
      ) / len1;
    if (off > CURVE_EPS.onCurve) return [];
    const tB0 = dot(sub(b.a, a.a), d1) / (len1 * len1);
    const tB1 = dot(sub(b.b, a.a), d1) / (len1 * len1);
    const lo = Math.max(0, Math.min(tB0, tB1));
    const hi = Math.min(1, Math.max(tB0, tB1));
    if (lo > hi) {
      // Зазор в пределах допуска — касание концами, иначе пересечения нет.
      if ((lo - hi) * len1 > CURVE_EPS.onCurve) return [];
      const t1 = clamp01((lo + hi) / 2);
      const p = segmentPointAt(a, t1);
      const t2 = clamp01(dot(sub(p, b.a), d2) / (len2 * len2));
      return dist(p, segmentPointAt(b, t2)) <= CURVE_EPS.onCurve
        ? [{ t1, t2, kind: 'touch' }]
        : [];
    }
    if (hi - lo <= CURVE_EPS.param) {
      const t1 = clamp01((lo + hi) / 2);
      const p = segmentPointAt(a, t1);
      const t2 = clamp01(dot(sub(p, b.a), d2) / (len2 * len2));
      return dist(p, segmentPointAt(b, t2)) <= CURVE_EPS.onCurve
        ? [{ t1, t2, kind: 'touch' }]
        : [];
    }
    const out: RawRecord[] = [];
    for (const t1 of [lo, hi]) {
      const p = segmentPointAt(a, t1);
      const t2 = clamp01(dot(sub(p, b.a), d2) / (len2 * len2));
      if (dist(p, segmentPointAt(b, t2)) <= CURVE_EPS.onCurve) {
        out.push({ t1, t2, kind: 'overlap' });
      }
    }
    return out;
  }
  // Параметрический запас щедрый: реальный гейт — невязка после зажима.
  const t1Raw = cross(sub(b.a, a.a), d2) / denom;
  const t2Raw = cross(sub(b.a, a.a), d1) / denom;
  const limit = 1e-6;
  if (
    t1Raw < -limit ||
    t1Raw > 1 + limit ||
    t2Raw < -limit ||
    t2Raw > 1 + limit
  )
    return [];
  const t1 = clamp01(t1Raw);
  const t2 = clamp01(t2Raw);
  const p = segmentPointAt(a, t1);
  const q = segmentPointAt(b, t2);
  if (dist(p, q) > CURVE_EPS.onCurve) return [];
  const endpoint = isEndpoint(t1) || isEndpoint(t2);
  return [{ t1, t2, kind: endpoint ? 'touch' : 'cross' }];
}

// ─── L×A: прямая против эллипса ─────────────────────────────────────────────

interface EllipseRoot {
  t: number;
  tangent: boolean;
}

/**
 * Корни пересечения прямой p0→p1 (бесконечной) с эллипсом в параметре прямой.
 * В локальном нормированном кадре эллипса это квадратное уравнение
 * A·t² + B·t + C = 0. Касание определяется по геометрической глубине
 * ближайшей точки, а не по «≈0» дискриминанта: у большого эллипса ошибка
 * округления даёт пару корней, разнесённых на единицы 1e-5 клетки.
 */
function lineEllipseRoots(
  p0: ScenePoint,
  p1: ScenePoint,
  arc: EllipseLike,
): EllipseRoot[] {
  const d = sub(p1, p0);
  const l0 = toLocal(arc, p0);
  const ld = toLocalDir(arc, d);
  const u0 = l0.x / arc.rx;
  const v0 = l0.y / arc.ry;
  const ud = ld.x / arc.rx;
  const vd = ld.y / arc.ry;
  const A = ud * ud + vd * vd;
  if (A <= 1e-24) {
    return projectToEllipse(arc, p0).distance <= CURVE_EPS.onCurve
      ? [{ t: 0, tangent: true }]
      : [];
  }
  const B = 2 * (u0 * ud + v0 * vd);
  const C = u0 * u0 + v0 * v0 - 1;
  const tStar = -B / (2 * A);
  const fMin = C - (B * B) / (4 * A);
  const gap = projectToEllipse(arc, lerpPoint(p0, p1, tStar)).distance;
  if (fMin < 0) {
    // Прямая проходит внутри эллипса; глубина меньше TANGENT_DEPTH — почти касание.
    if (gap <= TANGENT_DEPTH) return [{ t: tStar, tangent: true }];
    const disc = Math.max(0, B * B - 4 * A * C);
    const root = Math.sqrt(disc);
    const q = -0.5 * (B + (B >= 0 ? root : -root));
    const ta = q / A;
    const tb = q !== 0 ? C / q : tStar;
    return [
      { t: Math.min(ta, tb), tangent: false },
      { t: Math.max(ta, tb), tangent: false },
    ];
  }
  // Прямая вне эллипса: касанием считаем только промах в пределах onCurve.
  return gap <= CURVE_EPS.onCurve ? [{ t: tStar, tangent: true }] : [];
}

/**
 * Общий каркас уточнения «прямая × эллипс»: чередуем проекцию точки прямой
 * на эллипс и точки эллипса на прямую. Для трансверсального корня одной
 * итерации достаточно; для касания снаружи процедура сходится к ближайшей
 * паре «прямая–эллипс», и остаток равен глубине промаха.
 */
function refineLineArc(
  line: CurveLine,
  arc: CurveArc,
  startT1: number,
): { t1: number; t2: number; residual: number } | null {
  let t1 = clamp01(startT1);
  let t2 = 0;
  for (let i = 0; i < 8; i += 1) {
    const p = segmentPointAt(line, t1);
    const projected = projectToEllipse(arc, p);
    const next = arcParamOfAngle(arc, projected.theta);
    if (next === null) return null;
    t2 = next;
    const q = segmentPointAt(arc, t2);
    t1 = clamp01(projectOnLine(line.a, line.b, q));
  }
  const p = segmentPointAt(line, t1);
  const q = segmentPointAt(arc, t2);
  return { t1, t2, residual: dist(p, q) };
}

function intersectLineArc(line: CurveLine, arc: CurveArc): RawRecord[] {
  const roots = lineEllipseRoots(line.a, line.b, arc);
  const out: RawRecord[] = [];
  for (const root of roots) {
    // Корень вне отрезка может зажаться к концу, если сам конец лежит на дуге
    // в пределах onCurve; поэтому даём запас и решаем по остатку.
    if (root.t < -1 || root.t > 2) continue;
    const refined = refineLineArc(line, arc, root.t);
    if (!refined || refined.residual > CURVE_EPS.onCurve) continue;
    const endpoint = isEndpoint(refined.t1) || isEndpoint(refined.t2);
    out.push({
      t1: refined.t1,
      t2: refined.t2,
      kind: root.tangent || endpoint ? 'touch' : 'cross',
    });
  }
  return out;
}

// ─── L×C: прямая против кубики ──────────────────────────────────────────────

function intersectLineCubic(line: CurveLine, cubic: CurveCubic): RawRecord[] {
  const d = sub(line.b, line.a);
  const dd = dot(d, d);
  const power = cubicPower(cubic);
  const coeffs = [
    cross(d, sub(power[0], line.a)),
    cross(d, power[1]),
    cross(d, power[2]),
    cross(d, power[3]),
  ];
  const roots = cubicRoots(coeffs, Math.hypot(d.x, d.y));
  const out: RawRecord[] = [];
  for (const root of roots) {
    let t2 = clamp01(root.t);
    let t1 = clamp01(dot(sub(segmentPointAt(cubic, t2), line.a), d) / dd);
    for (let i = 0; i < 6; i += 1) {
      const q = segmentPointAt(line, t1);
      t2 = closestParamOnCubic(cubic, q, t2);
      const p = segmentPointAt(cubic, t2);
      t1 = clamp01(dot(sub(p, line.a), d) / dd);
    }
    const p = segmentPointAt(cubic, t2);
    const q = segmentPointAt(line, t1);
    if (dist(p, q) > CURVE_EPS.onCurve) continue;
    const endpoint = isEndpoint(t1) || isEndpoint(t2);
    out.push({ t1, t2, kind: !root.odd || endpoint ? 'touch' : 'cross' });
  }
  return out;
}

// ─── Самопересечения кубики ─────────────────────────────────────────────────

/**
 * Петля кубики: P(t1)=P(t2), t1≠t2. Разность P(t1)−P(t2) делится на (t1−t2)
 * и даёт векторное уравнение D3(s²−p) + D2·s + D1 = 0, где s=t1+t2, p=t1·t2.
 * Исключая p через компоненты, получаем линейное s, затем p и квадратное
 * уравнение для t1,t2. Для не-кубик и вырожденных в прямую кубик — [].
 */
export function selfIntersections(seg: CurveSegment): number[] {
  if (seg.kind !== 'C') return [];
  const power = cubicPower(seg);
  const d1 = power[1];
  const d2 = power[2];
  const d3 = power[3];
  const aLen = Math.hypot(d3.x, d3.y);
  const bLen = Math.hypot(d2.x, d2.y);
  const cLen = Math.hypot(d1.x, d1.y);
  if (aLen <= 1e-12 || bLen <= 1e-12) return [];
  const det = cross(d3, d2);
  if (Math.abs(det) <= 1e-12 * aLen * bLen) {
    // D3 ∥ D2: решение возможно только при D1 ∥ D3 — это вырожденная прямая,
    // которая может лишь проходить по себе, но петли не образует.
    if (cLen > 1e-12 && Math.abs(cross(d3, d1)) > 1e-12 * aLen * cLen)
      return [];
    return [];
  }
  const s = -cross(d3, d1) / det;
  const p =
    Math.abs(d3.x) >= Math.abs(d3.y)
      ? s * s + (d2.x * s + d1.x) / d3.x
      : s * s + (d2.y * s + d1.y) / d3.y;
  const disc = s * s - 4 * p;
  if (!(disc > 0)) return [];
  const root = Math.sqrt(disc);
  const t1 = (s - root) / 2;
  const t2 = (s + root) / 2;
  if (!(t1 > CURVE_EPS.param && t2 < 1 - CURVE_EPS.param)) return [];
  if (
    dist(segmentPointAt(seg, t1), segmentPointAt(seg, t2)) > CURVE_EPS.onCurve
  )
    return [];
  return [t1, t2];
}

// ─── Пересечения с бесконечной прямой ───────────────────────────────────────

function crossLineWithLine(
  seg: CurveLine,
  lineA: ScenePoint,
  lineB: ScenePoint,
): LineCrossing[] {
  const dLine = sub(lineB, lineA);
  const lenLine = Math.hypot(dLine.x, dLine.y);
  if (!(lenLine > 0)) return [];
  const dSeg = sub(seg.b, seg.a);
  const lenSeg = Math.hypot(dSeg.x, dSeg.y);
  if (lenSeg <= 1e-12) return [];
  const denom = cross(dLine, dSeg);
  if (Math.abs(denom) <= CURVE_EPS.angle * lenLine * lenSeg) {
    // Коллинеарный отрезок не «пересекает» прямую в точке: отдаём его концы
    // с crossing=false. Луч вдоль ребра пометит направление грязным и
    // перевыберет его, а разбиению ножа нужны концы общего ребра.
    const off =
      Math.max(
        Math.abs(cross(dLine, sub(seg.a, lineA))),
        Math.abs(cross(dLine, sub(seg.b, lineA))),
      ) / lenLine;
    if (off <= CURVE_EPS.onCurve) {
      return [
        { t: 0, point: { ...seg.a }, crossing: false },
        { t: 1, point: { ...seg.b }, crossing: false },
      ];
    }
    return [];
  }
  const t = cross(dLine, sub(lineA, seg.a)) / denom;
  if (t < -1e-6 || t > 1 + 1e-6) return [];
  const tc = clamp01(t);
  const point = segmentPointAt(seg, tc);
  const lineDist = Math.abs(cross(dLine, sub(point, lineA))) / lenLine;
  if (lineDist > CURVE_EPS.onCurve) return [];
  return [{ t: tc, point, crossing: true }];
}

function crossArcWithLine(
  arc: CurveArc,
  lineA: ScenePoint,
  lineB: ScenePoint,
): LineCrossing[] {
  const d = sub(lineB, lineA);
  const dd = dot(d, d);
  if (!(dd > 0)) return [];
  const roots = lineEllipseRoots(lineA, lineB, arc);
  const out: LineCrossing[] = [];
  for (const root of roots) {
    let tLine = root.t;
    let tArc: number | null = null;
    for (let i = 0; i < 8; i += 1) {
      const p = lerpPoint(lineA, lineB, tLine);
      const projected = projectToEllipse(arc, p);
      tArc = arcParamOfAngle(arc, projected.theta);
      if (tArc === null) break;
      const q = segmentPointAt(arc, tArc);
      tLine = dot(sub(q, lineA), d) / dd;
    }
    if (tArc === null) continue;
    const p = lerpPoint(lineA, lineB, tLine);
    const q = segmentPointAt(arc, tArc);
    if (dist(p, q) > CURVE_EPS.onCurve) continue;
    out.push({
      t: clamp01(tArc),
      point: midPoint(p, q),
      crossing: !root.tangent,
    });
  }
  return finalizeCrossings(out);
}

function crossCubicWithLine(
  cubic: CurveCubic,
  lineA: ScenePoint,
  lineB: ScenePoint,
): LineCrossing[] {
  const d = sub(lineB, lineA);
  const len = Math.hypot(d.x, d.y);
  if (!(len > 0)) return [];
  const dd = len * len;
  // Кубика, целиком лежащая на прямой (в пределах onCurve): вырожденный случай,
  // отдаём концы с crossing=false по тем же причинам, что и для отрезка.
  const controls = cubicControls(cubic);
  if (
    controls.every(
      (p) => Math.abs(cross(d, sub(p, lineA))) / len <= CURVE_EPS.onCurve,
    )
  ) {
    return [
      { t: 0, point: { ...cubic.p0 }, crossing: false },
      { t: 1, point: { ...cubic.p3 }, crossing: false },
    ];
  }
  const power = cubicPower(cubic);
  const coeffs = [
    cross(d, sub(power[0], lineA)),
    cross(d, power[1]),
    cross(d, power[2]),
    cross(d, power[3]),
  ];
  const roots = cubicRoots(coeffs, len);
  const out: LineCrossing[] = [];
  for (const root of roots) {
    let t = clamp01(root.t);
    let tLine = dot(sub(segmentPointAt(cubic, t), lineA), d) / dd;
    for (let i = 0; i < 6; i += 1) {
      const q = lerpPoint(lineA, lineB, tLine);
      t = closestParamOnCubic(cubic, q, t);
      tLine = dot(sub(segmentPointAt(cubic, t), lineA), d) / dd;
    }
    const p = segmentPointAt(cubic, t);
    const q = lerpPoint(lineA, lineB, tLine);
    if (dist(p, q) > CURVE_EPS.onCurve) continue;
    out.push({ t, point: midPoint(p, q), crossing: root.odd });
  }
  return finalizeCrossings(out);
}

export function crossSegmentWithLine(
  seg: CurveSegment,
  lineA: ScenePoint,
  lineB: ScenePoint,
): LineCrossing[] {
  assertFiniteSegment(seg);
  assertFiniteLine(lineA, lineB);
  if (seg.kind === 'L') return crossLineWithLine(seg, lineA, lineB);
  if (seg.kind === 'A') return crossArcWithLine(seg, lineA, lineB);
  return crossCubicWithLine(seg, lineA, lineB);
}

export function intersectSegmentWithLine(
  seg: CurveSegment,
  lineA: ScenePoint,
  lineB: ScenePoint,
): { point: ScenePoint; t: number }[] {
  return crossSegmentWithLine(seg, lineA, lineB).map((hit) => ({
    point: hit.point,
    t: hit.t,
  }));
}

// ─── Входные проверки и диспетчер ───────────────────────────────────────────

function assertFiniteSegment(seg: CurveSegment): void {
  if (seg.kind === 'L') {
    if (!isFinitePoint(seg.a) || !isFinitePoint(seg.b)) {
      throw new CurveGeometryError('numeric', 'non-finite line segment');
    }
    return;
  }
  if (seg.kind === 'A') {
    const values = [
      seg.cx,
      seg.cy,
      seg.rx,
      seg.ry,
      seg.rotation,
      seg.start,
      seg.end,
    ];
    if (!values.every(Number.isFinite) || !(seg.rx > 0) || !(seg.ry > 0)) {
      throw new CurveGeometryError('numeric', 'invalid arc geometry');
    }
    return;
  }
  if (![seg.p0, seg.c1, seg.c2, seg.p3].every(isFinitePoint)) {
    throw new CurveGeometryError('numeric', 'non-finite cubic');
  }
}

function assertFiniteLine(lineA: ScenePoint, lineB: ScenePoint): void {
  if (!isFinitePoint(lineA) || !isFinitePoint(lineB)) {
    throw new CurveGeometryError('numeric', 'non-finite line');
  }
}

export function intersectSegments(
  a: CurveSegment,
  b: CurveSegment,
): SegmentIntersection[] {
  assertFiniteSegment(a);
  assertFiniteSegment(b);
  let raw: RawRecord[] = [];
  if (a.kind === 'L' && b.kind === 'L') raw = intersectLineLine(a, b);
  else if (a.kind === 'L' && b.kind === 'A') raw = intersectLineArc(a, b);
  else if (a.kind === 'A' && b.kind === 'L')
    raw = swapRecords(intersectLineArc(b, a));
  else if (a.kind === 'L' && b.kind === 'C') raw = intersectLineCubic(a, b);
  else if (a.kind === 'C' && b.kind === 'L')
    raw = swapRecords(intersectLineCubic(b, a));
  else if (a.kind === 'A' && b.kind === 'A') raw = intersectArcArc(a, b);
  else if (a.kind === 'A' && b.kind === 'C') raw = intersectArcCubic(a, b);
  else if (a.kind === 'C' && b.kind === 'A')
    raw = swapRecords(intersectArcCubic(b, a));
  else if (a.kind === 'C' && b.kind === 'C') raw = intersectCubicCubic(a, b);
  return finalizeIntersections(a, b, raw);
}
