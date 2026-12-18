import { distanceToSegment } from './geometry';
import type {
  SceneArcPrimitive,
  SceneGrid,
  SceneLabelPrimitive,
  SceneMatrix,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitive,
} from './model';
import {
  curveBoundsOfSegments,
  flattenContour,
  pointInRegion,
  reverseSegment,
  segmentEnd,
  segmentStart,
  toCurveContours,
  toCurveSegments,
  type CurveArc,
  type CurveBounds,
  type CurveContour,
  type CurveCubic,
  type CurveLine,
  type CurveRegion,
  type CurveSegment,
} from './ops/curve';
import {
  curvePrimitiveBounds,
  curvePrimitiveMoveBounds,
  type PlaneBounds,
} from './ops/curve-edit';
import { PATH_DEFAULT_WIDTH } from './path-geometry';
import { hitFlattenToleranceCells } from './scene-lod';
import {
  applyMatrix,
  decomposeSceneMatrix,
  isIdentityMatrix,
  linearSvd,
  matrixSvd,
  roundSceneMatrix,
} from './transform';

/**
 * ─── LANDMARK: SCENE WORLD GEOMETRY ───────────────────────────────────────
 * Мировой слой поверх геометрии v7: локальная геометрия примитива остаётся
 * авторской, `matrix` переводит её в координаты сцены. Без матрицы функции
 * отдают прежние локальные значения (`toCurveContours`/`toCurveSegments`,
 * `curvePrimitiveBounds`, `labelLocalBounds`), поэтому identity-сцены и
 * редактор ведут себя как раньше.
 *
 * Соглашения:
 * - дуга `CurveArc` хранит центр/полуоси/поворот и углы в радианах; образ
 *   под матрицей — та же дуга на эллипсе `B = A·R(ρ)·diag(rx, ry)`, где
 *   `A` — линейная часть `matrix`, `ρ = CurveArc.rotation`; SVD даёт
 *   `rx' = σ1`, `ry' = σ2`, `φ`, а параметрический угол пересчитывается
 *   через `β` (§5.8);
 * - мировые дуги нормализуются к положительному обходу (`start < end`): при
 *   отражении (`det < 0`) или отрицательном локальном `sweep` образ идёт в
 *   обратную сторону, поэтому дуга начинается в образе конца локальной дуги,
 *   а контур, где все дуги обращены, разворачивается целиком — иначе
 *   положительный `sweep` разорвал бы цепочку сегментов. У контура со
 *   смешанными направлениями дуг сохраняется знак обхода образа;
 * - `rect`/`polygon`/`polyline`/`ellipse` не меняют `kind`: в мире они
 *   остаются контурами L/A, а рендер и hit-test читают этот слой.
 */

const FULL_TURN_DEGREES = 360;
/** Шаг уплотнения для hit-test — LOD-допуск 0.35 px (см. `scene-lod.ts`). */
const HIT_FLATTEN_TOLERANCE = hitFlattenToleranceCells();

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Угол в градусах в `[0, 360)`; нужен для нормализации мировых дуг. */
function modDegrees(angle: number): number {
  const wrapped = angle % FULL_TURN_DEGREES;
  return wrapped < 0 ? wrapped + FULL_TURN_DEGREES : wrapped;
}

/**
 * Активная матрица примитива: отсутствие поля и явная identity эквивалентны
 * (identity при нормализации опускается), поэтому оба случая идут прежним
 * локальным путём. Остальные значения — мировой путь.
 */
export function activeSceneMatrix(
  primitive: ScenePrimitive,
): SceneMatrix | undefined {
  const matrix = primitive.matrix;
  if (matrix === undefined || isIdentityMatrix(matrix)) return undefined;
  return matrix;
}

function toPlaneBounds(bounds: CurveBounds): PlaneBounds {
  return {
    x: bounds.minX,
    y: bounds.minY,
    w: bounds.maxX - bounds.minX,
    h: bounds.maxY - bounds.minY,
  };
}

function pointBounds(point: ScenePoint): CurveBounds {
  return {
    minX: point.x,
    minY: point.y,
    maxX: point.x,
    maxY: point.y,
  };
}

