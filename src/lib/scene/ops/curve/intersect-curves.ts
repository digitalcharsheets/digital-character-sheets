/**
 * ─── LANDMARK: CURVE INTERSECTIONS (A×A, A×C, C×C) ─────────────────────────
 * Численные пары пересечений: дуга×дуга, дуга×кубика, кубика×кубика.
 * Здесь же перекрытия дуг на общем эллипсе и касания через критические точки
 * и стационарность расстояния. Публичный фасад и остальные пары — в
 * `intersect.ts`; модуль внутренний.
 */

import type { ScenePoint } from '../../model';
import {
  arcValue,
  bisectRoot,
  closestParamOnCubic,
  closestSegmentParams,
  cross,
  CUBIC_CHORD_TOL,
  CUBIC_FLATNESS_TOL,
  CUBIC_MAX_DEPTH,
  CUBIC_NODE_BUDGET,
  CUBIC_TANGENT_SIN,
  cubicControls,
  cubicFlatness,
  cubicPower,
  dist,
  IntersectionKind,
  isEndpoint,
  lerpPoint,
  oddRootsIn01,
  polyDeriv,
  polygonsSeparated,
  projectToEllipse,
  RawRecord,
  refineCubicPair,
  sameCubic,
  splitCubic,
  TANGENT_DEPTH,
  toLocal,
  toLocalDir,
  TWO_PI,
  uniqueSorted,
} from './intersect-base';
import {
  arcParamOfAngle,
  arcPointAtAngle,
  arcsShareEllipse,
  arcSweep,
  canonicalizeArc,
  segmentPointAt,
  segmentUnitTangent,
  type CurveArc,
  type CurveCubic,
} from './segments';
import { clamp01, CURVE_EPS, CurveGeometryError } from './tolerances';

// ─── A×A ────────────────────────────────────────────────────────────────────

/**
 * Перекрытие дуг на одном эллипсе. Границы перекрытия на окружности — это
 * только концы дуг, лежащие внутри другой дуги; такой способ не порождает
 * ложных «концов» на шве полного оборота и одинаково работает для
 * обращённых и повёрнутых дуг после canonicalizeArc.
 */
function arcArcOverlap(a: CurveArc, b: CurveArc): RawRecord[] {
  const ca = canonicalizeArc(a);
  const cb = canonicalizeArc(b);
  const caArc: CurveArc = { kind: 'A', ...ca };
  const cbArc: CurveArc = { kind: 'A', ...cb };
  const sweepA = ca.end - ca.start;
  const sweepB = cb.end - cb.start;
  const fullA = Math.abs(sweepA) >= TWO_PI - CURVE_EPS.angle;
  const fullB = Math.abs(sweepB) >= TWO_PI - CURVE_EPS.angle;
  const events: { t1: number; t2: number }[] = [];
  const pushEvent = (t1: number, t2: number) => {
    events.push({ t1: clamp01(t1), t2: clamp01(t2) });
  };
  if (fullA && fullB) {
    const t2 = arcParamOfAngle(cbArc, ca.start);
    if (t2 !== null) pushEvent(0, t2);
  } else {
    if (!fullA) {
      for (const t1 of [0, 1]) {
        const t2 = arcParamOfAngle(cbArc, ca.start + sweepA * t1);
        if (t2 !== null) pushEvent(t1, t2);
      }
    }
    if (!fullB) {
      for (const t2 of [0, 1]) {
        const t1 = arcParamOfAngle(caArc, cb.start + sweepB * t2);
        if (t1 !== null) pushEvent(t1, t2);
      }
    }
  }
  const unique: { t1: number; t2: number; point: ScenePoint }[] = [];
  for (const event of events) {
    const point = segmentPointAt(a, event.t1);
    if (unique.some((item) => dist(item.point, point) <= CURVE_EPS.point))
      continue;
    unique.push({ ...event, point });
  }
  if (unique.length === 0) return [];
  let kind: IntersectionKind = 'overlap';
  if (unique.length === 1) {
    kind = fullA && fullB ? 'overlap' : 'touch';
  } else if (unique.length === 2) {
    // Две общие точки — это либо концы положительного перекрытия, либо два
    // касания (две дополнительные полуокружности). Смотрим середину дуги
    // между концами: если она не лежит на второй дуге, перекрытия нет.
    const midT1 = (unique[0].t1 + unique[1].t1) / 2;
    if (arcParamOfAngle(cbArc, ca.start + sweepA * midT1) === null)
      kind = 'touch';
  }
  return unique.map((item) => ({ t1: item.t1, t2: item.t2, kind }));
}

