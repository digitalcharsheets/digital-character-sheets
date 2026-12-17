import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../../limits';
import type {
  ScenePathContour,
  ScenePathSegment,
  ScenePoint,
  ScenePrimitiveRole,
  SceneShapePrimitive,
} from '../../model';
import {
  arcPointAtAngle,
  arcsShareEllipse,
  arcSweep,
  canonicalizeArc,
  CURVE_EPS,
  curveBoundsOfSegments,
  curveLoopArea,
  segmentEnd,
  segmentLength,
  segmentStart,
  splitSegmentAtParams,
  svgArcCenter,
  type CanonicalArc,
  type CurveArc,
  type CurveBounds,
  type CurveComponent,
  type CurveLoop,
  type CurveSegment,
} from '../curve';
import {
  CSG_EPS,
  type CsgFailure,
  type CsgFailureReason,
  type CsgMapOptions,
} from './types';

/**
 * ─── LANDMARK: CSG MAPPING GEOMETRY ───────────────────────────────────────
 * Геометрическая часть маппинга CSG: проверка петель компоненты, выбор
 * строгого типа примитива (polygon/ellipse/arc/path) и конверсия петель в
 * сегменты v7. Оркестрация (порядок, стиль, подпись, бюджеты сцены) живёт в
 * `mapping.ts`: здесь только один компонент за раз. Модуль внутренний —
 * снаружи импортируют `mapCsgComponents` из `mapping.ts`.
 */

type MapGrid = CsgMapOptions['grid'];

/** Угол «оси выровнены»: тот же порог, что у ядра для совпадения углов. */
const AXIS_ROTATION_EPS = CURVE_EPS.angle;

/**
 * Допуск габарита полного эллипса A — ровно как `FULL_ELLIPSE_EPS` у
 * strict-валидатора: маппинг обязан предсказывать вердикт парсера.
 */
const FULL_ELLIPSE_GRID_EPS = 1e-9;

/**
 * Почти полный оборот в `path` делим на две полудуги: на дуге почти 2π
 * хорда вырождается, и SVG-A восстанавливает центр неустойчиво.
 */
const NEAR_FULL_ARC_GAP = 1e-4;

/**
 * Допуск обратного чтения A: конец нормализуется к `start` в пределах
 * `CURVE_EPS.point`; большее отклонение — отказ, а не подмена эллипса.
 */
const ARC_ROUNDTRIP_EPS = 2 * CURVE_EPS.point;

export interface PrimitiveStyle {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
}

export interface PreparedComponent {
  outer: CurveLoop;
  holes: CurveLoop[];
  /** Площадь компоненты: |внешняя| минус |дырки|. */
  area: number;
  bounds: CurveBounds;
  /** Начало первого сегмента внешней петли — последний tie-break порядка. */
  first: ScenePoint;
  index: number;
}

function failure(reason: CsgFailureReason, message: string): CsgFailure {
  return { ok: false, reason, message };
}