function unionBounds(left: CurveBounds, right: CurveBounds): CurveBounds {
  return {
    minX: Math.min(left.minX, right.minX),
    minY: Math.min(left.minY, right.minY),
    maxX: Math.max(left.maxX, right.maxX),
    maxY: Math.max(left.maxY, right.maxY),
  };
}

// ─── Рамка метки ────────────────────────────────────────────────────────────

/**
 * Локальная рамка текста метки: та же метрика, что у v7-редактора
 * (`max(1.2, len·0.22 + 0.4)·size` × `0.6·size`, центр в `(x, y)`). Вынесена
 * сюда, чтобы её одинаково считали bounds, hit-test и рендер, не заводя
 * зависимость `world-geometry` от `ops/edit`.
 */
export function labelLocalBounds(primitive: SceneLabelPrimitive): PlaneBounds {
  const scale = primitive.size ?? 1;
  const width = Math.max(1.2, [...primitive.text].length * 0.22 + 0.4) * scale;
  const height = 0.6 * scale;
  return {
    x: primitive.x - width / 2,
    y: primitive.y - height / 2,
    w: width,
    h: height,
  };
}

/**
 * Мировая рамка метки: позиция — `M·(x, y)`, поворот `θ` и масштаб
 * `sx = hypot(a, b)`, `sy = |det|/sx`; наклон глифов не переносится и
 * отражение текст не зеркалит. AABB считается по углам повёрнутого
 * прямоугольника вокруг якоря.
 */
function labelWorldBounds(
  primitive: SceneLabelPrimitive,
  matrix: SceneMatrix,
): PlaneBounds {
  const local = labelLocalBounds(primitive);
  const anchor = applyMatrix(matrix, { x: primitive.x, y: primitive.y });
  const parts = decomposeSceneMatrix(matrix);
  const angle = toRadians(parts.angle);
  const scaleX = Math.abs(parts.scaleX);
  const scaleY = Math.abs(parts.scaleY);
  const halfWidth = (local.w * scaleX) / 2;
  const halfHeight = (local.h * scaleY) / 2;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const halfX = cos * halfWidth + sin * halfHeight;
  const halfY = sin * halfWidth + cos * halfHeight;
  return {
    x: anchor.x - halfX,
    y: anchor.y - halfY,
    w: halfX * 2,
    h: halfY * 2,
  };
}

// ─── Образ сегментов и контуров ────────────────────────────────────────────

interface WorldArc {
  arc: CurveArc;
  /** `true` — дуга начинается в образе локального начала, `false` — конца. */
  forward: boolean;
}

/**
 * Образ дуги `p(t) = C + R(ρ)·(rx·cos t, ry·sin t)` под матрицей.
 * `B = A·R(ρ)·diag(rx, ry) = U·Σ·Vᵀ`; `C' = M·C`, `rx' = σ1`, `ry' = σ2`,
 * поворот `φ`; `ψ(t) = t − β` при `det A > 0` и `β − t` при `det A < 0`.
 * Положительный обход: `start' = ψ(start)`, `end' = ψ(end)`; отрицательный
 * (отражение или локальный `sweep < 0`) — концы меняются местами, чтобы
 * `start' < end'`. В режиме `signed` (смешанные направления дуг в одном
 * контуре) сохраняется знак обхода образа — так цепочка не рвётся.
 */