/** Уточнение пары «дуга × дуга» чередующимися проекциями на полные эллипсы. */
function acceptArcArc(
  a: CurveArc,
  b: CurveArc,
  u: number,
  odd: boolean,
): RawRecord | null {
  let t1 = clamp01(u);
  let t2 = 0;
  for (let i = 0; i < 8; i += 1) {
    const p = segmentPointAt(a, t1);
    const pb = projectToEllipse(b, p);
    const nextT2 = arcParamOfAngle(b, pb.theta);
    if (nextT2 === null) return null;
    t2 = nextT2;
    const q = segmentPointAt(b, t2);
    const pa = projectToEllipse(a, q);
    const nextT1 = arcParamOfAngle(a, pa.theta);
    if (nextT1 === null) return null;
    t1 = nextT1;
  }
  const p = segmentPointAt(a, t1);
  const q = segmentPointAt(b, t2);
  if (dist(p, q) > CURVE_EPS.onCurve) return null;
  const endpoint = isEndpoint(t1) || isEndpoint(t2);
  return { t1, t2, kind: !odd || endpoint ? 'touch' : 'cross' };
}

/**
 * Дуги на разных эллипсах. Точка дуги 1 параметризована углом θ; неявный
 * признак эллипса 2 вдоль неё — тригонометрический полином 2-й гармоники,
 * у которого не больше четырёх критических точек на оборот. Поэтому
 * фиксированной сетки 128 хватает, чтобы поймать все смены знака F и F';
 * критические точки дают касания, смена знака — пересечения, а остаток
 * отсекает корни вне второй дуги.
 */
