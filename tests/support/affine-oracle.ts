import type {
  SceneArcPrimitive,
  SceneMatrix,
  ScenePathArcSegment,
  ScenePathContour,
  ScenePoint,
  ScenePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: AFFINE ORACLE (T4 CORPUS) ──────────────────────────────────
 * Независимая арифметика и сэмплирование мировых форм для аффинного корпуса
 * CSG и ножа. Оракул намеренно не импортирует `world-geometry`, CSG-ядро,
 * маппинг и нож: он сам переводит локальную параметрическую геометрию в мир
 * по `matrix` (`x' = a·x + c·y + e`, `y' = b·x + d·y + f`), сам считает
 * площадь (Green: точно для L/A, квадратура Гаусса для C), длину (квадратура
 * по параметру), AABB, membership (обратная матрица + локальный тест) и
 * проверяет параметры strict-дуг. Поэтому результат CSG/ножа сверяется с
 * независимой моделью, а не с той же функцией, что его построила.
 *
 * Только тесты: рантайм сюда не импортирует.
 */

export const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const EPS = 1e-9;
const HALF_TURN_DEG = 180;

// ─── Матрицы ────────────────────────────────────────────────────────────────

export const ORACLE_IDENTITY: SceneMatrix = [1, 0, 0, 1, 0, 0];

/** Округление как у валидатора v8: 1e-6, `-0 → 0`. */
function round6(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function matrixOf(values: SceneMatrix): SceneMatrix {
  return values.map(round6) as SceneMatrix;
}

/** Композиция `left ∘ right`: сначала `right`, затем `left`. */
export function matrixMul(left: SceneMatrix, right: SceneMatrix): SceneMatrix {
  const [a, b, c, d, e, f] = left;
  const [g, h, i, j, k, l] = right;
  return matrixOf([
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ]);
}

export function matrixTranslate(dx: number, dy: number): SceneMatrix {
  return matrixOf([1, 0, 0, 1, dx, dy]);
}

/** Поворот на `deg` градусов (положительный — по часовой в экранных y-вниз) вокруг `(cx, cy)`. */
export function matrixRotate(deg: number, cx = 0, cy = 0): SceneMatrix {
  const cos = Math.cos(deg * DEG);
  const sin = Math.sin(deg * DEG);
  return matrixOf([
    cos,
    sin,
    -sin,
    cos,
    cx - cos * cx + sin * cy,
    cy - sin * cx - cos * cy,
  ]);
}

export function matrixScale(
  sx: number,
  sy: number,
  cx = 0,
  cy = 0,
): SceneMatrix {
  return matrixOf([sx, 0, 0, sy, cx - sx * cx, cy - sy * cy]);
}

/** Наклон по X: `x' = x + k·(y − cy)`. */
export function matrixSkewX(k: number, cy = 0): SceneMatrix {
  return matrixOf([1, 0, k, 1, -k * cy, 0]);
}

/** Отражение по вертикальной оси `x = axis`. */
export function matrixReflectX(axis = 0): SceneMatrix {
  return matrixOf([-1, 0, 0, 1, 2 * axis, 0]);
}

/** Отражение по горизонтальной оси `y = axis`. */
export function matrixReflectY(axis = 0): SceneMatrix {
  return matrixOf([1, 0, 0, -1, 0, 2 * axis]);
}

/** Отражение относительно диагонали, проходящей через `(px, py)` под 45°. */
export function matrixReflectDiag(px = 0, py = 0): SceneMatrix {
  const shift = px - py;
  return matrixOf([0, 1, 1, 0, shift, -shift]);
}

export function matrixDet(matrix: SceneMatrix): number {
  return matrix[0] * matrix[3] - matrix[1] * matrix[2];
}

export function matrixInvert(matrix: SceneMatrix): SceneMatrix | null {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return null;
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * f - d * e) / det,
    (b * e - a * f) / det,
  ];
}

export function matrixMap(matrix: SceneMatrix, point: ScenePoint): ScenePoint {
  return {
    x: matrix[0] * point.x + matrix[2] * point.y + matrix[4],
    y: matrix[1] * point.x + matrix[3] * point.y + matrix[5],
  };
}

function matrixOfPrimitive(primitive: ScenePrimitive): SceneMatrix {
  return primitive.matrix ?? ORACLE_IDENTITY;
}

// ─── Локальные кривые: параметризация и SVG-дуги ───────────────────────────

interface EllipseFrame {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** Угол осей, радианы. */
  rotation: number;
}

interface LocalArc extends EllipseFrame {
  startAngle: number;
  /** Знаковый обход; положительный — к росту параметра (по часовой в y-вниз). */
  sweep: number;
}

function ellipsePoint(frame: EllipseFrame, angle: number): ScenePoint {
  const cosAngle = Math.cos(angle);
  const sinAngle = Math.sin(angle);
  const localX = frame.rx * cosAngle;
  const localY = frame.ry * sinAngle;
  const cosRotation = Math.cos(frame.rotation);
  const sinRotation = Math.sin(frame.rotation);
  return {
    x: frame.cx + localX * cosRotation - localY * sinRotation,
    y: frame.cy + localX * sinRotation + localY * cosRotation,
  };
}

function vectorAngle(ux: number, uy: number, vx: number, vy: number): number {
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
}

/**
 * SVG endpoint→center (F.6.5) для сегмента `A`: своя реализация, без
 * `svgArcCenter` из ядра. Возвращает `null`, если параметры не задают дугу.
 */