function transformArc(
  arc: CurveArc,
  matrix: SceneMatrix,
  detSign: 1 | -1,
  mode: 'positive' | 'signed',
): WorldArc {
  const [a, b, c, d] = matrix;
  const cosR = Math.cos(arc.rotation);
  const sinR = Math.sin(arc.rotation);
  const svd = linearSvd(
    (a * cosR + c * sinR) * arc.rx,
    (-a * sinR + c * cosR) * arc.ry,
    (b * cosR + d * sinR) * arc.rx,
    (-b * sinR + d * cosR) * arc.ry,
  );
  const center = applyMatrix(matrix, { x: arc.cx, y: arc.cy });
  const beta = toRadians(svd.beta);
  const psi = (angle: number): number =>
    detSign > 0 ? angle - beta : beta - angle;
  const psiStart = psi(arc.start);
  const psiEnd = psi(arc.end);
  // |ψ(end) − ψ(start)| = |end − start|; полный оборот остаётся полным.
  const sweepDegrees = Math.abs(toDegrees(psiEnd - psiStart));
  const span =
    sweepDegrees > 0
      ? Math.min(sweepDegrees, FULL_TURN_DEGREES)
      : FULL_TURN_DEGREES;
  const forward = psiEnd >= psiStart;
  const rotation = toRadians(svd.rotation);
  if (mode === 'signed') {
    const start = modDegrees(toDegrees(psiStart));
    const signed = toDegrees(psiEnd - psiStart);
    return {
      arc: {
        kind: 'A',
        cx: center.x,
        cy: center.y,
        rx: svd.sigma1,
        ry: svd.sigma2,
        rotation,
        start: toRadians(start),
        end: toRadians(start + (signed === 0 ? FULL_TURN_DEGREES : signed)),
      },
      forward,
    };
  }
  const start = modDegrees(toDegrees(forward ? psiStart : psiEnd));
  return {
    arc: {
      kind: 'A',
      cx: center.x,
      cy: center.y,
      rx: svd.sigma1,
      ry: svd.sigma2,
      rotation,
      start: toRadians(start),
      end: toRadians(start + span),
    },
    forward,
  };
}

/** Образ прямой или кубики: аффинное отображение всех опорных точек. */
function transformOutline(
  segment: CurveLine | CurveCubic,
  matrix: SceneMatrix,
): CurveSegment {
  if (segment.kind === 'L') {
    return {
      kind: 'L',
      a: applyMatrix(matrix, segment.a),
      b: applyMatrix(matrix, segment.b),
    };
  }
  return {
    kind: 'C',
    p0: applyMatrix(matrix, segment.p0),
    c1: applyMatrix(matrix, segment.c1),
    c2: applyMatrix(matrix, segment.c2),
    p3: applyMatrix(matrix, segment.p3),
  };
}

/**
 * Образ контура. Без дуг (rect, polygon, polyline, path из L/C) порядок и
 * ориентация сегментов сохраняются — аффинный образ цепочки остаётся
 * цепочкой. Если все дуги образа идут в отрицательную сторону (отражение или
 * `sweep = false`), контур разворачивается: положительный `sweep` дуг тогда
 * стыкуется с обращёнными L/C. Смешанные направления сохраняют знак обхода
 * образа (см. `transformArc`).
 */
function transformContour(
  contour: CurveContour,
  matrix: SceneMatrix,
  detSign: 1 | -1,
): CurveContour {
  const arcs = contour.segments.filter(
    (segment): segment is CurveArc => segment.kind === 'A',
  );
  if (arcs.length === 0) {
    return {
      closed: contour.closed,
      segments: contour.segments.map((segment) =>
        transformOutline(segment as CurveLine | CurveCubic, matrix),
      ),
    };
  }
  const allForward = arcs.every((arc) => detSign * (arc.end - arc.start) >= 0);
  const allReverse = arcs.every((arc) => detSign * (arc.end - arc.start) <= 0);
  if (allReverse && !allForward) {
    const segments: CurveSegment[] = [];
    for (let index = contour.segments.length - 1; index >= 0; index -= 1) {
      const segment = contour.segments[index];
      segments.push(
        segment.kind === 'A'
          ? transformArc(segment, matrix, detSign, 'positive').arc
          : transformOutline(
              reverseSegment(segment) as CurveLine | CurveCubic,
              matrix,
            ),
      );
    }
    return { closed: contour.closed, segments };
  }
  const mode = allForward ? 'positive' : 'signed';
  return {
    closed: contour.closed,
    segments: contour.segments.map((segment) =>
      segment.kind === 'A'
        ? transformArc(segment, matrix, detSign, mode).arc
        : transformOutline(segment as CurveLine | CurveCubic, matrix),
    ),
  };
}

/**
 * Мировые контуры примитива: rect — один замкнутый; ellipse — один замкнутый
 * из двух полудуг; polygon — внешний замкнутый и дырки замкнутыми; polyline —
 * открытый; arc — дуга и хорда (`closed`) или одна дуга; path — контуры L/C/A
 * с замыканием в старт, как у `toCurveContours`; label — пусто. Без матрицы
 * результат совпадает с `toCurveContours`.
 *
 * Замкнутый `arc` идёт через общий `transformContour`: при отражении (`det<0`)
 * его контур, как и любой другой, разворачивается целиком, поэтому хорда
 * стыкуется с положительно ориентированной дугой, а не идёт с ней в одну
 * сторону. Иначе `toWorldContours` отдавал бы разомкнутый контур из `A` и `L`
 * с общим началом — рендер замыкал бы его сам, а CSG/нож теряли хорду.
 */