function intersectArcArcGeneral(a: CurveArc, b: CurveArc): RawRecord[] {
  const sweep = arcSweep(a);
  const thetaAt = (u: number) => a.start + sweep * u;
  const pointAt = (u: number) => arcPointAtAngle(a, thetaAt(u));
  const evalF = (u: number) => arcValue(b, pointAt(u));
  const evalFp = (u: number) => {
    const theta = thetaAt(u);
    const cosR = Math.cos(a.rotation);
    const sinR = Math.sin(a.rotation);
    const dlx = -a.rx * Math.sin(theta) * sweep;
    const dly = a.ry * Math.cos(theta) * sweep;
    const tangent = { x: dlx * cosR - dly * sinR, y: dlx * sinR + dly * cosR };
    const local = toLocal(b, pointAt(u));
    const localTangent = toLocalDir(b, tangent);
    return (
      2 *
      ((local.x / b.rx) * (localTangent.x / b.rx) +
        (local.y / b.ry) * (localTangent.y / b.ry))
    );
  };
  const N = 128;
  const us: number[] = [];
  for (let i = 0; i <= N; i += 1) us.push(i / N);
  const dfs = us.map(evalFp);
  const crit: number[] = [];
  for (let i = 0; i < N; i += 1) {
    if (dfs[i] === 0) crit.push(us[i]);
    if (dfs[i] * dfs[i + 1] < 0)
      crit.push(bisectRoot(evalFp, us[i], us[i + 1], dfs[i]));
  }
  if (dfs[N] === 0) crit.push(us[N]);
  const pts = uniqueSorted([0, ...crit, 1]);
  const fvals = pts.map(evalF);
  const gaps = pts.map((u) => projectToEllipse(b, pointAt(u)).distance);
  const cleared = gaps.map((gap) => gap <= TANGENT_DEPTH);
  const cands: { u: number; odd: boolean }[] = [];
  const last = pts.length - 1;
  for (let i = 0; i < pts.length; i += 1) {
    if (gaps[i] > CURVE_EPS.onCurve) continue;
    let odd = false;
    if (i > 0 && i < last) {
      const lm = evalF((pts[i - 1] + pts[i]) / 2);
      const rm = evalF((pts[i] + pts[i + 1]) / 2);
      odd = lm !== 0 && rm !== 0 && Math.sign(lm) !== Math.sign(rm);
      // Нетронутая критическая точка — кандидат в касание только как экстремум
      // у нуля; провал внутрь или выпуклость наружу дадут смену знака F.
      if (!cleared[i]) {
        const isMin = fvals[i] <= fvals[i - 1] && fvals[i] <= fvals[i + 1];
        const isMax = fvals[i] >= fvals[i - 1] && fvals[i] >= fvals[i + 1];
        if (!((isMin && fvals[i] > 0) || (isMax && fvals[i] < 0))) continue;
        odd = false;
      }
    }
    cands.push({ u: pts[i], odd });
  }
  for (let i = 0; i < last; i += 1) {
    if (cleared[i] || cleared[i + 1]) continue;
    if (fvals[i] * fvals[i + 1] < 0) {
      cands.push({
        u: bisectRoot(evalF, pts[i], pts[i + 1], fvals[i]),
        odd: true,
      });
    }
  }
  const out: RawRecord[] = [];
  for (const cand of cands) {
    const record = acceptArcArc(a, b, cand.u, cand.odd);
    if (record) out.push(record);
  }
  return out;
}

export function intersectArcArc(a: CurveArc, b: CurveArc): RawRecord[] {
  if (arcsShareEllipse(a, b)) return arcArcOverlap(a, b);
  return intersectArcArcGeneral(a, b);
}

// ─── A×C ────────────────────────────────────────────────────────────────────

/** Коэффициенты g(t) = ellipseImplicit(C(t)) степени 6 в нормированном кадре эллипса. */
function ellipseCubicCoeffs(arc: CurveArc, cubic: CurveCubic): number[] {
  const power = cubicPower(cubic);
  const u: number[] = [];
  const v: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    // Постоянный член сдвигается к центру эллипса, остальные — линейные части.
    const local = i === 0 ? toLocal(arc, power[0]) : toLocalDir(arc, power[i]);
    u.push(local.x / arc.rx);
    v.push(local.y / arc.ry);
  }
  const g = new Array<number>(7).fill(0);
  for (let i = 0; i < 4; i += 1) {
    for (let j = 0; j < 4; j += 1) {
      g[i + j] += u[i] * u[j] + v[i] * v[j];
    }
  }
  g[0] -= 1;
  return g;
}

/** Уточнение «дуга × кубика»: проекция кубики на эллипс и обратно. */
function acceptArcCubic(
  arc: CurveArc,
  cubic: CurveCubic,
  startT: number,
  odd: boolean,
): RawRecord | null {
  let t = clamp01(startT);
  let tArc = 0;
  for (let i = 0; i < 8; i += 1) {
    const p = segmentPointAt(cubic, t);
    const pe = projectToEllipse(arc, p);
    const nextTArc = arcParamOfAngle(arc, pe.theta);
    if (nextTArc === null) return null;
    tArc = nextTArc;
    const q = segmentPointAt(arc, tArc);
    t = closestParamOnCubic(cubic, q, t);
  }
  const p = segmentPointAt(cubic, t);
  const q = segmentPointAt(arc, tArc);
  if (dist(p, q) > CURVE_EPS.onCurve) return null;
  const endpoint = isEndpoint(t) || isEndpoint(tArc);
  return { t1: tArc, t2: t, kind: !odd || endpoint ? 'touch' : 'cross' };
}