function pointDistance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointIsFinite(point: ScenePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function pointInGrid(point: ScenePoint, grid: MapGrid): boolean {
  return (
    point.x >= 0 && point.x <= grid.cols && point.y >= 0 && point.y <= grid.rows
  );
}

function segmentIsFinite(segment: CurveSegment): boolean {
  if (segment.kind === 'L') {
    return pointIsFinite(segment.a) && pointIsFinite(segment.b);
  }
  if (segment.kind === 'A') {
    return [
      segment.cx,
      segment.cy,
      segment.rx,
      segment.ry,
      segment.rotation,
      segment.start,
      segment.end,
    ].every(Number.isFinite);
  }
  return [segment.p0, segment.c1, segment.c2, segment.p3].every(pointIsFinite);
}

// ─── Проверка входа ─────────────────────────────────────────────────────────

/**
 * Петля обязана быть непустой, конечной, с ненулевыми сегментами и
 * замкнутой: конец каждого сегмента стыкуется с началом следующего (и
 * последнего — с первым) в пределах `CURVE_EPS.point`. Только после этого
 * компоненту можно считать геометрией, а не набором кусков.
 */
function checkLoop(
  segments: readonly CurveSegment[],
  label: string,
): CsgFailure | null {
  if (segments.length === 0) {
    return failure('degenerate', `${label}: пустая петля`);
  }
  for (const segment of segments) {
    if (!segmentIsFinite(segment)) {
      return failure('numeric', `${label}: нечисловые координаты сегмента`);
    }
  }
  for (const segment of segments) {
    if (segment.kind === 'A') {
      if (!(segment.rx > 0) || !(segment.ry > 0)) {
        return failure('degenerate', `${label}: нулевой радиус дуги`);
      }
      if (!(Math.abs(arcSweep(segment)) <= Math.PI * 2 + CURVE_EPS.angle)) {
        return failure('degenerate', `${label}: дуга больше полного оборота`);
      }
    }
    if (!(segmentLength(segment) > CURVE_EPS.length)) {
      return failure('degenerate', `${label}: нулевой сегмент`);
    }
  }
  for (let index = 0; index < segments.length; index += 1) {
    const next = segments[(index + 1) % segments.length];
    if (
      pointDistance(segmentEnd(segments[index]), segmentStart(next)) >
      CURVE_EPS.point
    ) {
      return failure('degenerate', `${label}: петля не замкнута`);
    }
  }
  return null;
}

export function prepareComponent(
  component: CurveComponent,
  index: number,
): { ok: true; value: PreparedComponent } | CsgFailure {
  const outerFailure = checkLoop(
    component.outer.segments,
    `компонент ${index}: внешняя петля`,
  );
  if (outerFailure) return outerFailure;
  for (let hole = 0; hole < component.holes.length; hole += 1) {
    const holeFailure = checkLoop(
      component.holes[hole].segments,
      `компонент ${index}: дырка ${hole}`,
    );
    if (holeFailure) return holeFailure;
  }

  const outerArea = curveLoopArea(component.outer.segments);
  let holesArea = 0;
  for (const hole of component.holes) {
    holesArea += curveLoopArea(hole.segments);
  }
  const area = outerArea - holesArea;
  if (![outerArea, holesArea, area].every(Number.isFinite)) {
    return failure('numeric', `компонент ${index}: нечисловая площадь`);
  }
  if (!(outerArea > CSG_EPS.area) || !(area > CSG_EPS.area)) {
    return failure('degenerate', `компонент ${index}: нулевая площадь`);
  }

  const allSegments: CurveSegment[] = [...component.outer.segments];
  for (const hole of component.holes) {
    for (const segment of hole.segments) allSegments.push(segment);
  }
  const bounds = curveBoundsOfSegments(allSegments);
  if (
    !bounds ||
    ![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)
  ) {
    return failure('numeric', `компонент ${index}: нечисловые габариты`);
  }
  return {
    ok: true,
    value: {
      outer: component.outer,
      holes: component.holes,
      area,
      bounds,
      // Начало петли для tie-break — каноническое (минимальная вершина), а
      // не случайный первый кусок S0: порядок равных частей не зависит от входа.
      first: segmentStart(rotateLoopToMinVertex(component.outer.segments)[0]),
      index,
    },
  };
}

// ─── Канонический старт петли ────────────────────────────────────────────────

/**
 * Циклический поворот к лексикографически минимальной вершине (min по x,
 * затем y): ориентация, порядок и типы не меняются. Нужен, чтобы результат
 * не зависел от порядка операндов и старта сборки петли в S0.
 */
function rotateToMinVertex<T>(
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

function rotateLoopToMinVertex(
  segments: readonly CurveSegment[],
): CurveSegment[] {
  return rotateToMinVertex(segments, segmentStart);
}

// ─── Polygon ────────────────────────────────────────────────────────────────

/**
 * Координата на сетке 0.5 в пределах `CSG_EPS.halfGrid`, иначе null: шум
 * плавающей точки округляем до точной половины, а реально off-grid значение
 * не трогаем (такой контур уйдёт в `path`).
 */
function snapHalf(value: number): number | null {
  const doubled = value * 2;
  const rounded = Math.round(doubled);
  if (Math.abs(doubled - rounded) > CSG_EPS.halfGrid) return null;
  const half = rounded / 2;
  return half === 0 ? 0 : half;
}

/** Площадь кольца по формуле шнуровки; вершины уже точные половины клеток. */
function ringArea(ring: readonly ScenePoint[]): number {
  let sum = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * Кольцо polygon: вершины — начала L-сегментов петли (последний сегмент
 * замыкает кольцо на первую вершину). Возвращает null, если петля не только
 * из L, есть off-grid вершина или после округления кольцо вырождается: тогда
 * компонент не polygon и проверяется следующий тип.
 */
function polygonRing(loop: CurveLoop, grid: MapGrid): ScenePoint[] | null {
  const ring: ScenePoint[] = [];
  for (const segment of loop.segments) {
    if (segment.kind !== 'L') return null;
    const x = snapHalf(segment.a.x);
    const y = snapHalf(segment.a.y);
    if (x === null || y === null) return null;
    if (x < 0 || x > grid.cols || y < 0 || y > grid.rows) return null;
    ring.push({ x, y });
  }
  if (ring.length < SCENE_LIMITS.minPointsPerClosedPrimitive) return null;
  // Старт polygon — минимальная вершина уже округлённого кольца: шум ≤
  // halfGrid мог сдвинуть порядок «кто меньше» у сырых координат.
  const ordered = rotateToMinVertex(ring, (point) => point);
  if (!(ringArea(ordered) > CSG_EPS.area)) return null;
  return ordered;
}

function tryPolygon(
  component: PreparedComponent,
  grid: MapGrid,
  style: PrimitiveStyle,
): SceneShapePrimitive | null {
  const points = polygonRing(component.outer, grid);
  if (!points) return null;
  const holes: ScenePoint[][] = [];
  let totalPoints = points.length;
  for (const hole of component.holes) {
    const ring = polygonRing(hole, grid);
    if (!ring) return null;
    totalPoints += ring.length;
    holes.push(ring);
  }
  if (totalPoints > SCENE_LIMITS.pointsPerPrimitive) return null;
  return {
    id: newScenePrimitiveId(),
    kind: 'polygon',
    ...style,
    points,
    ...(holes.length > 0 ? { holes } : {}),
  };
}

// ─── Ellipse и arc ──────────────────────────────────────────────────────────

/**
 * Осевой ли эллипс дуги: канонизация приводит поворот в [0, π/2); осевыми
 * считаются 0 и (с точностью до перестановки полуосей) π/2. Во втором случае
 * меняем rx/ry местами — так эллипс описывается осями координат.
 */
function axisAlignedCanonical(canonical: CanonicalArc): CanonicalArc | null {
  if (Math.abs(canonical.rotation) <= AXIS_ROTATION_EPS) {
    return { ...canonical, rotation: 0 };
  }
  if (Math.abs(canonical.rotation - Math.PI / 2) <= AXIS_ROTATION_EPS) {
    return {
      cx: canonical.cx,
      cy: canonical.cy,
      rx: canonical.ry,
      ry: canonical.rx,
      rotation: 0,
      start: canonical.start + Math.PI / 2,
      end: canonical.end + Math.PI / 2,
    };
  }
  return null;
}

/**
 * Полный эллипс петли: один A с оборотом ≈2π или два A одного эллипса
 * одного направления, покрывающие 2π. Допуск на невязку оборота привязан к
 * радиусу: замкнутость петли уже гарантирует, что концы сошлись в пределах
 * `CURVE_EPS.point`, а значит угловой зазор не больше этой величины на
 * радиусе. Полный круг S0 всегда даёт двумя полудугами, но одиночный A с
 * 2π тоже принимаем.
 */
function fullEllipseCanonical(
  segments: readonly CurveSegment[],
): CanonicalArc | null {
  if (segments.length === 0 || segments.length > 2) return null;
  const arcs: CurveArc[] = [];
  for (const segment of segments) {
    if (segment.kind !== 'A') return null;
    arcs.push(segment);
  }
  const canonical = canonicalizeArc(arcs[0]);
  const minRadius = Math.min(canonical.rx, canonical.ry);
  if (!(minRadius > 0)) return null;
  const tolerance = (2 * CURVE_EPS.point) / minRadius + AXIS_ROTATION_EPS * 8;
  if (arcs.length === 1) {
    const sweep = Math.abs(arcSweep(arcs[0]));
    return Math.abs(sweep - Math.PI * 2) <= tolerance ? canonical : null;
  }
  if (!arcsShareEllipse(arcs[0], arcs[1])) return null;
  const firstSweep = arcSweep(arcs[0]);
  const secondSweep = arcSweep(arcs[1]);
  if (firstSweep * secondSweep <= 0) return null;
  const total = Math.abs(firstSweep) + Math.abs(secondSweep);
  return Math.abs(total - Math.PI * 2) <= tolerance ? canonical : null;
}

/**
 * `ellipse`: одна петля без дырок, полный осевой эллипс, углы рамки на 0.5
 * (в пределах halfGrid) и rx/ry ≥ 0.5 — strict-валидатор требует и шаг
 * рамки, и минимальный размер. Off-grid или повёрнутый эллипс остаётся
 * `path`, без снапа.
 */
function tryEllipse(
  component: PreparedComponent,
  grid: MapGrid,
  style: PrimitiveStyle,
): SceneShapePrimitive | null {
  if (component.holes.length > 0) return null;
  const canonical = fullEllipseCanonical(component.outer.segments);
  if (!canonical) return null;
  const axis = axisAlignedCanonical(canonical);
  if (!axis) return null;
  const left = snapHalf(axis.cx - axis.rx);
  const right = snapHalf(axis.cx + axis.rx);
  const top = snapHalf(axis.cy - axis.ry);
  const bottom = snapHalf(axis.cy + axis.ry);
  if (left === null || right === null || top === null || bottom === null) {
    return null;
  }
  if (left < 0 || top < 0 || right > grid.cols || bottom > grid.rows) {
    return null;
  }
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const rx = (right - left) / 2;
  const ry = (bottom - top) / 2;
  if (!(rx >= 0.5) || !(ry >= 0.5)) return null;
  return {
    id: newScenePrimitiveId(),
    kind: 'ellipse',
    ...style,
    cx,
    cy,
    rx,
    ry,
  };
}

/** Градусы в [0, 360): начало дуги не может быть отрицательным или 360. */
function normalizeDegrees(radians: number): number {
  const degrees = (radians * 180) / Math.PI;
  const wrapped = degrees % 360;
  const positive = wrapped < 0 ? wrapped + 360 : wrapped;
  if (!(positive < 360)) return 0;
  return positive === 0 ? 0 : positive;
}

/**
 * `arc`: одна петля без дырок из ровно одной дуги и хорды. Дуга осевая,
 * sweep строго меньше 2π (полный круг — `ellipse`/`path`), полный эллипс в
 * сетке строго. Углы — точные градусы A-сегмента; петля могла быть обойдена
 * в отрицательном направлении (внешние петли S0 ориентированы «интерьер
 * слева»), поэтому при отрицательном sweep берём дугу в положительном
 * направлении от конца к началу. Диапазоны `0 ≤ start < 360` и
 * `start < end < start + 360` проверяются по фактическим градусам: если
 * перевод в градусы не помещается (дуга почти полная), это не `arc`.
 */
function tryArc(
  component: PreparedComponent,
  grid: MapGrid,
  style: PrimitiveStyle,
): SceneShapePrimitive | null {
  if (component.holes.length > 0) return null;
  let arc: CurveArc | null = null;
  let lines = 0;
  for (const segment of component.outer.segments) {
    if (segment.kind === 'A') {
      if (arc) return null;
      arc = segment;
    } else if (segment.kind === 'L') {
      lines += 1;
    } else {
      return null;
    }
  }
  if (!arc || lines !== 1) return null;
  const sweep = arcSweep(arc);
  if (!(Math.abs(sweep) < Math.PI * 2)) return null;
  const canonical = axisAlignedCanonical(canonicalizeArc(arc));
  if (!canonical) return null;
  const inside =
    canonical.cx - canonical.rx >= 0 &&
    canonical.cx + canonical.rx <= grid.cols &&
    canonical.cy - canonical.ry >= 0 &&
    canonical.cy + canonical.ry <= grid.rows;
  if (!inside) return null;
  const startRadians = sweep > 0 ? canonical.start : canonical.end;
  const start = normalizeDegrees(startRadians);
  const end = start + (Math.abs(sweep) * 180) / Math.PI;
  if (!(start >= 0 && start < 360 && end > start && end < start + 360)) {
    return null;
  }
  return {
    id: newScenePrimitiveId(),
    kind: 'arc',
    ...style,
    cx: canonical.cx,
    cy: canonical.cy,
    rx: canonical.rx,
    ry: canonical.ry,
    start,
    end,
    closed: true,
  };
}

// ─── Path ───────────────────────────────────────────────────────────────────

/**
 * Полный эллипс A-сегмента в сетке — та же формула, что у strict-валидатора
 * (`arcFullEllipseInGrid`): габарит повёрнутого эллипса по полуосям, допуск
 * только на тригонометрию. Для A-сегмента `path` полный эллипс обязан лежать
 * в сетке, поэтому маппинг проверяет восстановленную дугу, а не исходную.
 */
function arcFullEllipseInGrid(arc: CurveArc, grid: MapGrid): boolean {
  const cos = Math.cos(arc.rotation);
  const sin = Math.sin(arc.rotation);
  const halfWidth = Math.hypot(arc.rx * cos, arc.ry * sin);
  const halfHeight = Math.hypot(arc.rx * sin, arc.ry * cos);
  return (
    arc.cx - halfWidth >= -FULL_ELLIPSE_GRID_EPS &&
    arc.cx + halfWidth <= grid.cols + FULL_ELLIPSE_GRID_EPS &&
    arc.cy - halfHeight >= -FULL_ELLIPSE_GRID_EPS &&
    arc.cy + halfHeight <= grid.rows + FULL_ELLIPSE_GRID_EPS
  );
}

/** Насколько восстановленная по SVG-параметрам дуга отошла от исходной. */
function arcDeviation(original: CurveArc, reconstructed: CurveArc): number {
  let deviation = 0;
  for (const t of [0.25, 0.5, 0.75]) {
    const expected = arcPointAtAngle(
      original,
      original.start + arcSweep(original) * t,
    );
    const actual = arcPointAtAngle(
      reconstructed,
      reconstructed.start + arcSweep(reconstructed) * t,
    );
    deviation = Math.max(deviation, pointDistance(expected, actual));
  }
  return deviation;
}

/**
 * Подготовка сегментов к `path`: одиночный A/C и почти полная дуга делятся
 * S0-разбиением (closed-контуру нужно ≥2 сегментов, SVG-A с почти нулевой
 * хордой не восстанавливается); остальное переносится 1:1.
 */
function prepareLoopSegments(
  segments: readonly CurveSegment[],
): { ok: true; segments: CurveSegment[] } | CsgFailure {
  if (segments.length === 0) {
    return failure('degenerate', 'пустой контур');
  }
  if (segments.length === 1) {
    const only = segments[0];
    if (only.kind === 'L') {
      return failure('degenerate', 'замкнутый L-контур вырожден');
    }
    const split = splitSegmentAtParams(only, [0.5]);
    if (split.length < 2) {
      return failure('degenerate', 'не удалось разбить замкнутый сегмент');
    }
    return { ok: true, segments: split };
  }
  const prepared: CurveSegment[] = [];
  for (const segment of segments) {
    if (
      segment.kind === 'A' &&
      Math.PI * 2 - Math.abs(arcSweep(segment)) <= NEAR_FULL_ARC_GAP
    ) {
      const split = splitSegmentAtParams(segment, [0.5]);
      if (split.length < 2) {
        return failure('degenerate', 'не удалось разбить почти полную дугу');
      }
      for (const part of split) prepared.push(part);
      continue;
    }
    prepared.push(segment);
  }
  return { ok: true, segments: prepared };
}

/**
 * Один сегмент `path`: `previous` — его начало, `end` — начало следующего
 * сегмента или `start` контура. Конец последнего сегмента нормализуется к
 * ровному `start`, чтобы контур был замкнут явно (бюджет не считает его дважды).
 */
function pathSegment(
  segment: CurveSegment,
  previous: ScenePoint,
  end: ScenePoint,
  grid: MapGrid,
): { ok: true; segment: ScenePathSegment } | CsgFailure {
  if (segment.kind === 'L') {
    if (!(pointDistance(previous, end) > CURVE_EPS.point)) {
      return failure('degenerate', 'нулевой L-сегмент контура');
    }
    return { ok: true, segment: { type: 'L', x: end.x, y: end.y } };
  }
  if (segment.kind === 'C') {
    // Контрольные точки C в v7: запас `2 × max(cols, rows)`, как у валидатора.
    const margin = 2 * Math.max(grid.cols, grid.rows);
    const controls = [segment.c1, segment.c2];
    for (const control of controls) {
      if (
        control.x < -margin ||
        control.x > grid.cols + margin ||
        control.y < -margin ||
        control.y > grid.rows + margin
      ) {
        return failure(
          'degenerate',
          'контрольная точка C вне допустимого запаса сетки',
        );
      }
    }
    return {
      ok: true,
      segment: {
        type: 'C',
        c1x: segment.c1.x,
        c1y: segment.c1.y,
        c2x: segment.c2.x,
        c2y: segment.c2.y,
        x: end.x,
        y: end.y,
      },
    };
  }
  // A: параметры SVG из дуги ядра, затем обратное чтение тем же svgArcCenter,
  // которым пользуется валидатор и адаптер, — маппинг не имеет права выдать
  // A, который парсер прочитает как другую дугу или отвергнет.
  if (!(pointDistance(previous, end) > CURVE_EPS.point)) {
    return failure('degenerate', 'нулевой A-сегмент контура');
  }
  const sweep = arcSweep(segment);
  const largeArc = Math.abs(sweep) > Math.PI;
  const sweepFlag = sweep > 0;
  const rotation = (segment.rotation * 180) / Math.PI;
  const reconstructed = svgArcCenter(
    previous,
    segment.rx,
    segment.ry,
    rotation,
    largeArc,
    sweepFlag,
    end,
  );
  if (!reconstructed) {
    return failure('degenerate', 'A-сегмент не воспроизводится параметрами');
  }
  if (!arcFullEllipseInGrid(reconstructed, grid)) {
    return failure('degenerate', 'полный эллипс A-сегмента вне сетки');
  }
  if (arcDeviation(segment, reconstructed) > ARC_ROUNDTRIP_EPS) {
    return failure('degenerate', 'A-сегмент не воспроизводится точно');
  }
  return {
    ok: true,
    segment: {
      type: 'A',
      rx: segment.rx,
      ry: segment.ry,
      rotation,
      largeArc,
      sweep: sweepFlag,
      x: end.x,
      y: end.y,
    },
  };
}

/**
 * Дуга, которую SVG-параметры воспроизводят неточно, делится пополам, пока
 * не станет устойчивой. Причина — полудуга и почти полный оборот: хорда
 * близка к диаметру, и малейший шум концов даёт заметный сдвиг центра
 * (обратная задача SVG F.6.5 плохо обусловлена). Дробление точное (тот же
 * эллипс и sweep), поэтому форма не меняется, а сегментов добавляется
 * столько, сколько нужно, чтобы strict-валидатор принял результат.
 */
function expandArcs(
  segments: CurveSegment[],
  grid: MapGrid,
): { ok: true; segments: CurveSegment[] } | CsgFailure {
  const list = [...segments];
  let index = 0;
  while (index < list.length) {
    const segment = list[index];
    if (segment.kind !== 'A' || Math.abs(arcSweep(segment)) <= Math.PI / 2) {
      index += 1;
      continue;
    }
    const next =
      index + 1 < list.length
        ? segmentStart(list[index + 1])
        : segmentStart(list[0]);
    const check = pathSegment(segment, segmentStart(segment), next, grid);
    if (check.ok) {
      index += 1;
      continue;
    }
    const halves = splitSegmentAtParams(segment, [0.5]);
    if (halves.length < 2) return check;
    list.splice(index, 1, ...halves);
    // index не сдвигаем: проверяем первую половину; при необходимости она
    // разделится ещё раз (глубина ограничена |sweep| ≤ 2π).
  }
  return { ok: true, segments: list };
}

function pathContour(
  loop: CurveLoop,
  grid: MapGrid,
): { ok: true; contour: ScenePathContour } | CsgFailure {
  const prepared = prepareLoopSegments(rotateLoopToMinVertex(loop.segments));
  if (!prepared.ok) return prepared;
  const expanded = expandArcs(prepared.segments, grid);
  if (!expanded.ok) return expanded;
  const segments = expanded.segments;
  if (segments.length < 2) {
    return failure('degenerate', 'замкнутый контур короче двух сегментов');
  }
  const vertices = segments.map((segment) => segmentStart(segment));
  const start = vertices[0];
  for (const vertex of vertices) {
    if (!pointInGrid(vertex, grid)) {
      return failure('degenerate', 'контур выходит за сетку');
    }
  }
  const built: ScenePathSegment[] = [];
  for (let index = 0; index < segments.length; index += 1) {
    const next = index + 1 < segments.length ? vertices[index + 1] : start;
    const result = pathSegment(segments[index], vertices[index], next, grid);
    if (!result.ok) return result;
    built.push(result.segment);
  }
  return {
    ok: true,
    contour: {
      closed: true,
      start: { x: start.x, y: start.y },
      segments: built,
    },
  };
}

/**
 * `path` — всё, что не выразилось строгим polygon/ellipse/arc: внешняя петля
 * и дырки становятся замкнутыми контурами `evenodd` (дырки — обычные
 * контуры), по одному примитиву на компонент. Лимиты v7 (контуры ≤32,
 * сегменты ≤256) проверяются до возврата; не влезло — `limit`, без
 * прореживания и деления на части.
 */
function buildPath(
  component: PreparedComponent,
  grid: MapGrid,
  style: PrimitiveStyle,
): { ok: true; primitive: SceneShapePrimitive } | CsgFailure {
  const loops: CurveLoop[] = [component.outer, ...component.holes];
  if (loops.length > SCENE_LIMITS.pathContoursPerPrimitive) {
    return failure(
      'limit',
      `path: контуров ${loops.length} больше ${SCENE_LIMITS.pathContoursPerPrimitive}`,
    );
  }
  const contours: ScenePathContour[] = [];
  let segmentCount = 0;
  for (const loop of loops) {
    const result = pathContour(loop, grid);
    if (!result.ok) return result;
    contours.push(result.contour);
    segmentCount += result.contour.segments.length;
  }
  if (segmentCount > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    return failure(
      'limit',
      `path: сегментов ${segmentCount} больше ${SCENE_LIMITS.pathSegmentsPerPrimitive}`,
    );
  }
  return {
    ok: true,
    primitive: {
      id: newScenePrimitiveId(),
      kind: 'path',
      ...style,
      fillRule: 'evenodd',
      contours,
    },
  };
}

export function mapComponent(
  component: PreparedComponent,
  style: PrimitiveStyle,
  grid: MapGrid,
): { ok: true; primitive: SceneShapePrimitive } | CsgFailure {
  const polygon = tryPolygon(component, grid, style);
  if (polygon) return { ok: true, primitive: polygon };
  const ellipse = tryEllipse(component, grid, style);
  if (ellipse) return { ok: true, primitive: ellipse };
  const arc = tryArc(component, grid, style);
  if (arc) return { ok: true, primitive: arc };
  return buildPath(component, grid, style);
}