export function toWorldContours(primitive: ScenePrimitive): CurveContour[] {
  if (primitive.kind === 'label') return [];
  const matrix = activeSceneMatrix(primitive);
  if (!matrix) return toCurveContours(primitive);
  const local = toCurveContours(primitive);
  const detSign = matrixSvd(matrix).reflected ? -1 : 1;
  return local.map((contour) => transformContour(contour, matrix, detSign));
}

/** Мировые сегменты примитива подряд; без матрицы — локальные, как в v7. */
export function toWorldSegments(primitive: ScenePrimitive): CurveSegment[] {
  if (primitive.kind === 'label') return [];
  if (!activeSceneMatrix(primitive)) return toCurveSegments(primitive);
  return toWorldContours(primitive).flatMap((contour) => contour.segments);
}

/**
 * Заливаемый регион примитива в мировых координатах: только замкнутые
 * контуры (как `toCurveRegion`), но с учётом `matrix`. Без матрицы результат
 * совпадает с локальным регионом, поэтому identity-сцены идут прежним путём;
 * под матрицей дуги уже пришли SVD-образом (`rx ≥ ry`, `rotation = φ`), а
 * контуры L/C — аффинным образом. `null` у метки, полилинии, открытой дуги и
 * `path` без замкнутых контуров: это не область для CSG.
 */
export function toWorldRegion(primitive: ScenePrimitive): CurveRegion | null {
  const closed = toWorldContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (closed.length === 0) return null;
  return { contours: closed };
}

// ─── Границы ────────────────────────────────────────────────────────────────

function pointsBounds(points: readonly ScenePoint[]): PlaneBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Прежние локальные габариты — те же значения, что у v7-редактора. */
function identityBounds(primitive: ScenePrimitive): PlaneBounds {
  if (primitive.kind === 'label') return labelLocalBounds(primitive);
  if (primitive.kind === 'rect') {
    return {
      x: primitive.x,
      y: primitive.y,
      w: primitive.w,
      h: primitive.h,
    };
  }
  if (primitive.kind === 'ellipse') {
    return {
      x: primitive.cx - primitive.rx,
      y: primitive.cy - primitive.ry,
      w: primitive.rx * 2,
      h: primitive.ry * 2,
    };
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return curvePrimitiveBounds(primitive);
  }
  return pointsBounds(primitive.points);
}

/**
 * Локальный визуальный AABB примитива в его собственных координатах: rect —
 * `x,y,w,h`; ellipse — по полуосям; polygon/polyline — по вершинам; arc/path —
 * как `curvePrimitiveBounds`; label — рамка текста. Это рамка ручек и
 * локальных осей resize: матрица переводит её углы в мир, а не наоборот.
 */
export function primitiveLocalBounds(primitive: ScenePrimitive): PlaneBounds {
  return identityBounds(primitive);
}

/**
 * Визуальный мировой AABB примитива: фигуры — точно по мировым сегментам
 * (дуги — по крайним точкам, кубики — по корням производной, как в ядре),
 * метка — по отрисованной рамке текста с поворотом и масштабом. Без матрицы
 * — прежние локальные габариты.
 */
export function primitiveWorldBounds(primitive: ScenePrimitive): PlaneBounds {
  const matrix = activeSceneMatrix(primitive);
  if (!matrix) return identityBounds(primitive);
  if (primitive.kind === 'label') return labelWorldBounds(primitive, matrix);
  const bounds = curveBoundsOfSegments(
    toWorldContours(primitive).flatMap((contour) => contour.segments),
  );
  return bounds ? toPlaneBounds(bounds) : { x: 0, y: 0, w: 0, h: 0 };
}

/**
 * Точка якоря метки в мире — единственное, что ограничивает холст у `label`
 * (текстовый «хвост» может выступать за край, как и в v7). Без матрицы —
 * локальный `(x, y)`.
 */