/**
 * Кубика против дуги. g(t) = ellipseImplicit(C(t)) — многочлен степени 6;
 * его критические точки (корни g' степени 5) изолируются рекурсивно по
 * производным, после чего на каждом интервале монотонности g ищется смена
 * знака. Касания — критические точки, где геометрическая невязка в пределах
 * onCurve; для провала внутрь пара корней приходит из смены знака.
 */
export function intersectArcCubic(
  arc: CurveArc,
  cubic: CurveCubic,
): RawRecord[] {
  const g = ellipseCubicCoeffs(arc, cubic);
  const crit = oddRootsIn01(polyDeriv(g)).filter((t) => t > 0 && t < 1);
  const pts = uniqueSorted([0, ...crit, 1]);
  const gAt = (t: number) => arcValue(arc, segmentPointAt(cubic, t));
  const gaps = pts.map(
    (t) => projectToEllipse(arc, segmentPointAt(cubic, t)).distance,
  );
  const gvals = pts.map(gAt);
  const cleared = gaps.map((gap) => gap <= TANGENT_DEPTH);
  const cands: { t: number; odd: boolean }[] = [];
  const last = pts.length - 1;
  for (let i = 0; i < pts.length; i += 1) {
    if (gaps[i] > CURVE_EPS.onCurve) continue;
    if (i === 0 || i === last) {
      cands.push({ t: pts[i], odd: false });
      continue;
    }
    if (cleared[i]) {
      const lm = gAt((pts[i - 1] + pts[i]) / 2);
      const rm = gAt((pts[i] + pts[i + 1]) / 2);
      cands.push({
        t: pts[i],
        odd: lm !== 0 && rm !== 0 && Math.sign(lm) !== Math.sign(rm),
      });
      continue;
    }
    const isMin = gvals[i] <= gvals[i - 1] && gvals[i] <= gvals[i + 1];
    const isMax = gvals[i] >= gvals[i - 1] && gvals[i] >= gvals[i + 1];
    if ((isMin && gvals[i] > 0) || (isMax && gvals[i] < 0)) {
      cands.push({ t: pts[i], odd: false });
    }
  }
  for (let i = 0; i < last; i += 1) {
    if (cleared[i] || cleared[i + 1]) continue;
    if (gvals[i] * gvals[i + 1] < 0) {
      cands.push({
        t: bisectRoot(gAt, pts[i], pts[i + 1], gvals[i]),
        odd: true,
      });
    }
  }
  const out: RawRecord[] = [];
  for (const cand of cands) {
    const record = acceptArcCubic(arc, cubic, cand.t, cand.odd);
    if (record) out.push(record);
  }
  return out;
}

// ─── C×C ────────────────────────────────────────────────────────────────────

interface CubicLeaf {
  ca: CurveCubic;
  cb: CurveCubic;
  t1a: number;
  t1b: number;
  t2a: number;
  t2b: number;
  depth: number;
}

/**
 * Кубика против кубики: рекурсивное деление по де Кастельо с отсевом по
 * выпуклым оболочкам контрольных многоугольников (SAT). Лист — когда обе
 * кривые плоские (в пределах CUBIC_FLATNESS_TOL от хорды): тогда пересечение
 * либо пересечение хорд, либо касание, и хорды дают затравку для Ньютона.
 * Касание ловится тем же Ньютоном по системе стационарности расстояния.
 * Превышение бюджета узлов — CurveGeometryError('numeric'): почти совпадающие
 * кривые без совпадения контрольных точек честнее отвергнуть, чем зависнуть.
 */
