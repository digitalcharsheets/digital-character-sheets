import type { ScenePoint } from '../../model';
import { crossSegmentWithLine } from './intersect';
import {
  arcPointAtAngle,
  boundsUnion,
  segmentBounds,
  segmentEnd,
  segmentLength,
  segmentPointAt,
  segmentStart,
  segmentTangentAt,
  segmentUnitTangent,
  type CurveBounds,
  type CurveComponent,
  type CurveContour,
  type CurveRegion,
  type CurveSegment,
} from './segments';
import { CURVE_EPS } from './tolerances';

/**
 * ─── LANDMARK: CURVE REGION ────────────────────────────────────────────────
 * Топология регионов L/A/C: point-in-* (evenodd), точные площади по формуле
 * Грина, внутренняя точка петли и границы. Всё аналитическое — без
 * уплотнения в ломаную: пробы классификации границ стоят в 1e-4…1e-7 от
 * кривой, где приближение хордами уже даёт неверный ответ.
 *
 * Соглашения:
 * - экранные координаты (y вниз); «интерьер слева» даёт отрицательную
 *   знаковую площадь, «интерьер справа» (обход по часовой стрелке на экране) —
 *   положительную;
 * - точки на границе не определены: для них ray casting нестабилен по
 *   построению, вызывающий код пробует точки заведомо вне кривых;
 * - незамкнутый контур регионом не является: pointInContour возвращает для
 *   него false, pointInRegion/curveRegionBounds его игнорируют.
 */

// ─── Ray casting ────────────────────────────────────────────────────────────

/**
 * Направления луча: иррациональные шаги (база + золотой угол), чтобы луч не
 * ложился на оси координат и не проходил через вершины типовых фигур. Первое
 * «чистое» направление даёт ответ; остальные нужны только для retry.
 */
const RAY_DIRECTIONS = 24;
const RAY_BASE_ANGLE = 0.123456789;
const RAY_STEP_ANGLE = 2.399963229728653;

/** Луч, прошедший вплотную к вершине, может посчитать её дважды или ноль раз. */
const RAY_VERTEX_EPS = CURVE_EPS.point;
/** Попадание в конец сегмента (t≈0/1) — тоже событие вершины. */
const RAY_ENDPOINT_PARAM = 1e-6;
/** Пересечение вплотную к началу луча означает, что точка стоит на границе. */
const RAY_ORIGIN_EPS = CURVE_EPS.point;

interface RayEvaluation {
  /** Луч не задел ни одной вершины и ни одного конца сегмента. */
  clean: boolean;
  inside: boolean;
}

/** Точка внутри bbox кривой: вне bbox внутренности быть не может. */
function pointInBounds(point: ScenePoint, box: CurveBounds): boolean {
  return (
    point.x >= box.minX &&
    point.x <= box.maxX &&
    point.y >= box.minY &&
    point.y <= box.maxY
  );
}

/**
 * Пересекает ли бесконечная прямая луча bbox сегмента впереди начала луча.
 * Отсев по bbox: кривая лежит внутри своего bbox, поэтому сегмент, чей bbox
 * целиком по одну сторону прямой или позади начала, пересечь луч не может.
 */
function segmentBoxTouchesRay(
  box: CurveBounds,
  origin: ScenePoint,
  dx: number,
  dy: number,
): boolean {
  const xs = [box.minX, box.maxX];
  const ys = [box.minY, box.maxY];
  let minSide = Infinity;
  let maxSide = -Infinity;
  let maxAlong = -Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const rx = x - origin.x;
      const ry = y - origin.y;
      const side = dx * ry - dy * rx;
      const along = rx * dx + ry * dy;
      if (side < minSide) minSide = side;
      if (side > maxSide) maxSide = side;
      if (along > maxAlong) maxAlong = along;
    }
  }
  return minSide <= 0 && maxSide >= 0 && maxAlong >= 0;
}

/**
 * Один проход ray casting в направлении (dx, dy). Чётность считается только по
 * `crossing=true` попаданиям впереди начала луча: касания (crossing=false) не
 * меняют «внутри/снаружи», а попадания позади луча не относятся к лучу.
 * Любое подозрительное событие (вершина рядом с прямой, конец сегмента,
 * пересечение у начала луча) помечает направление грязным — вызывающий возьмёт
 * другое направление, чтобы не зависеть от порядка обхода вершин.
 */