function labelAnchorBounds(primitive: SceneLabelPrimitive): PlaneBounds {
  const matrix = activeSceneMatrix(primitive);
  const anchor = matrix
    ? applyMatrix(matrix, { x: primitive.x, y: primitive.y })
    : { x: primitive.x, y: primitive.y };
  return { x: anchor.x, y: anchor.y, w: 0, h: 0 };
}

/**
 * Габариты для проверки мировых границ холста: фигуры — визуальный AABB,
 * метка — только точка якоря `M·(x, y)`. Без матрицы — локальные габариты и
 * якорь метки.
 */
export function primitiveWorldCanvasBounds(
  primitive: ScenePrimitive,
): PlaneBounds {
  if (primitive.kind === 'label') return labelAnchorBounds(primitive);
  return primitiveWorldBounds(primitive);
}

/** Полный эллипс дуги: AABB по полуосям и повороту, а не по самой дуге. */
function fullArcEllipseBounds(arc: CurveArc): CurveBounds {
  const halfWidth = Math.hypot(
    arc.rx * Math.cos(arc.rotation),
    arc.ry * Math.sin(arc.rotation),
  );
  const halfHeight = Math.hypot(
    arc.rx * Math.sin(arc.rotation),
    arc.ry * Math.cos(arc.rotation),
  );
  return {
    minX: arc.cx - halfWidth,
    minY: arc.cy - halfHeight,
    maxX: arc.cx + halfWidth,
    maxY: arc.cy + halfHeight,
  };
}

/**
 * Рамка ограничений `arc`/`path` в мире: концы всех сегментов (образы
 * локальных концов) плюс полные эллипсы образов `A`-сегментов. Как и в v7,
 * полный эллипс образа шире самой дуги — это запас для move/duplicate, чтобы
 * перенос не выводил за холст эллипс, который локально обязан лежать в сетке.
 */
function worldConstraintBounds(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
): PlaneBounds {
  let box: CurveBounds | null = null;
  const extend = (candidate: CurveBounds): void => {
    box = box ? unionBounds(box, candidate) : candidate;
  };
  for (const contour of toWorldContours(primitive)) {
    for (const segment of contour.segments) {
      extend(pointBounds(segmentStart(segment)));
      extend(pointBounds(segmentEnd(segment)));
      if (segment.kind === 'A') extend(fullArcEllipseBounds(segment));
    }
  }
  return box ? toPlaneBounds(box) : { x: 0, y: 0, w: 0, h: 0 };
}

/**
 * Габариты для перемещения и дубликата: у метки — только якорь; у `arc` и
 * `path`/`A` — полный эллипс образа (SVD: полуоси `σ1, σ2`, поворот `φ`,
 * `hx = sqrt((σ1·cosφ)² + (σ2·sinφ)²)`, `hy = sqrt((σ1·sinφ)² + (σ2·cosφ)²)`);
 * у остальных фигур — визуальный мировой AABB. Без матрицы — прежние
 * move bounds (`curvePrimitiveMoveBounds`, якорь метки).
 */
export function primitiveWorldMoveBounds(
  primitive: ScenePrimitive,
): PlaneBounds {
  if (primitive.kind === 'label') return labelAnchorBounds(primitive);
  if (!activeSceneMatrix(primitive)) {
    if (primitive.kind === 'arc' || primitive.kind === 'path') {
      return curvePrimitiveMoveBounds(primitive);
    }
    return identityBounds(primitive);
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return worldConstraintBounds(primitive);
  }
  return primitiveWorldBounds(primitive);
}

// ─── Hit-test ───────────────────────────────────────────────────────────────

/** Расстояние от точки до уплотнённого контура (с учётом замыкания). */
function distanceToContour(point: ScenePoint, contour: CurveContour): number {
  const samples = flattenContour(contour, HIT_FLATTEN_TOLERANCE);
  if (samples.length === 0) return Number.POSITIVE_INFINITY;
  if (samples.length === 1) {
    return Math.hypot(point.x - samples[0].x, point.y - samples[0].y);
  }
  // Замкнутый контур добавляет замыкающее ребро последняя→первая; у
  // открытого число рёбер на одно меньше числа сэмплов.
  const edges = contour.closed ? samples.length : samples.length - 1;
  let nearest = Number.POSITIVE_INFINITY;
  for (let edge = 0; edge < edges; edge += 1) {
    const from = samples[edge];
    const to = samples[edge + 1 === samples.length ? 0 : edge + 1];
    nearest = Math.min(nearest, distanceToSegment(point, from, to));
  }
  return nearest;
}

