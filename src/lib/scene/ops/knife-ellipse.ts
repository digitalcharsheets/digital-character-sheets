import type { ScenePoint } from '../model';

/**
 * ─── LANDMARK: KNIFE ELLIPSE ARCS ─────────────────────────────────────────
 * Аналитика эллипса для ножа: пересечения прямой/отрезка с эллипсом и
 * перевод длины дуги в угол. Нож режет круглые стены и заполненные эллипсы
 * плавными дугами, а не 32-угольником, поэтому точки пересечения берутся из
 * квадратного уравнения, а не из полигональной аппроксимации.
 *
 * Длина дуги эллипса не выражается замкнутой формулой: строим таблицу
 * «угол → накопленная длина» с шагом порядка сотой клетки и линейно
 * интерполируем. Этого достаточно, чтобы проём окна заданной длины и выбор
 * большей половины не зависели от масштаба.
 */

const TWO_PI = Math.PI * 2;
const TABLE_MIN = 720;
const TABLE_MAX = 2880;
const EPSILON = 1e-9;

export interface EllipseSpec {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface EllipseLineHit {
  /** Угол параметра эллипса в [0, 2π): точка = (cx + rx cos θ, cy + ry sin θ). */
  angle: number;
  point: ScenePoint;
}

export interface EllipseGeometry {
  spec: EllipseSpec;
  perimeter: number;
  /** Точка эллипса по углу (угол может быть любым, включая > 2π). */
  pointAt(angle: number): ScenePoint;
  /** Длина дуги от угла 0 до угла (с учётом полных оборотов). */
  lengthAt(angle: number): number;
  /** Угол по длине дуги от угла 0 (с учётом полных оборотов). */
  angleAt(length: number): number;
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

function ellipsePoint(spec: EllipseSpec, angle: number): ScenePoint {
  return {
    x: spec.cx + Math.cos(angle) * spec.rx,
    y: spec.cy + Math.sin(angle) * spec.ry,
  };
}

/** Периметр по приближению Рамануджана: нужен только для числа шагов таблицы. */
function approximatePerimeter(rx: number, ry: number): number {
  return Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
}

export function ellipseGeometry(spec: EllipseSpec): EllipseGeometry {
  const { cx, cy, rx, ry } = spec;
  const segments = Math.min(
    TABLE_MAX,
    Math.max(TABLE_MIN, Math.ceil(approximatePerimeter(rx, ry) * 16)),
  );
  const angles: number[] = [0];
  const lengths: number[] = [0];
  let previous = ellipsePoint(spec, 0);
  let total = 0;
  for (let index = 1; index <= segments; index += 1) {
    const angle = (index / segments) * TWO_PI;
    const point = ellipsePoint(spec, angle);
    total += Math.hypot(point.x - previous.x, point.y - previous.y);
    angles.push(angle);
    lengths.push(total);
    previous = point;
  }
  const perimeter = total;

  const tableLengthAt = (angle: number): number => {
    // Аргумент уже приведён к [0, 2π).
    let low = 0;
    let high = segments;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (angles[middle] <= angle) low = middle;
      else high = middle - 1;
    }
    const index = Math.min(segments - 1, low);
    const span = angles[index + 1] - angles[index];
    const t = span > 0 ? clamp01((angle - angles[index]) / span) : 0;
    return lengths[index] + (lengths[index + 1] - lengths[index]) * t;
  };
  const tableAngleAt = (length: number): number => {
    let low = 0;
    let high = segments;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lengths[middle] <= length) low = middle;
      else high = middle - 1;
    }
    const index = Math.min(segments - 1, low);
    const span = lengths[index + 1] - lengths[index];
    const t = span > 0 ? clamp01((length - lengths[index]) / span) : 0;
    return angles[index] + (angles[index + 1] - angles[index]) * t;
  };

  const angleAt = (length: number): number => {
    const turns = Math.floor(length / perimeter);
    const remainder = length - turns * perimeter;
    return turns * TWO_PI + tableAngleAt(remainder);
  };
  const lengthAt = (angle: number): number => {
    const turns = Math.floor(angle / TWO_PI);
    const remainder = angle - turns * TWO_PI;
    return turns * perimeter + tableLengthAt(remainder);
  };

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

  return {
    spec: { cx, cy, rx, ry },
    perimeter,
    pointAt: (angle: number) => ellipsePoint(spec, angle),
    lengthAt,
    angleAt,
    intersect,
  };
}

/**
 * Опорные точки дуги эллипса от `startAngle` до `endAngle` (по возрастанию
 * угла; `endAngle` может быть больше 2π). Число интервалов растёт с длиной
 * дуги, но ограничено: точки результата привязываются к сетке 0.5, и
 * слишком плотные опорные точки после привязки дают дрожание.
 */
export function ellipseArcPoints(
  geometry: EllipseGeometry,
  startAngle: number,
  endAngle: number,
  maxIntervals: number,
): ScenePoint[] {
  const arcLength = Math.max(
    0,
    geometry.lengthAt(endAngle) - geometry.lengthAt(startAngle),
  );
  const span = endAngle - startAngle;
  if (span <= EPSILON || arcLength <= EPSILON) return [];
  const intervals = Math.min(
    maxIntervals,
    Math.max(6, Math.ceil(arcLength / 0.55)),
  );
  const points: ScenePoint[] = [];
  for (let index = 0; index <= intervals; index += 1) {
    const angle = startAngle + (span * index) / intervals;
    points.push(geometry.pointAt(angle));
  }
  return points;
}

/** Углы двух концов дуги для интервала длин [start, end] на эллипсе. */
export function ellipseAnglesForLengths(
  geometry: EllipseGeometry,
  startLength: number,
  endLength: number,
): { startAngle: number; endAngle: number } {
  const startAngle = geometry.angleAt(startLength);
  let endAngle = geometry.angleAt(endLength);
  if (endAngle <= startAngle + EPSILON) endAngle += TWO_PI;
  return { startAngle, endAngle };
}
