import {
  isoProject,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: LOD SILHOUETTE PROBE ───────────────────────────────────────
 * Замер силуэта для LOD-замеров: сравнивает сэмплы контура диорамы с
 * аналитической кривой в экранных пикселях viewBox. Точки аналитики густо
 * сэмплируются и проецируются изометрией; для каждой ищется расстояние до
 * ломаной, которую реально рисует диорама. Максимум расстояний — стрелка
 * силуэта в px. Общий для замеров «до/после» и теста допуска.
 */

type EllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

const DENSE_ELLIPSE = 720;
const DENSE_ARC = 720;
const DENSE_CUBIC = 400;

function distanceToSegment(
  point: ScenePoint,
  from: ScenePoint,
  to: ScenePoint,
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSq = dx * dx + dy * dy;
  const raw =
    lengthSq > 0
      ? ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq
      : 0;
  const t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  return Math.hypot(point.x - (from.x + dx * t), point.y - (from.y + dy * t));
}

function distanceToPolyline(
  point: ScenePoint,
  points: readonly ScenePoint[],
  closed: boolean,
): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (points.length === 1) {
    return Math.hypot(point.x - points[0].x, point.y - points[0].y);
  }
  const edges = closed ? points.length : points.length - 1;
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < edges; index += 1) {
    const from = points[index];
    const to = points[(index + 1) % points.length];
    best = Math.min(best, distanceToSegment(point, from, to));
  }
  return best;
}

function maxDeviation(
  analytic: readonly ScenePoint[],
  contour: { points: readonly ScenePoint[]; closed: boolean },
): number {
  let worst = 0;
  for (const point of analytic) {
    worst = Math.max(
      worst,
      distanceToPolyline(point, contour.points, contour.closed),
    );
  }
  return worst;
}

/** Контуры диорамы для примитива — та же выборка, что рисует рендер. */
type ContourSource = (
  primitive: ScenePrimitive,
) => ReadonlyArray<{ points: ScenePoint[]; closed: boolean }>;

function ellipseAnalytic(
  primitive: EllipsePrimitive,
  samples = DENSE_ELLIPSE,
): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (let index = 0; index < samples; index += 1) {
    const angle = (Math.PI * 2 * index) / samples;
    const world = {
      x: primitive.cx + primitive.rx * Math.cos(angle),
      y: primitive.cy + primitive.ry * Math.sin(angle),
    };
    points.push(isoProject(world.x, world.y));
  }
  return points;
}

/** Максимальная стрелка эллипса (пол/стена) в экранных пикселях. */
export function ellipseSilhouettePx(
  primitive: EllipsePrimitive,
  contoursOf: ContourSource,
): number {
  const contour = contoursOf(primitive)[0];
  if (!contour) return Number.POSITIVE_INFINITY;
  return maxDeviation(ellipseAnalytic(primitive), contour);
}

function arcAnalytic(
  primitive: ArcPrimitive,
  samples = DENSE_ARC,
): ScenePoint[] {
  const sweep = primitive.end - primitive.start;
  const points: ScenePoint[] = [];
  for (let index = 0; index <= samples; index += 1) {
    const degrees = primitive.start + (sweep * index) / samples;
    const angle = (degrees * Math.PI) / 180;
    points.push(
      isoProject(
        primitive.cx + primitive.rx * Math.cos(angle),
        primitive.cy + primitive.ry * Math.sin(angle),
      ),
    );
  }
  return points;
}

type ArcPrimitive = SceneArcPrimitive;

/** Максимальная стрелка дуги (открытой или с хордой) в экранных пикселях. */
export function arcSilhouettePx(
  primitive: ArcPrimitive,
  contoursOf: ContourSource,
): number {
  const contour = contoursOf(primitive)[0];
  if (!contour) return Number.POSITIVE_INFINITY;
  return maxDeviation(arcAnalytic(primitive), contour);
}

function cubicPoint(
  p0: ScenePoint,
  c1: ScenePoint,
  c2: ScenePoint,
  p3: ScenePoint,
  t: number,
): ScenePoint {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
  };
}

/**
 * Максимальная стрелка `C`-сегмента `path` в экранных пикселях. Аналитика
 * строится по первому контуру и первому C-сегменту: для замера достаточно
 * одной кривой, форма которой задана фикстурой.
 */
export function cubicSilhouettePx(
  primitive: ScenePathPrimitive,
  contoursOf: ContourSource,
): number {
  const contour = contoursOf(primitive)[0];
  if (!contour) return Number.POSITIVE_INFINITY;
  for (const source of primitive.contours) {
    const segment = source.segments.find((item) => item.type === 'C');
    if (!segment || segment.type !== 'C') continue;
    const p0 = source.start;
    const p3 = { x: segment.x, y: segment.y };
    const c1 = { x: segment.c1x, y: segment.c1y };
    const c2 = { x: segment.c2x, y: segment.c2y };
    const analytic: ScenePoint[] = [];
    for (let index = 0; index <= DENSE_CUBIC; index += 1) {
      const world = cubicPoint(p0, c1, c2, p3, index / DENSE_CUBIC);
      analytic.push(isoProject(world.x, world.y));
    }
    return maxDeviation(analytic, contour);
  }
  return Number.POSITIVE_INFINITY;
}