function evaluateRay(
  origin: ScenePoint,
  dx: number,
  dy: number,
  segments: CurveSegment[],
  segmentBoxes: CurveBounds[],
  vertices: ScenePoint[],
): RayEvaluation {
  for (const vertex of vertices) {
    const rx = vertex.x - origin.x;
    const ry = vertex.y - origin.y;
    // |cross(d, v−origin)| — расстояние от вершины до бесконечной прямой луча.
    if (Math.abs(dx * ry - dy * rx) <= RAY_VERTEX_EPS) {
      return { clean: false, inside: false };
    }
  }
  let parity = 0;
  let clean = true;
  const rayEnd = { x: origin.x + dx, y: origin.y + dy };
  for (let index = 0; index < segments.length; index += 1) {
    if (!segmentBoxTouchesRay(segmentBoxes[index], origin, dx, dy)) continue;
    const hits = crossSegmentWithLine(segments[index], origin, rayEnd);
    for (const hit of hits) {
      const rx = hit.point.x - origin.x;
      const ry = hit.point.y - origin.y;
      const along = rx * dx + ry * dy;
      if (hit.t <= RAY_ENDPOINT_PARAM || hit.t >= 1 - RAY_ENDPOINT_PARAM) {
        clean = false;
      }
      if (Math.abs(along) <= RAY_ORIGIN_EPS) clean = false;
      if (hit.crossing && along > 0) parity ^= 1;
    }
  }
  return { clean, inside: parity === 1 };
}

/**
 * Evenodd point-in для набора сегментов. Направление луча перебирается до
 * первого чистого; если все направления задели вершины (точка стоит вплотную к
 * узлу или на границе), берётся большинство голосов как детерминированный
 * fallback — поведение на границе всё равно не определено.
 */
function pointInSegments(point: ScenePoint, segments: CurveSegment[]): boolean {
  if (segments.length === 0) return false;
  const bounds = curveBoundsOfSegments(segments);
  if (!bounds || !pointInBounds(point, bounds)) return false;

  const vertices: ScenePoint[] = [];
  const segmentBoxes: CurveBounds[] = [];
  for (const seg of segments) {
    vertices.push(segmentStart(seg), segmentEnd(seg));
    segmentBoxes.push(segmentBounds(seg));
  }

  let dirty = 0;
  let dirtyInside = 0;
  for (let index = 0; index < RAY_DIRECTIONS; index += 1) {
    const angle = RAY_BASE_ANGLE + index * RAY_STEP_ANGLE;
    const result = evaluateRay(
      point,
      Math.cos(angle),
      Math.sin(angle),
      segments,
      segmentBoxes,
      vertices,
    );
    if (result.clean) return result.inside;
    dirty += 1;
    if (result.inside) dirtyInside += 1;
  }
  return dirty > 0 && dirtyInside * 2 > dirty;
}

// ─── Point-in-* и границы ───────────────────────────────────────────────────

/** Evenodd для замкнутого контура. Незамкнутый контур не регион → false. */
export function pointInContour(
  point: ScenePoint,
  contour: CurveContour,
): boolean {
  if (!contour.closed) return false;
  return pointInSegments(point, contour.segments);
}

/** Evenodd для замкнутой петли (сегменты считаются кольцом). */
export function pointInLoop(
  point: ScenePoint,
  segments: CurveSegment[],
): boolean {
  return pointInSegments(point, segments);
}

/**
 * Evenodd по всем замкнутым контурам региона: контуры складываются XOR-ом,
 * поэтому вложенный контур вырезает дырку без явного знания о вложенности.
 */
export function pointInRegion(point: ScenePoint, region: CurveRegion): boolean {
  const segments: CurveSegment[] = [];
  for (const contour of region.contours) {
    if (!contour.closed) continue;
    for (const seg of contour.segments) segments.push(seg);
  }
  return pointInSegments(point, segments);
}

/**
 * Evenodd по всем контурам компонент (внешние петли и дырки). Компоненты
 * геометрически не пересекаются, поэтому XOR по всем петлям совпадает с
 * «внутри своей компоненты и не в её дырке».
 */
export function pointInComponents(
  point: ScenePoint,
  components: CurveComponent[],
): boolean {
  const segments: CurveSegment[] = [];
  for (const component of components) {
    for (const seg of component.outer.segments) segments.push(seg);
    for (const hole of component.holes) {
      for (const seg of hole.segments) segments.push(seg);
    }
  }
  return pointInSegments(point, segments);
}

// ─── Площади ────────────────────────────────────────────────────────────────

/**
 * Узлы и веса Гаусса-Лежандра 4-го порядка: точны для полиномов до степени 7.
 * Для кубики подынтегральное выражение x·y′ − y·x′ имеет степень 5, поэтому
 * площадь кубического сегмента считается точно, без адаптивной квадратуры.
 */
const GAUSS4_NODES = [
  -0.8611363115940526, -0.3399810435848563, 0.3399810435848563,
  0.8611363115940526,
];
const GAUSS4_WEIGHTS = [
  0.3478548451374538, 0.6521451548625461, 0.6521451548625461,
  0.3478548451374538,
];

/**
 * Вклад сегмента в 0.5·∮(x dy − y dx).
 * - L: шнуровка по концам.
 * - A: интеграл по θ: rx·ry·Δθ + cx·(y_b−y_a) − cy·(x_b−x_a); поворот осей
 *   сокращается, поэтому формула верна для любого эллипса и любого sweep.
 * - C: квадратура Гаусса 4-го порядка по t (полином степени 5 интегрируется точно).
 */