/**
 * Добавка половины толщины к допуску открытой обводки: у `arc`/`path` она
 * даёт ту же зону выбора, что у v7; полилиния и замкнутые контуры — только
 * допуск.
 */
function openStrokeHalfWidth(primitive: ScenePrimitive): number {
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return (primitive.width ?? PATH_DEFAULT_WIDTH) / 2;
  }
  return 0;
}

/**
 * Попадание точки мира в примитив. Заливки (rect, ellipse, polygon с
 * дырками, замкнутые `arc`/`path`/контуры) — evenodd по мировым замкнутым
 * контурам плюс допуск у контура; открытые контуры — расстояние до мировых
 * сегментов (`arc`/`path` с половиной толщины, как в v7; полилиния — без
 * неё). Метка — по мировой рамке текста ± допуск. Без матрицы работает по
 * локальным контурам; `ops/edit.ts` для identity оставляет прежний путь.
 */
export function primitiveWorldContainsPoint(
  primitive: ScenePrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  if (primitive.kind === 'label') {
    const bounds = primitiveWorldBounds(primitive);
    return (
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.w + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.h + tolerance
    );
  }
  const contours = toWorldContours(primitive);
  if (contours.length === 0) return false;
  const closed = contours.filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (closed.length > 0) {
    if (pointInRegion(point, { contours: closed })) return true;
    for (const contour of closed) {
      if (distanceToContour(point, contour) <= tolerance) return true;
    }
  }
  const open = contours.filter(
    (contour) => !contour.closed && contour.segments.length > 0,
  );
  if (open.length > 0) {
    const threshold = tolerance + openStrokeHalfWidth(primitive);
    for (const contour of open) {
      if (distanceToContour(point, contour) <= threshold) return true;
    }
  }
  return false;
}

// ─── Сдвиг и подгонка под сетку ─────────────────────────────────────────────

/**
 * Мировой сдвиг матричного примитива: `e += dx`, `f += dy` с округлением до
 * 1e-6; локальная геометрия не трогается. Если после сдвига матрица стала
 * identity (чистый перенос вернул фигуру в локальные координаты), поле
 * опускается — запись остаётся канонической.
 */
export function translateMatrixPrimitive(
  primitive: ScenePrimitive,
  matrix: SceneMatrix,
  dx: number,
  dy: number,
): ScenePrimitive {
  const moved = roundSceneMatrix([
    matrix[0],
    matrix[1],
    matrix[2],
    matrix[3],
    matrix[4] + dx,
    matrix[5] + dy,
  ]);
  if (isIdentityMatrix(moved)) {
    const { matrix: _matrix, ...rest } = primitive;
    return rest as ScenePrimitive;
  }
  return { ...primitive, matrix: moved };
}

/** Сдвиг в `[0, limit]` по одной оси: минимальный, чтобы габарит влез. */
function shiftIntoRange(min: number, max: number, limit: number): number {
  if (min < 0) return -min;
  if (max > limit) return limit - max;
  return 0;
}

/**
 * Подогнать матричный примитив под новую сетку сдвигом мира: локальная
 * геометрия и матрица (кроме `e`/`f`) не меняются. Сдвиг считается по
 * мировым move bounds — тем же, что у перемещения. Если образ шире холста,
 * сдвиг ставит левый/верхний край в 0: без масштабирования полностью вписать
 * его нельзя (этап 3 решает, что делать с такими жестами).
 */
export function clampMatrixPrimitiveToGrid(
  primitive: ScenePrimitive,
  grid: SceneGrid,
): ScenePrimitive {
  const matrix = activeSceneMatrix(primitive);
  if (!matrix) return primitive;
  const bounds = primitiveWorldMoveBounds(primitive);
  const dx = shiftIntoRange(bounds.x, bounds.x + bounds.w, grid.cols);
  const dy = shiftIntoRange(bounds.y, bounds.y + bounds.h, grid.rows);
  if (dx === 0 && dy === 0) return primitive;
  return translateMatrixPrimitive(primitive, matrix, dx, dy);
}
