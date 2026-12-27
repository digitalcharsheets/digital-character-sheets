import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../../limits';
import type {
  ScenePoint,
  ScenePrimitiveRole,
  SceneShapePrimitive,
  SceneWallMode,
} from '../../model';
import {
  arcsShareEllipse,
  arcSweep,
  canonicalizeArc,
  CURVE_EPS,
  curveBoundsOfSegments,
  curveLoopArea,
  segmentEnd,
  segmentLength,
  segmentStart,
  type CanonicalArc,
  type CurveArc,
  type CurveBounds,
  type CurveComponent,
  type CurveLoop,
  type CurveSegment,
} from '../curve';
import { rotateLoopToMinVertex, rotateToMinVertex } from './mapping-cubic';
import { buildPath } from './mapping-path';
import {
  CSG_EPS,
  type CsgFailure,
  type CsgFailureReason,
  type CsgMapOptions,
} from './types';

/**
 * ─── LANDMARK: CSG MAPPING GEOMETRY ───────────────────────────────────────
 * Геометрическая часть маппинга CSG: проверка петель компоненты, выбор
 * строгого типа примитива (polygon/ellipse/arc) и конверсия петель в
 * сегменты v7. `path`-ветка (L/A/C, канон осей мировых дуг) вынесена в
 * `mapping-path.ts`; оркестрация (порядок, стиль, подпись, бюджеты сцены)
 * живёт в `mapping.ts`: здесь только один компонент за раз. Модуль
 * внутренний — снаружи импортируют `mapCsgComponents` из `mapping.ts`.
 */

type MapGrid = CsgMapOptions['grid'];

/** Угол «оси выровнены»: тот же порог, что у ядра для совпадения углов. */
const AXIS_ROTATION_EPS = CURVE_EPS.angle;

export interface PrimitiveStyle {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
  wallMode?: SceneWallMode;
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
