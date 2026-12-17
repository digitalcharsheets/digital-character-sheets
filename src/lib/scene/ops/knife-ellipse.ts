import type { ScenePoint } from '../model';

/**
 * ─── LANDMARK: KNIFE ELLIPSE ARCS ─────────────────────────────────────────
 * Аналитика эллипса для ножа: пересечения прямой/отрезка с эллипсом и
 * разрез на две дуги. Углы пересечения берутся из квадратного уравнения
 * (касание и промах — без разреза), поэтому дуги получаются точными.
 *
 * Длины дуг и углы проёма «Окна» считает ядро L/A/C (`segmentLength` /
 * `segmentParamAtLength`): у эллипса нет замкнутой формулы периметра, а
 * таблица «угол → длина» давала бы заметную погрешность на длине проёма.
 */

const TWO_PI = Math.PI * 2;
const EPSILON = 1e-9;

interface EllipseSpec {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

interface EllipseLineHit {
  /** Угол параметра эллипса в [0, 2π): точка = (cx + rx cos θ, cy + ry sin θ). */
  angle: number;
  point: ScenePoint;
}

export interface EllipseGeometry {
  readonly rx: number;
  readonly ry: number;
  /** Точка эллипса по углу (угол может быть любым). */
  pointAt(angle: number): ScenePoint;
  /** Пересечения бесконечной прямой (или отрезка при `segmentOnly`). */
  intersect(
    a: ScenePoint,
    b: ScenePoint,
    segmentOnly: boolean,
  ): EllipseLineHit[];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function normalizeAngle(angle: number): number {
  const normalized = angle % TWO_PI;
  return normalized < 0 ? normalized + TWO_PI : normalized;
}

export function ellipseGeometry(spec: EllipseSpec): EllipseGeometry {
  const { cx, cy, rx, ry } = spec;

  const pointAt = (angle: number): ScenePoint => ({
    x: cx + Math.cos(angle) * rx,
    y: cy + Math.sin(angle) * ry,
  });

  const angleForPoint = (point: ScenePoint): number =>
    normalizeAngle(Math.atan2((point.y - cy) / ry, (point.x - cx) / rx));

  const intersect = (
    a: ScenePoint,
    b: ScenePoint,
    segmentOnly: boolean,
  ): EllipseLineHit[] => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const ox = a.x - cx;
    const oy = a.y - cy;
    // ((a + t·d − c)/r)² = 1 → A t² + B t + C = 0.
    const quadratic = (dx / rx) ** 2 + (dy / ry) ** 2;
    if (quadratic <= 1e-12) return [];
    const linear = 2 * ((ox * dx) / (rx * rx) + (oy * dy) / (ry * ry));
    const constant = (ox / rx) ** 2 + (oy / ry) ** 2 - 1;
    const discriminant = linear * linear - 4 * quadratic * constant;
    const scale = linear * linear + Math.abs(4 * quadratic * constant) + 1;
    const tolerance = 1e-12 * scale;
    if (segmentOnly) {
      if (discriminant < -tolerance) return [];
      const root = Math.sqrt(Math.max(0, discriminant));
      const parameters =
        discriminant <= tolerance
          ? [-linear / (2 * quadratic)]
          : [
              (-linear - root) / (2 * quadratic),
              (-linear + root) / (2 * quadratic),
            ];
      const hits: EllipseLineHit[] = [];
      for (const raw of parameters) {
        if (raw < -EPSILON || raw > 1 + EPSILON) continue;
        const t = clamp01(raw);
        const point = { x: a.x + dx * t, y: a.y + dy * t };
        const angle = angleForPoint(point);
        if (
          hits.some(
            (hit) =>
              Math.hypot(hit.point.x - point.x, hit.point.y - point.y) <= 1e-6,
          )
        ) {
          continue;
        }
        hits.push({ angle, point });
      }
      return hits;
    }
    // Касание и промах не делят заполненный эллипс/замкнутую стену.
    if (discriminant <= tolerance) return [];
    const root = Math.sqrt(discriminant);
    const parameters = [
      (-linear - root) / (2 * quadratic),
      (-linear + root) / (2 * quadratic),
    ];
    return parameters.map((t) => {
      const point = { x: a.x + dx * t, y: a.y + dy * t };
      return { angle: angleForPoint(point), point };
    });
  };

  return { rx, ry, pointAt, intersect };
}

interface EllipseSplitArc {
  /** Углы параметра эллипса; `end > start`, sweep < 2π. */
  start: number;
  end: number;
  positive: boolean;
  area: number;
}

/**
 * Разрез эллипса бесконечной прямой на две дуги: углы — из квадратного
 * уравнения, площадь сегмента — аналитически (полуэллипс = половина
 * площади). Порядок — положительная сторона прямой первой, как у старых
 * полигонов; касание и промах — null.
 */
export function splitEllipseByLine(
  geometry: EllipseGeometry,
  a: ScenePoint,
  b: ScenePoint,
): EllipseSplitArc[] | null {
  const hits = geometry.intersect(a, b, false);
  if (hits.length < 2) return null;
  const angles = hits
    .map((hit) => hit.angle)
    .sort((left, right) => left - right);
  const theta1 = angles[0];
  const theta2 = angles[1];
  if (theta2 - theta1 <= EPSILON) return null;
  const spans = [
    { start: theta1, end: theta2 },
    { start: theta2, end: theta1 + TWO_PI },
  ];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const sideOf = (point: ScenePoint): number =>
    dx * (point.y - a.y) - dy * (point.x - a.x);
  const segments = spans.map((span) => {
    const sweep = span.end - span.start;
    const middle = geometry.pointAt((span.start + span.end) / 2);
    return {
      start: span.start,
      end: span.end,
      positive: sideOf(middle) >= 0,
      area: 0.5 * geometry.rx * geometry.ry * (sweep - Math.sin(sweep)),
    };
  });
  return [
    ...segments.filter((segment) => segment.positive),
    ...segments.filter((segment) => !segment.positive),
  ];
}