function svgArcGeometry(
  start: ScenePoint,
  segment: ScenePathArcSegment,
): LocalArc | null {
  const values = [
    start.x,
    start.y,
    segment.x,
    segment.y,
    segment.rx,
    segment.ry,
    segment.rotation,
  ];
  if (!values.every(Number.isFinite)) return null;
  let rx = Math.abs(segment.rx);
  let ry = Math.abs(segment.ry);
  if (rx <= 0 || ry <= 0) return null;
  if (Math.hypot(segment.x - start.x, segment.y - start.y) <= 1e-12) {
    return null;
  }
  const phi = segment.rotation * DEG;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx = (start.x - segment.x) / 2;
  const dy = (start.y - segment.y) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const sign = segment.largeArc === segment.sweep ? -1 : 1;
  const numerator =
    rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coefficient = sign * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (coefficient * rx * y1p) / ry;
  const cyp = (-coefficient * ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (start.x + segment.x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (start.y + segment.y) / 2;
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const startAngle = Math.atan2(uy, ux);
  let sweep = vectorAngle(ux, uy, vx, vy);
  if (!segment.sweep && sweep > 0) sweep -= TAU;
  if (segment.sweep && sweep < 0) sweep += TAU;
  return { cx, cy, rx, ry, rotation: phi, startAngle, sweep };
}

interface LocalCubic {
  p0: ScenePoint;
  c1: ScenePoint;
  c2: ScenePoint;
  end: ScenePoint;
}

function cubicPoint(cubic: LocalCubic, t: number): ScenePoint {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return {
    x: b0 * cubic.p0.x + b1 * cubic.c1.x + b2 * cubic.c2.x + b3 * cubic.end.x,
    y: b0 * cubic.p0.y + b1 * cubic.c1.y + b2 * cubic.c2.y + b3 * cubic.end.y,
  };
}

function cubicDerivative(cubic: LocalCubic, t: number): ScenePoint {
  const u = 1 - t;
  const d0 = 3 * u * u;
  const d1 = 6 * u * t;
  const d2 = 3 * t * t;
  return {
    x:
      d0 * (cubic.c1.x - cubic.p0.x) +
      d1 * (cubic.c2.x - cubic.c1.x) +
      d2 * (cubic.end.x - cubic.c2.x),
    y:
      d0 * (cubic.c1.y - cubic.p0.y) +
      d1 * (cubic.c2.y - cubic.c1.y) +
      d2 * (cubic.end.y - cubic.c2.y),
  };
}

// ─── Квадратура Гаусса: площадь C точна, длины — с запасом ──────────────────

// 8 узлов: интегрирует полиномы до степени 15, а подынтегральная функция
// площади кубики имеет степень 5 — площадь C получается точной.
const GL8_X = [
  -0.9602898564975363, -0.7966664774136267, -0.525532409916329,
  -0.1834346424956498, 0.1834346424956498, 0.525532409916329,
  0.7966664774136267, 0.9602898564975363,
];
const GL8_W = [
  0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362,
  0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763,
];

const GL16_X = [
  -0.9894009349916499, -0.9445750230732326, -0.8656312023878318,
  -0.755404408355003, -0.6178762444026438, -0.4580167776572274,
  -0.2816035507792589, -0.0950125098376374, 0.0950125098376374,
  0.2816035507792589, 0.4580167776572274, 0.6178762444026438, 0.755404408355003,
  0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
];
const GL16_W = [
  0.0271524594117541, 0.0622535239386479, 0.0951585116824928,
  0.1246289712555339, 0.1495959888165767, 0.1691565193950025,
  0.1826034150449236, 0.1894506104550685, 0.1894506104550685,
  0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
  0.1246289712555339, 0.0951585116824928, 0.0622535239386479,
  0.0271524594117541,
];

function integrate(
  fn: (t: number) => number,
  from: number,
  to: number,
  panels: number,
  nodes: readonly number[],
  weights: readonly number[],
): number {
  let total = 0;
  const step = (to - from) / panels;
  for (let panel = 0; panel < panels; panel += 1) {
    const left = from + panel * step;
    const mid = left + step / 2;
    const half = step / 2;
    let sum = 0;
    for (let index = 0; index < nodes.length; index += 1) {
      sum += weights[index] * fn(mid + half * nodes[index]);
    }
    total += sum * half;
  }
  return total;
}

// ─── Сэмплирование ──────────────────────────────────────────────────────────

export interface WorldPolyline {
  points: ScenePoint[];
  closed: boolean;
}

interface LocalPolyline {
  points: ScenePoint[];
  closed: boolean;
}

function localContourPolyline(
  contour: ScenePathContour,
  perCurve: number,
): LocalPolyline {
  const points: ScenePoint[] = [{ ...contour.start }];
  let previous = contour.start;
  for (const segment of contour.segments) {
    const target = { x: segment.x, y: segment.y };
    if (segment.type === 'L') {
      points.push(target);
    } else if (segment.type === 'C') {
      const cubic: LocalCubic = {
        p0: previous,
        c1: { x: segment.c1x, y: segment.c1y },
        c2: { x: segment.c2x, y: segment.c2y },
        end: target,
      };
      for (let index = 1; index <= perCurve; index += 1) {
        points.push(cubicPoint(cubic, index / perCurve));
      }
    } else {
      const arc = svgArcGeometry(previous, segment);
      if (!arc) throw new Error('оракул: A-сегмент не воспроизводится');
      for (let index = 1; index <= perCurve; index += 1) {
        points.push(
          ellipsePoint(arc, arc.startAngle + (arc.sweep * index) / perCurve),
        );
      }
    }
    previous = target;
  }
  return { points, closed: contour.closed };
}

function arcPrimitiveFrame(primitive: SceneArcPrimitive): EllipseFrame {
  return {
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
    rotation: 0,
  };
}

function arcPrimitivePolyline(
  primitive: SceneArcPrimitive,
  perCurve: number,
): LocalPolyline {
  const frame = arcPrimitiveFrame(primitive);
  const startAngle = primitive.start * DEG;
  const sweep = (primitive.end - primitive.start) * DEG;
  const points: ScenePoint[] = [];
  for (let index = 0; index <= perCurve; index += 1) {
    points.push(ellipsePoint(frame, startAngle + (sweep * index) / perCurve));
  }
  return { points, closed: primitive.closed };
}

/** Мировые полилинии примитива (границы/штрихи) по его `matrix`. */
export function oracleSampleWorld(
  primitive: ScenePrimitive,
  perCurve = 64,
): WorldPolyline[] {
  const matrix = matrixOfPrimitive(primitive);
  const map = (points: ScenePoint[], closed: boolean): WorldPolyline => ({
    points: points.map((point) => matrixMap(matrix, point)),
    closed,
  });
  if (primitive.kind === 'label') return [];
  if (primitive.kind === 'rect') {
    const { x, y, w, h } = primitive;
    return [
      map(
        [
          { x, y },
          { x: x + w, y },
          { x: x + w, y: y + h },
          { x, y: y + h },
        ],
        true,
      ),
    ];
  }
  if (primitive.kind === 'ellipse') {
    const frame: EllipseFrame = {
      cx: primitive.cx,
      cy: primitive.cy,
      rx: primitive.rx,
      ry: primitive.ry,
      rotation: 0,
    };
    const points: ScenePoint[] = [];
    for (let index = 0; index < perCurve; index += 1) {
      points.push(ellipsePoint(frame, (TAU * index) / perCurve));
    }
    return [map(points, true)];
  }
  if (primitive.kind === 'arc') {
    const local = arcPrimitivePolyline(primitive, perCurve);
    return [map(local.points, local.closed)];
  }
  if (primitive.kind === 'polygon') {
    const rings = [primitive.points, ...(primitive.holes ?? [])];
    return rings
      .filter((ring) => ring.length >= 2)
      .map((ring) => map(ring, true));
  }
  if (primitive.kind === 'polyline') {
    return [map(primitive.points, false)];
  }
  return primitive.contours.map((contour) =>
    map(localContourPolyline(contour, perCurve).points, contour.closed),
  );
}

function pointInRing(point: ScenePoint, ring: readonly ScenePoint[]): boolean {
  let inside = false;
  for (
    let index = 0, previous = ring.length - 1;
    index < ring.length;
    previous = index, index += 1
  ) {
    const a = ring[index];
    const b = ring[previous];
    if (a.y > point.y !== b.y > point.y) {
      const crossX = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
      if (point.x < crossX) inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(
  point: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= EPS * EPS)
    return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
  );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function distanceToPolylines(
  point: ScenePoint,
  polylines: readonly WorldPolyline[],
): number {
  let best = Infinity;
  for (const { points, closed } of polylines) {
    const count = closed ? points.length : points.length - 1;
    for (let index = 0; index < count; index += 1) {
      const distance = distanceToSegment(
        point,
        points[index],
        points[(index + 1) % points.length],
      );
      if (distance < best) best = distance;
    }
  }
  return best;
}

/** Расстояние от мировой точки до границы примитива (по сэмплам). */
export function oracleDistanceToBoundary(
  primitive: ScenePrimitive,
  worldPoint: ScenePoint,
  perCurve = 96,
): number {
  return distanceToPolylines(
    worldPoint,
    oracleSampleWorld(primitive, perCurve),
  );
}

/** Мировой AABB примитива по сэмплам границы (не аналитика). */
export function oracleBounds(primitive: ScenePrimitive): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { points } of oracleSampleWorld(primitive, 256)) {
    for (const point of points) {
      if (point.x < minX) minX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.x > maxX) maxX = point.x;
      if (point.y > maxY) maxY = point.y;
    }
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Мировой membership: обратная матрица переводит точку в локаль и там
 * применяется простой тест (rect/ellipse/polygon/closed arc/path evenodd).
 * Точки в тестах берутся вдали от границы — дискретизация дуг/кубик влияет
 * только на толщину границы, не на ответ.
 */
export function oracleContainsPoint(
  primitive: ScenePrimitive,
  worldPoint: ScenePoint,
): boolean {
  if (primitive.kind === 'label' || primitive.kind === 'polyline') return false;
  const inverse = matrixInvert(matrixOfPrimitive(primitive));
  if (!inverse) return false;
  const local = matrixMap(inverse, worldPoint);
  if (primitive.kind === 'rect') {
    return (
      local.x >= primitive.x - EPS &&
      local.x <= primitive.x + primitive.w + EPS &&
      local.y >= primitive.y - EPS &&
      local.y <= primitive.y + primitive.h + EPS
    );
  }
  if (primitive.kind === 'ellipse') {
    const u = (local.x - primitive.cx) / primitive.rx;
    const v = (local.y - primitive.cy) / primitive.ry;
    return u * u + v * v <= 1 + 1e-9;
  }
  if (primitive.kind === 'arc') {
    if (!primitive.closed) return false;
    const polyline = arcPrimitivePolyline(primitive, 256);
    return pointInRing(local, polyline.points);
  }
  if (primitive.kind === 'polygon') {
    let inside = false;
    const rings = [primitive.points, ...(primitive.holes ?? [])];
    for (const ring of rings) {
      if (ring.length >= 3 && pointInRing(local, ring)) inside = !inside;
    }
    return inside;
  }
  let inside = false;
  for (const contour of primitive.contours) {
    if (!contour.closed) continue;
    const polyline = localContourPolyline(contour, 160);
    if (polyline.points.length >= 3 && pointInRing(local, polyline.points)) {
      inside = !inside;
    }
  }
  return inside;
}

// ─── Площадь и длина ────────────────────────────────────────────────────────

function lineGreen(a: ScenePoint, b: ScenePoint): number {
  return 0.5 * (a.x * b.y - a.y * b.x);
}

/**
 * Вклад дуги в `∮ (x dy − y dx)/2`: `det(C, p1 − p0) + rx·ry·Δψ`
 * (поворот осей не меняет определитель). Точно для любого эллипса.
 */
function arcGreen(arc: LocalArc): number {
  const start = ellipsePoint(arc, arc.startAngle);
  const end = ellipsePoint(arc, arc.startAngle + arc.sweep);
  const center: ScenePoint = { x: arc.cx, y: arc.cy };
  const cross = center.x * (end.y - start.y) - center.y * (end.x - start.x);
  return 0.5 * (cross + arc.rx * arc.ry * arc.sweep);
}

function cubicGreen(cubic: LocalCubic): number {
  return (
    0.5 *
    integrate(
      (t) => {
        const point = cubicPoint(cubic, t);
        const derivative = cubicDerivative(cubic, t);
        return point.x * derivative.y - point.y * derivative.x;
      },
      0,
      1,
      1,
      GL8_X,
      GL8_W,
    )
  );
}

function localContourSignedArea(contour: ScenePathContour): number {
  let total = 0;
  let previous = contour.start;
  for (const segment of contour.segments) {
    const target = { x: segment.x, y: segment.y };
    if (segment.type === 'L') {
      total += lineGreen(previous, target);
    } else if (segment.type === 'C') {
      total += cubicGreen({
        p0: previous,
        c1: { x: segment.c1x, y: segment.c1y },
        c2: { x: segment.c2x, y: segment.c2y },
        end: target,
      });
    } else {
      const arc = svgArcGeometry(previous, segment);
      if (!arc) throw new Error('оракул: A-сегмент не воспроизводится');
      total += arcGreen(arc);
    }
    previous = target;
  }
  if (
    contour.closed &&
    Math.hypot(previous.x - contour.start.x, previous.y - contour.start.y) > EPS
  ) {
    total += lineGreen(previous, contour.start);
  }
  return total;
}

function ringSignedArea(ring: readonly ScenePoint[]): number {
  let total = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    total += 0.5 * (a.x * b.y - a.y * b.x);
  }
  return total;
}

/**
 * Мировая площадь заливки. Локальная площадь умножается на `|det M|` — это
 * точное свойство аффинного образа; для `path` вложенность считается
 * evenodd по глубине контуров.
 */
export function oracleArea(primitive: ScenePrimitive): number {
  if (primitive.kind === 'label' || primitive.kind === 'polyline') return 0;
  const scale = Math.abs(matrixDet(matrixOfPrimitive(primitive)));
  if (primitive.kind === 'rect') return primitive.w * primitive.h * scale;
  if (primitive.kind === 'ellipse') {
    return Math.PI * primitive.rx * primitive.ry * scale;
  }
  if (primitive.kind === 'arc') {
    if (!primitive.closed) return 0;
    const arc: LocalArc = {
      ...arcPrimitiveFrame(primitive),
      startAngle: primitive.start * DEG,
      sweep: (primitive.end - primitive.start) * DEG,
    };
    const start = ellipsePoint(arc, arc.startAngle);
    const end = ellipsePoint(arc, arc.startAngle + arc.sweep);
    return Math.abs(arcGreen(arc) + lineGreen(end, start)) * scale;
  }
  if (primitive.kind === 'polygon') {
    const outer = Math.abs(ringSignedArea(primitive.points));
    const holes = (primitive.holes ?? []).reduce(
      (sum, hole) => sum + Math.abs(ringSignedArea(hole)),
      0,
    );
    return Math.max(0, outer - holes) * scale;
  }
  const closed = primitive.contours.filter((contour) => contour.closed);
  const entries = closed.map((contour) => {
    const polyline = localContourPolyline(contour, 96);
    return {
      area: Math.abs(localContourSignedArea(contour)),
      ring: polyline.points,
      marker: polyline.points[0],
    };
  });
  let total = 0;
  for (let index = 0; index < entries.length; index += 1) {
    let depth = 0;
    for (let other = 0; other < entries.length; other += 1) {
      if (other === index) continue;
      const ring = entries[other].ring;
      if (ring.length >= 3 && pointInRing(entries[index].marker, ring)) {
        depth += 1;
      }
    }
    total += depth % 2 === 0 ? entries[index].area : -entries[index].area;
  }
  return Math.abs(total) * scale;
}

/** Суммарная мировая площадь набора заливок. */
export function oracleTotalArea(primitives: readonly ScenePrimitive[]): number {
  return primitives.reduce((sum, primitive) => sum + oracleArea(primitive), 0);
}

/** Скорость мировой параметризации эллипса `C + R(rot)·(rx cos t, ry sin t)`. */
function ellipseWorldSpeed(
  frame: EllipseFrame,
  matrix: SceneMatrix,
  t: number,
): number {
  const sin = Math.sin(t);
  const cos = Math.cos(t);
  const cosRotation = Math.cos(frame.rotation);
  const sinRotation = Math.sin(frame.rotation);
  const localX = -frame.rx * sin;
  const localY = frame.ry * cos;
  const dx = localX * cosRotation - localY * sinRotation;
  const dy = localX * sinRotation + localY * cosRotation;
  return Math.hypot(
    matrix[0] * dx + matrix[2] * dy,
    matrix[1] * dx + matrix[3] * dy,
  );
}

function cubicWorldSpeed(
  cubic: LocalCubic,
  matrix: SceneMatrix,
  t: number,
): number {
  const derivative = cubicDerivative(cubic, t);
  return Math.hypot(
    matrix[0] * derivative.x + matrix[2] * derivative.y,
    matrix[1] * derivative.x + matrix[3] * derivative.y,
  );
}

/** Длина мировой дуги эллипса-примитива между углами (градусы, по возрастанию). */
export function oracleEllipseArcLength(
  frame: { cx: number; cy: number; rx: number; ry: number },
  matrix: SceneMatrix,
  fromDeg: number,
  toDeg: number,
): number {
  const ellipse: EllipseFrame = { ...frame, rotation: 0 };
  return integrate(
    (t) => ellipseWorldSpeed(ellipse, matrix, t),
    fromDeg * DEG,
    toDeg * DEG,
    8,
    GL16_X,
    GL16_W,
  );
}

/**
 * Угол (градусы) на мировой дуге эллипса, отстоящий от `fromDeg` на
 * `distance` клеток по длине дуги в направлении `direction` (+1 — рост
 * параметра, −1 — убывание). Нужен для точных концов проёма «Окна».
 */
export function oracleAngleAtArcLength(
  frame: { cx: number; cy: number; rx: number; ry: number },
  matrix: SceneMatrix,
  fromDeg: number,
  distance: number,
  direction: 1 | -1 = 1,
): number {
  const ellipse: EllipseFrame = { ...frame, rotation: 0 };
  const start = fromDeg * DEG;
  const lengthTo = (delta: number): number =>
    integrate(
      (u) => ellipseWorldSpeed(ellipse, matrix, start + direction * u),
      0,
      delta,
      8,
      GL16_X,
      GL16_W,
    );
  if (distance <= 0) return fromDeg;
  let high = 0.25;
  while (lengthTo(high) < distance && high < TAU * 4) high *= 2;
  let low = 0;
  for (let step = 0; step < 80; step += 1) {
    const mid = (low + high) / 2;
    if (lengthTo(mid) < distance) low = mid;
    else high = mid;
  }
  return fromDeg + (direction * ((low + high) / 2) * HALF_TURN_DEG) / Math.PI;
}

/**
 * Мировая длина штриха/периметра: L — точно, A — интеграл по параметру,
 * C — квадратура по скорости; замкнутые контуры `path`/`arc` включают
 * замыкающую хорду.
 */
export function oracleBoundaryLength(primitive: ScenePrimitive): number {
  const matrix = matrixOfPrimitive(primitive);
  const map = (point: ScenePoint): ScenePoint => matrixMap(matrix, point);
  const worldDistance = (a: ScenePoint, b: ScenePoint): number =>
    Math.hypot(map(a).x - map(b).x, map(a).y - map(b).y);
  if (primitive.kind === 'label') return 0;
  if (primitive.kind === 'rect') {
    return (
      2 *
      (primitive.w * worldDistance({ x: 0, y: 0 }, { x: 1, y: 0 }) +
        primitive.h * worldDistance({ x: 0, y: 0 }, { x: 0, y: 1 }))
    );
  }
  if (primitive.kind === 'ellipse') {
    const frame: EllipseFrame = {
      cx: primitive.cx,
      cy: primitive.cy,
      rx: primitive.rx,
      ry: primitive.ry,
      rotation: 0,
    };
    return integrate(
      (t) => ellipseWorldSpeed(frame, matrix, t),
      0,
      TAU,
      16,
      GL16_X,
      GL16_W,
    );
  }
  if (primitive.kind === 'arc') {
    const frame = arcPrimitiveFrame(primitive);
    const start = primitive.start * DEG;
    const end = primitive.end * DEG;
    const arcLength = integrate(
      (t) => ellipseWorldSpeed(frame, matrix, t),
      start,
      end,
      16,
      GL16_X,
      GL16_W,
    );
    if (!primitive.closed) return arcLength;
    const from = map(ellipsePoint(frame, start));
    const to = map(ellipsePoint(frame, end));
    return arcLength + Math.hypot(to.x - from.x, to.y - from.y);
  }
  if (primitive.kind === 'polygon') {
    const ringLength = (ring: readonly ScenePoint[]): number => {
      let total = 0;
      for (let index = 0; index < ring.length; index += 1) {
        total += worldDistance(ring[index], ring[(index + 1) % ring.length]);
      }
      return total;
    };
    return (
      ringLength(primitive.points) +
      (primitive.holes ?? []).reduce((sum, hole) => sum + ringLength(hole), 0)
    );
  }
  if (primitive.kind === 'polyline') {
    let total = 0;
    for (let index = 1; index < primitive.points.length; index += 1) {
      total += worldDistance(
        primitive.points[index - 1],
        primitive.points[index],
      );
    }
    return total;
  }
  let total = 0;
  for (const contour of primitive.contours) {
    let previous = contour.start;
    for (const segment of contour.segments) {
      const target = { x: segment.x, y: segment.y };
      if (segment.type === 'L') {
        total += worldDistance(previous, target);
      } else if (segment.type === 'C') {
        total += integrate(
          (t) =>
            cubicWorldSpeed(
              {
                p0: previous,
                c1: { x: segment.c1x, y: segment.c1y },
                c2: { x: segment.c2x, y: segment.c2y },
                end: target,
              },
              matrix,
              t,
            ),
          0,
          1,
          8,
          GL16_X,
          GL16_W,
        );
      } else {
        const arc = svgArcGeometry(previous, segment);
        if (!arc) throw new Error('оракул: A-сегмент не воспроизводится');
        total += integrate(
          (t) => ellipseWorldSpeed(arc, matrix, t),
          arc.startAngle,
          arc.startAngle + arc.sweep,
          8,
          GL16_X,
          GL16_W,
        );
      }
      previous = target;
    }
    if (
      contour.closed &&
      Math.hypot(previous.x - contour.start.x, previous.y - contour.start.y) >
        EPS
    ) {
      total += worldDistance(previous, contour.start);
    }
  }
  return total;
}

// ─── Strict-дуги и принадлежность результата операнду ───────────────────────

export interface LocalEllipseImage extends EllipseFrame {
  startAngle: number;
  sweep: number;
  full: boolean;
}

/** Эллипсы локальной геометрии операнда: `ellipse`, `arc`, `A`-сегменты `path`. */
export function oracleLocalEllipseImages(
  primitive: ScenePrimitive,
): LocalEllipseImage[] {
  if (primitive.kind === 'ellipse') {
    return [
      {
        cx: primitive.cx,
        cy: primitive.cy,
        rx: primitive.rx,
        ry: primitive.ry,
        rotation: 0,
        startAngle: 0,
        sweep: TAU,
        full: true,
      },
    ];
  }
  if (primitive.kind === 'arc') {
    return [
      {
        ...arcPrimitiveFrame(primitive),
        startAngle: primitive.start * DEG,
        sweep: (primitive.end - primitive.start) * DEG,
        full: false,
      },
    ];
  }
  if (primitive.kind !== 'path') return [];
  const images: LocalEllipseImage[] = [];
  for (const contour of primitive.contours) {
    let previous = contour.start;
    for (const segment of contour.segments) {
      if (segment.type === 'A') {
        const arc = svgArcGeometry(previous, segment);
        if (arc) images.push({ ...arc, full: false });
      }
      previous = { x: segment.x, y: segment.y };
    }
  }
  return images;
}

/** Мировые сэмплы эллиптических частей примитива (без L/C и хорд). */
export function oracleEllipticSamples(
  primitive: ScenePrimitive,
  perCurve = 48,
): ScenePoint[] {
  const matrix = matrixOfPrimitive(primitive);
  const map = (point: ScenePoint): ScenePoint => matrixMap(matrix, point);
  if (primitive.kind === 'ellipse') {
    const frame: EllipseFrame = {
      cx: primitive.cx,
      cy: primitive.cy,
      rx: primitive.rx,
      ry: primitive.ry,
      rotation: 0,
    };
    const points: ScenePoint[] = [];
    for (let index = 0; index < perCurve; index += 1) {
      points.push(map(ellipsePoint(frame, (TAU * index) / perCurve)));
    }
    return points;
  }
  if (primitive.kind === 'arc') {
    const frame = arcPrimitiveFrame(primitive);
    const startAngle = primitive.start * DEG;
    const sweep = (primitive.end - primitive.start) * DEG;
    const points: ScenePoint[] = [];
    for (let index = 0; index <= perCurve; index += 1) {
      points.push(
        map(ellipsePoint(frame, startAngle + (sweep * index) / perCurve)),
      );
    }
    return points;
  }
  if (primitive.kind !== 'path') return [];
  const points: ScenePoint[] = [];
  for (const contour of primitive.contours) {
    let previous = contour.start;
    for (const segment of contour.segments) {
      if (segment.type === 'A') {
        const arc = svgArcGeometry(previous, segment);
        if (!arc)
          throw new Error('оракул: A-сегмент результата не воспроизводится');
        for (let index = 0; index <= perCurve; index += 1) {
          points.push(
            map(
              ellipsePoint(
                arc,
                arc.startAngle + (arc.sweep * index) / perCurve,
              ),
            ),
          );
        }
      }
      previous = { x: segment.x, y: segment.y };
    }
  }
  return points;
}

export interface EllipticDeviation {
  samples: number;
  maxResidual: number;
  outOfRange: number;
}

/**
 * Отклонение эллиптических частей результата от мировых образов переданных
 * локальных эллипсов операнда. `residual = |(u/rx)² + (v/ry)² − 1|` в
 * локальных осях операнда (после `M⁻¹`); для дуг дополнительно проверяется,
 * что локальный угол лежит в диапазоне дуги операнда — так ловятся неверные
 * `largeArc`/`sweep`/`rotation` и «чужая половина» эллипса.
 */
export function oracleEllipticDeviation(
  primitives: readonly ScenePrimitive[],
  images: readonly LocalEllipseImage[],
  matrix: SceneMatrix,
  options: { angleTolerance?: number; perCurve?: number } = {},
): EllipticDeviation {
  const angleTolerance = options.angleTolerance ?? 1e-3;
  const perCurve = options.perCurve ?? 48;
  const inverse = matrixInvert(matrix);
  if (!inverse) throw new Error('оракул: матрица необратима');
  let samples = 0;
  let maxResidual = 0;
  let outOfRange = 0;
  for (const primitive of primitives) {
    for (const worldPoint of oracleEllipticSamples(primitive, perCurve)) {
      samples += 1;
      const local = matrixMap(inverse, worldPoint);
      let bestInRange = Infinity;
      let bestAny = Infinity;
      for (const image of images) {
        const dx = local.x - image.cx;
        const dy = local.y - image.cy;
        const cosRotation = Math.cos(image.rotation);
        const sinRotation = Math.sin(image.rotation);
        const u = dx * cosRotation + dy * sinRotation;
        const v = -dx * sinRotation + dy * cosRotation;
        const residual = Math.abs(
          (u * u) / (image.rx * image.rx) + (v * v) / (image.ry * image.ry) - 1,
        );
        if (residual < bestAny) bestAny = residual;
        const angle = Math.atan2(v / image.ry, u / image.rx);
        let inRange = true;
        if (!image.full) {
          // Допуск с обеих сторон стыка: сэмпл ровно в конце/начале дуги из-за
          // шума плавающей точки может оказаться на 1e-12 «до» старта, и
          // наивный mod превратил бы его в 2π — это не выход из диапазона.
          const raw =
            image.sweep >= 0
              ? angle - image.startAngle
              : image.startAngle - angle;
          const delta = ((raw % TAU) + TAU) % TAU;
          const span = Math.abs(image.sweep);
          inRange =
            delta <= span + angleTolerance || TAU - delta <= angleTolerance;
        }
        if (inRange && residual < bestInRange) bestInRange = residual;
      }
      if (bestInRange === Infinity) {
        outOfRange += 1;
        if (bestAny > maxResidual) maxResidual = bestAny;
      } else if (bestInRange > maxResidual) {
        maxResidual = bestInRange;
      }
    }
  }
  return { samples, maxResidual, outOfRange };
}

/** Локальные кубики операнда (`path` с `C`). */
export function oracleLocalCubics(primitive: ScenePrimitive): LocalCubic[] {
  if (primitive.kind !== 'path') return [];
  const cubics: LocalCubic[] = [];
  for (const contour of primitive.contours) {
    let previous = contour.start;
    for (const segment of contour.segments) {
      if (segment.type === 'C') {
        cubics.push({
          p0: previous,
          c1: { x: segment.c1x, y: segment.c1y },
          c2: { x: segment.c2x, y: segment.c2y },
          end: { x: segment.x, y: segment.y },
        });
      }
      previous = { x: segment.x, y: segment.y };
    }
  }
  return cubics;
}

function distanceToCubic(point: ScenePoint, cubic: LocalCubic): number {
  const coarse = 128;
  let bestT = 0;
  let bestDistance = Infinity;
  for (let index = 0; index <= coarse; index += 1) {
    const t = index / coarse;
    const candidate = cubicPoint(cubic, t);
    const distance = Math.hypot(point.x - candidate.x, point.y - candidate.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestT = t;
    }
  }
  let low = Math.max(0, bestT - 1 / coarse);
  let high = Math.min(1, bestT + 1 / coarse);
  for (let step = 0; step < 40; step += 1) {
    const m1 = low + (high - low) * 0.382;
    const m2 = low + (high - low) * 0.618;
    const a = cubicPoint(cubic, m1);
    const b = cubicPoint(cubic, m2);
    if (
      Math.hypot(point.x - a.x, point.y - a.y) <
      Math.hypot(point.x - b.x, point.y - b.y)
    ) {
      high = m2;
    } else {
      low = m1;
    }
  }
  const refined = cubicPoint(cubic, (low + high) / 2);
  return Math.min(
    bestDistance,
    Math.hypot(point.x - refined.x, point.y - refined.y),
  );
}

export interface CubicDeviation {
  samples: number;
  maxDistance: number;
  cubics: number;
}

/**
 * Отклонение `C`-сегментов результата от кубик операнда (в локальных
 * координатах операнда, после `M⁻¹`): de Casteljau-подкуски обязаны лежать
 * на исходных кубиках, а не на 32-угольнике.
 */
export function oracleCubicDeviation(
  primitives: readonly ScenePrimitive[],
  operandCubics: readonly LocalCubic[],
  matrix: SceneMatrix,
): CubicDeviation {
  const inverse = matrixInvert(matrix);
  if (!inverse) throw new Error('оракул: матрица необратима');
  let samples = 0;
  let maxDistance = 0;
  let cubics = 0;
  for (const primitive of primitives) {
    if (primitive.kind !== 'path') continue;
    const primitiveMatrix = matrixOfPrimitive(primitive);
    for (const contour of primitive.contours) {
      let previous = contour.start;
      for (const segment of contour.segments) {
        const target = { x: segment.x, y: segment.y };
        if (segment.type === 'C') {
          cubics += 1;
          const resultCubic: LocalCubic = {
            p0: previous,
            c1: { x: segment.c1x, y: segment.c1y },
            c2: { x: segment.c2x, y: segment.c2y },
            end: target,
          };
          for (let index = 0; index <= 24; index += 1) {
            const world = matrixMap(
              primitiveMatrix,
              cubicPoint(resultCubic, index / 24),
            );
            const local = matrixMap(inverse, world);
            let nearest = Infinity;
            for (const operandCubic of operandCubics) {
              const distance = distanceToCubic(local, operandCubic);
              if (distance < nearest) nearest = distance;
            }
            samples += 1;
            if (nearest > maxDistance) maxDistance = nearest;
          }
        }
        previous = target;
      }
    }
  }
  return { samples, maxDistance, cubics };
}

export interface StrictArcReport {
  arcs: number;
  cubics: number;
  lines: number;
  ellipses: number;
  arcPrimitives: number;
  polygons: number;
  polygonPoints: number;
  violations: string[];
}

/**
 * Аудит strict-дуг результата: только `A`/`C`/`L`/`ellipse`/`arc` (не
 * 32-угольник), `rx ≥ ry`, `rotation ∈ [0, 180)`, флаги булевы, а SVG-параметры
 * `A` восстанавливают ту же дугу (наши собственные сэмплы совпадают с концами).
 */
export function oracleStrictArcReport(
  primitives: readonly ScenePrimitive[],
): StrictArcReport {
  const report: StrictArcReport = {
    arcs: 0,
    cubics: 0,
    lines: 0,
    ellipses: 0,
    arcPrimitives: 0,
    polygons: 0,
    polygonPoints: 0,
    violations: [],
  };
  for (const primitive of primitives) {
    if (primitive.kind === 'ellipse') {
      report.ellipses += 1;
      if (primitive.matrix) {
        report.violations.push(`${primitive.id}: матрица у результата`);
      }
      continue;
    }
    if (primitive.kind === 'arc') {
      report.arcPrimitives += 1;
      if (primitive.matrix) {
        report.violations.push(`${primitive.id}: матрица у результата`);
      }
      if (!(primitive.rx > 0 && primitive.ry > 0)) {
        report.violations.push(`${primitive.id}: радиусы arc не положительны`);
      }
      if (
        !(primitive.start >= 0 && primitive.start < 360) ||
        !(
          primitive.end > primitive.start &&
          primitive.end < primitive.start + 360
        )
      ) {
        report.violations.push(
          `${primitive.id}: углы arc вне канона (${primitive.start}…${primitive.end})`,
        );
      }
      continue;
    }
    if (primitive.kind === 'polygon') {
      report.polygons += 1;
      report.polygonPoints +=
        primitive.points.length +
        (primitive.holes ?? []).reduce((sum, hole) => sum + hole.length, 0);
      if (primitive.matrix) {
        report.violations.push(`${primitive.id}: матрица у результата`);
      }
      continue;
    }
    if (primitive.kind !== 'path') continue;
    if (primitive.matrix) {
      report.violations.push(`${primitive.id}: матрица у результата`);
    }
    for (const contour of primitive.contours) {
      let previous: ScenePoint = contour.start;
      for (const segment of contour.segments) {
        if (segment.type === 'A') {
          report.arcs += 1;
          if (!(segment.rx > 0 && segment.ry > 0)) {
            report.violations.push(`${primitive.id}: rx/ry ≤ 0`);
          }
          if (segment.rx < segment.ry - 1e-9) {
            report.violations.push(
              `${primitive.id}: rx < ry (${segment.rx} < ${segment.ry})`,
            );
          }
          if (!(segment.rotation >= 0 && segment.rotation < 180)) {
            report.violations.push(
              `${primitive.id}: rotation ${segment.rotation} вне [0, 180)`,
            );
          }
          if (
            typeof segment.largeArc !== 'boolean' ||
            typeof segment.sweep !== 'boolean'
          ) {
            report.violations.push(`${primitive.id}: флаги A не булевы`);
          }
          const arc = svgArcGeometry(previous, segment);
          if (!arc) {
            report.violations.push(
              `${primitive.id}: A не восстанавливается SVG-параметрами`,
            );
          } else {
            const first = ellipsePoint(arc, arc.startAngle);
            const last = ellipsePoint(arc, arc.startAngle + arc.sweep);
            if (
              Math.hypot(first.x - previous.x, first.y - previous.y) > 1e-5 ||
              Math.hypot(last.x - segment.x, last.y - segment.y) > 1e-5
            ) {
              report.violations.push(
                `${primitive.id}: сэмплы A не совпадают с концами`,
              );
            }
          }
        } else if (segment.type === 'C') {
          report.cubics += 1;
        } else {
          report.lines += 1;
        }
        previous = { x: segment.x, y: segment.y };
      }
    }
  }
  return report;
}

// ─── Концы/вершины результата (для ножа) ────────────────────────────────────

/** Открытые концы штриха (`arc`/`polyline`/открытый `path`); у заливок — null. */
export function oracleOpenEndpoints(
  primitive: ScenePrimitive,
): { start: ScenePoint; end: ScenePoint } | null {
  const matrix = matrixOfPrimitive(primitive);
  const map = (point: ScenePoint): ScenePoint => matrixMap(matrix, point);
  if (primitive.kind === 'polyline') {
    if (primitive.points.length < 2) return null;
    return {
      start: map(primitive.points[0]),
      end: map(primitive.points[primitive.points.length - 1]),
    };
  }
  if (primitive.kind === 'arc') {
    if (primitive.closed) return null;
    const frame = arcPrimitiveFrame(primitive);
    return {
      start: map(ellipsePoint(frame, primitive.start * DEG)),
      end: map(ellipsePoint(frame, primitive.end * DEG)),
    };
  }
  if (primitive.kind === 'path') {
    if (primitive.contours.length !== 1) return null;
    const contour = primitive.contours[0];
    if (contour.closed || contour.segments.length === 0) return null;
    const last = contour.segments[contour.segments.length - 1];
    return { start: map(contour.start), end: map({ x: last.x, y: last.y }) };
  }
  return null;
}

/** Мировые вершины границы: углы/точки/концы сегментов (без сэмплов дуг). */
export function oracleBoundaryVertices(
  primitive: ScenePrimitive,
): ScenePoint[] {
  const matrix = matrixOfPrimitive(primitive);
  const map = (point: ScenePoint): ScenePoint => matrixMap(matrix, point);
  if (primitive.kind === 'rect') {
    const { x, y, w, h } = primitive;
    return [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ].map(map);
  }
  if (primitive.kind === 'polygon') {
    return [...primitive.points, ...(primitive.holes ?? []).flat()].map(map);
  }
  if (primitive.kind === 'polyline') return primitive.points.map(map);
  if (primitive.kind === 'arc') {
    const frame = arcPrimitiveFrame(primitive);
    return [
      map(ellipsePoint(frame, primitive.start * DEG)),
      map(ellipsePoint(frame, primitive.end * DEG)),
    ];
  }
  if (primitive.kind === 'path') {
    return primitive.contours.flatMap((contour) =>
      [contour.start, ...contour.segments].map((point) =>
        map({ x: point.x, y: point.y }),
      ),
    );
  }
  return [];
}

/**
 * Точка на границе примитива на расстоянии `distance` (клетки мира) от
 * `start` вдоль контура: нужно для точных концов проёма «Окна», когда длина
 * считается по мировой дуге/периметру, а не по локальному углу. Для
 * замкнутого контура шаг идёт с заворотом, для открытого — обрезается концом.
 */
export function oracleWalkBoundary(
  primitive: ScenePrimitive,
  start: ScenePoint,
  distance: number,
  direction: 1 | -1 = 1,
  perCurve = 512,
): ScenePoint {
  const polylines = oracleSampleWorld(primitive, perCurve);
  let best: {
    points: ScenePoint[];
    closed: boolean;
    gap: number;
    offset: number;
    length: number;
  } | null = null;
  for (const { points, closed } of polylines) {
    const count = closed ? points.length : points.length - 1;
    if (count <= 0) continue;
    let cumulative = 0;
    let nearest = Infinity;
    let nearestOffset = 0;
    for (let index = 0; index < count; index += 1) {
      const a = points[index];
      const b = points[(index + 1) % points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length > EPS) {
        const t = Math.max(
          0,
          Math.min(
            1,
            ((start.x - a.x) * dx + (start.y - a.y) * dy) / (length * length),
          ),
        );
        const gap = Math.hypot(
          start.x - (a.x + t * dx),
          start.y - (a.y + t * dy),
        );
        if (gap < nearest) {
          nearest = gap;
          nearestOffset = cumulative + t * length;
        }
      }
      cumulative += length;
    }
    if (best === null || nearest < best.gap) {
      best = {
        points,
        closed,
        gap: nearest,
        offset: nearestOffset,
        length: cumulative,
      };
    }
  }
  if (!best) throw new Error('оракул: у примитива нет границы');
  let target = best.offset + distance * direction;
  if (best.closed) {
    target = ((target % best.length) + best.length) % best.length;
  } else {
    target = Math.max(0, Math.min(best.length, target));
  }
  let remaining = target;
  const count = best.closed ? best.points.length : best.points.length - 1;
  for (let index = 0; index < count; index += 1) {
    const a = best.points[index];
    const b = best.points[(index + 1) % best.points.length];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length <= EPS) continue;
    if (remaining <= length + EPS) {
      const t = Math.max(0, Math.min(1, remaining / length));
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    remaining -= length;
  }
  return best.closed ? best.points[0] : best.points[best.points.length - 1];
}

// ─── Предикат булевой операции и пробы формы ────────────────────────────────

/** Ожидаемое членство в результате булевой операции (операнды — как в сцене). */
export function oracleBooleanMembership(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  worldPoint: ScenePoint,
): boolean {
  if (kind === 'merge') {
    return operands.some((operand) => oracleContainsPoint(operand, worldPoint));
  }
  const [base, ...others] = operands;
  if (!base || !oracleContainsPoint(base, worldPoint)) return false;
  return !others.some((operand) => oracleContainsPoint(operand, worldPoint));
}

/** Членство в объединении результатных фигур (результат CSG — заливки). */
export function oracleResultMembership(
  result: readonly ScenePrimitive[],
  worldPoint: ScenePoint,
): boolean {
  return result.some((primitive) => oracleContainsPoint(primitive, worldPoint));
}

export interface FormProbe {
  point: ScenePoint;
  expected: boolean;
}

/**
 * Детерминированные мировые пробы для проверки формы: сетка с шагом `step`
 * по AABB операндов; точки ближе `margin` к границе любого операнда
 * отбрасываются (там membership неоднозначен), поэтому сравнение точно.
 */
export function oracleBooleanProbes(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  options: {
    step?: number;
    margin?: number;
    perCurve?: number;
    pad?: number;
  } = {},
): FormProbe[] {
  const step = options.step ?? 0.75;
  const margin = options.margin ?? 0.3;
  const perCurve = options.perCurve ?? 96;
  // Пробы выходят за AABB операндов: иначе «лишняя» часть результата снаружи
  // не была бы замечена сравнением membership.
  const pad = options.pad ?? 1.5;
  const boundaries = operands.map((operand) =>
    oracleSampleWorld(operand, perCurve),
  );
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const polylines of boundaries) {
    for (const { points } of polylines) {
      for (const point of points) {
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
      }
    }
  }
  const probes: FormProbe[] = [];
  const fromX = Math.ceil((minX - pad) / step) * step;
  const fromY = Math.ceil((minY - pad) / step) * step;
  for (let x = fromX; x <= maxX + pad; x += step) {
    for (let y = fromY; y <= maxY + pad; y += step) {
      const point = { x, y };
      const nearBoundary = boundaries.some(
        (polylines) => distanceToPolylines(point, polylines) < margin,
      );
      if (nearBoundary) continue;
      probes.push({
        point,
        expected: oracleBooleanMembership(kind, operands, point),
      });
    }
  }
  return probes;
}

/**
 * Несовпадения формы результата с предикатом операции: для каждой пробы
 * сравнивает membership результата (по оракулу) с ожидаемым. Пустой массив —
 * форма совпала на всех пробах.
 */
export function oracleFormMismatches(
  kind: 'merge' | 'subtract',
  operands: readonly ScenePrimitive[],
  result: readonly ScenePrimitive[],
  options: { step?: number; margin?: number; perCurve?: number } = {},
): FormProbe[] {
  return oracleBooleanProbes(kind, operands, options).filter(
    (probe) => oracleResultMembership(result, probe.point) !== probe.expected,
  );
}

/** Минимальное расстояние от точки до набора мировых вершин. */
export function oracleMinDistanceToVertices(
  point: ScenePoint,
  vertices: readonly ScenePoint[],
): number {
  let best = Infinity;
  for (const vertex of vertices) {
    const distance = Math.hypot(point.x - vertex.x, point.y - vertex.y);
    if (distance < best) best = distance;
  }
  return best;
}