export function intersectCubicCubic(a: CurveCubic, b: CurveCubic): RawRecord[] {
  if (sameCubic(a, b)) {
    return [
      { t1: 0, t2: 0, kind: 'overlap' },
      { t1: 1, t2: 1, kind: 'overlap' },
    ];
  }
  const reversed: CurveCubic = {
    kind: 'C',
    p0: b.p3,
    c1: b.c2,
    c2: b.c1,
    p3: b.p0,
  };
  if (sameCubic(a, reversed)) {
    return [
      { t1: 0, t2: 1, kind: 'overlap' },
      { t1: 1, t2: 0, kind: 'overlap' },
    ];
  }
  const records: RawRecord[] = [];
  const stack: CubicLeaf[] = [
    { ca: a, cb: b, t1a: 0, t1b: 1, t2a: 0, t2b: 1, depth: 0 },
  ];
  let nodes = 0;
  while (stack.length > 0) {
    nodes += 1;
    if (nodes > CUBIC_NODE_BUDGET) {
      throw new CurveGeometryError(
        'numeric',
        'cubic-cubic intersection exceeded node budget',
      );
    }
    const node = stack.pop();
    if (!node) break;
    if (
      polygonsSeparated(
        cubicControls(node.ca),
        cubicControls(node.cb),
        CUBIC_CHORD_TOL,
      )
    ) {
      continue;
    }
    const flatA = cubicFlatness(node.ca);
    const flatB = cubicFlatness(node.cb);
    const leafA = flatA <= CUBIC_FLATNESS_TOL;
    const leafB = flatB <= CUBIC_FLATNESS_TOL;
    if ((leafA && leafB) || node.depth >= CUBIC_MAX_DEPTH) {
      const { u, v } = closestSegmentParams(
        node.ca.p0,
        node.ca.p3,
        node.cb.p0,
        node.cb.p3,
      );
      const gap = dist(
        lerpPoint(node.ca.p0, node.ca.p3, u),
        lerpPoint(node.cb.p0, node.cb.p3, v),
      );
      if (gap > CUBIC_CHORD_TOL) continue;
      const t1 = node.t1a + u * (node.t1b - node.t1a);
      const t2 = node.t2a + v * (node.t2b - node.t2a);
      const refined = refineCubicPair(a, b, t1, t2);
      if (refined.residual > CURVE_EPS.onCurve) continue;
      const endpoint = isEndpoint(refined.t1) || isEndpoint(refined.t2);
      const ta = segmentUnitTangent(a, refined.t1);
      const tb = segmentUnitTangent(b, refined.t2);
      const parallel = Math.abs(cross(ta, tb)) <= CUBIC_TANGENT_SIN;
      records.push({
        t1: refined.t1,
        t2: refined.t2,
        kind: endpoint || parallel ? 'touch' : 'cross',
      });
      continue;
    }
    // Делим менее плоскую кривую: так обе доходят до допуска плоскостности,
    // а число листьев остаётся пропорциональным области сближения.
    if (!leafA && (leafB || flatA >= flatB)) {
      const [left, right] = splitCubic(node.ca);
      const mid = (node.t1a + node.t1b) / 2;
      stack.push({
        ca: right,
        cb: node.cb,
        t1a: mid,
        t1b: node.t1b,
        t2a: node.t2a,
        t2b: node.t2b,
        depth: node.depth + 1,
      });
      stack.push({
        ca: left,
        cb: node.cb,
        t1a: node.t1a,
        t1b: mid,
        t2a: node.t2a,
        t2b: node.t2b,
        depth: node.depth + 1,
      });
    } else {
      const [left, right] = splitCubic(node.cb);
      const mid = (node.t2a + node.t2b) / 2;
      stack.push({
        ca: node.ca,
        cb: right,
        t1a: node.t1a,
        t1b: node.t1b,
        t2a: mid,
        t2b: node.t2b,
        depth: node.depth + 1,
      });
      stack.push({
        ca: node.ca,
        cb: left,
        t1a: node.t1a,
        t1b: node.t1b,
        t2a: node.t2a,
        t2b: mid,
        depth: node.depth + 1,
      });
    }
  }
  return records;
}