function segmentSignedArea(seg: CurveSegment): number {
  if (seg.kind === 'L') {
    return 0.5 * (seg.a.x * seg.b.y - seg.b.x * seg.a.y);
  }
  if (seg.kind === 'A') {
    const start = arcPointAtAngle(seg, seg.start);
    const end = arcPointAtAngle(seg, seg.end);
    const sweep = seg.end - seg.start;
    return (
      0.5 *
      (seg.rx * seg.ry * sweep +
        seg.cx * (end.y - start.y) -
        seg.cy * (end.x - start.x))
    );
  }
  let sum = 0;
  for (let index = 0; index < GAUSS4_NODES.length; index += 1) {
    const t = (1 + GAUSS4_NODES[index]) / 2;
    const p = segmentPointAt(seg, t);
    const d = segmentTangentAt(seg, t);
    sum += GAUSS4_WEIGHTS[index] * (p.x * d.y - p.y * d.x);
  }
  // 0.5 — перевод квадратуры с [-1,1] на [0,1], ещё 0.5 — множитель Грина.
  return 0.25 * sum;
}

/**
 * Знаковая площадь замкнутой петли: 0.5·∮(x dy − y dx) по Грину.
 * Обход «интерьер слева» в экранных координатах (y вниз) даёт отрицательную
 * площадь; «интерьер справа» (по часовой стрелке на экране) — положительную.
 * Для незамкнутого набора сегментов смысла не имеет (это просто сумма
 * ориентированных вкладов).
 */
export function curveLoopSignedArea(segments: CurveSegment[]): number {
  let total = 0;
  for (const seg of segments) total += segmentSignedArea(seg);
  return total;
}

/** Площадь петли без знака: |∮|. */
export function curveLoopArea(segments: CurveSegment[]): number {
  return Math.abs(curveLoopSignedArea(segments));
}

/**
 * Площадь компонент: Σ(|outer| − Σ|holes|). Петли уже ориентированы
 * «интерьер слева», но модули делают формулу устойчивой к ориентации.
 */
export function curveComponentsArea(components: CurveComponent[]): number {
  let total = 0;
  for (const component of components) {
    total += curveLoopArea(component.outer.segments);
    for (const hole of component.holes) total -= curveLoopArea(hole.segments);
  }
  return total;
}

// ─── Внутренняя точка петли ─────────────────────────────────────────────────

/**
 * Точка строго внутри петли — для тестов вложенности и выбора стороны границы.
 * Берётся середина самого длинного сегмента и откладывается по нормали в обе
 * стороны; сторона, где pointInLoop истинна, и есть внутренняя. Длинные
 * сегменты предпочтительнее: их середина дальше от узлов, а проба не
 * задевает соседние куски. Если обе стороны дали одинаковый ответ (тонкая
 * петля или проба пробила насквозь), пробуется меньший шаг и другие сегменты.
 * Возвращает null, если ни один сегмент не дал однозначной стороны.
 */
export function loopInteriorPoint(segments: CurveSegment[]): ScenePoint | null {
  if (segments.length === 0) return null;
  const ordered = segments
    .map((seg, index) => ({ seg, index, length: segmentLength(seg) }))
    .sort((a, b) => b.length - a.length || a.index - b.index);

  for (const item of ordered) {
    if (!(item.length > CURVE_EPS.length)) continue;
    const mid = segmentPointAt(item.seg, 0.5);
    const tangent = segmentUnitTangent(item.seg, 0.5);
    // Левая нормаль в экранных координатах: (dy, −dx).
    const nx = tangent.y;
    const ny = -tangent.x;
    const baseOffset = Math.min(CURVE_EPS.probe, 0.25 * item.length);
    // Второй, более короткий шаг нужен для петель тоньше пробы (1e-4).
    for (const factor of [1, 0.125]) {
      const offset = baseOffset * factor;
      if (!(offset > 0)) continue;
      const left = { x: mid.x + nx * offset, y: mid.y + ny * offset };
      const right = { x: mid.x - nx * offset, y: mid.y - ny * offset };
      const leftInside = pointInLoop(left, segments);
      const rightInside = pointInLoop(right, segments);
      if (leftInside !== rightInside) return leftInside ? left : right;
    }
  }
  return null;
}

// ─── Границы ────────────────────────────────────────────────────────────────

/** Объединённый bbox сегментов; null для пустого набора. */
export function curveBoundsOfSegments(
  segments: CurveSegment[],
): CurveBounds | null {
  let box: CurveBounds | null = null;
  for (const seg of segments) {
    const current = segmentBounds(seg);
    box = box ? boundsUnion(box, current) : current;
  }
  return box;
}

/**
 * Bbox региона по замкнутым контурам (незамкнутые не образуют заливки).
 * null, если замкнутых контуров с сегментами нет.
 */
export function curveRegionBounds(region: CurveRegion): CurveBounds | null {
  const segments: CurveSegment[] = [];
  for (const contour of region.contours) {
    if (!contour.closed) continue;
    for (const seg of contour.segments) segments.push(seg);
  }
  return curveBoundsOfSegments(segments);
}
