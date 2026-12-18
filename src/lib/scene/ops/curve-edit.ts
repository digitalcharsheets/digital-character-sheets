import { distanceToSegment } from '../geometry';
import type {
  SceneArcPrimitive,
  SceneGrid,
  ScenePathContour,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
} from '../model';
import { PATH_DEFAULT_WIDTH } from '../path-geometry';
import { hitFlattenToleranceCells } from '../scene-lod';
import {
  curveBoundsOfSegments,
  flattenContour,
  pointInRegion,
  segmentBounds,
  svgArcCenter,
  toCurveContours,
  toCurveRegion,
  type CurveArc,
  type CurveBounds,
  type CurveContour,
} from './curve';

/**
 * ─── LANDMARK: SCENE CURVE EDITING ────────────────────────────────────────
 * Геометрия `arc` и v7 `path` для редактора: габариты, попадание курсора,
 * сдвиг и подгонка под сетку. Вынесено из `ops/edit.ts`, чтобы тот не рос
 * (бюджет строк), а формулы габаритов/попадания/сдвига жили в одном месте.
 *
 * Всё считается по ядру кривых (`ops/curve`): габариты — аналитические
 * экстремумы сегментов (без сэмплирования), заливка — evenodd по замкнутым
 * контурам, обводка — расстояние до уплотнённой линии плюс половина толщины.
 * Точки `path`/`arc` не привязаны к половине клетки, поэтому сдвиг и клэмп
 * сохраняют их дробные координаты.
 */

export interface PlaneBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEG_TO_RAD = Math.PI / 180;
/**
 * Допуск уплотнения для hit-test — LOD-допуск 0.35 px (0.00875 клетки): он
 * на два порядка меньше допуска выбора (0.25 клетки = 10 px), но не гоняет
 * ядро по тысячам звеньев на длинных кривых.
 */
const HIT_FLATTEN_TOLERANCE = hitFlattenToleranceCells();
/** Запас для контрольных точек `C`: как в валидации, 2·max(cols, rows). */
const C_CONTROL_MARGIN_FACTOR = 2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Параметрическая дуга примитива в системе ядра: углы из градусов в радианы. */
function arcPrimitiveCurve(primitive: SceneArcPrimitive): CurveArc {
  return {
    kind: 'A',
    cx: primitive.cx,
    cy: primitive.cy,
    rx: primitive.rx,
    ry: primitive.ry,
    rotation: 0,
    start: primitive.start * DEG_TO_RAD,
    end: primitive.end * DEG_TO_RAD,
  };
}

function toPlaneBounds(bounds: CurveBounds): PlaneBounds {
  return {
    x: bounds.minX,
    y: bounds.minY,
    w: bounds.maxX - bounds.minX,
    h: bounds.maxY - bounds.minY,
  };
}

/**
 * Точные габариты `arc`/v7 `path` без сэмплирования: у `arc` — экстремумы
 * дуги (концы и оси внутри sweep), у `path` — объединение экстремумов всех
 * сегментов всех контуров. Замыкающая прямая замкнутого контура лежит внутри
 * габаритов его концов, поэтому отдельно её считать не нужно. У `C` берутся
 * точные корни производной, а не выпуклая оболочка контрольных точек: иначе
 * рамка выбора и клэмп у края были бы больше самой кривой.
 */
export function curvePrimitiveBounds(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
): PlaneBounds {
  if (primitive.kind === 'arc') {
    return toPlaneBounds(segmentBounds(arcPrimitiveCurve(primitive)));
  }
  const segments = toCurveContours(primitive).flatMap(
    (contour) => contour.segments,
  );
  const bounds = curveBoundsOfSegments(segments);
  return bounds ? toPlaneBounds(bounds) : { x: 0, y: 0, w: 0, h: 0 };
}

/** Полный эллипс `arc` — рамка, в которой дуга обязана остаться в сетке. */
function arcConstraintBox(primitive: SceneArcPrimitive): Box {
  return {
    minX: primitive.cx - primitive.rx,
    minY: primitive.cy - primitive.ry,
    maxX: primitive.cx + primitive.rx,
    maxY: primitive.cy + primitive.ry,
  };
}

/**
 * Габариты для перемещения и дубликата: шире `curvePrimitiveBounds` на
 * полный эллипс `arc`/`A`. Валидация требует, чтобы полный эллипс дуги
 * лежал в сетке даже тогда, когда сама дуга занимает лишь его часть, поэтому
 * сдвиг и дубликат считаются по этой рамке — иначе перетаскивание дуги у
 * края давало бы сцену, которую сервер отклоняет.
 */
export function curvePrimitiveMoveBounds(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
): PlaneBounds {
  if (primitive.kind === 'arc') {
    const box = arcConstraintBox(primitive);
    return {
      x: box.minX,
      y: box.minY,
      w: box.maxX - box.minX,
      h: box.maxY - box.minY,
    };
  }
  const box = pathConstraintBox(primitive);
  return box
    ? {
        x: box.minX,
        y: box.minY,
        w: box.maxX - box.minX,
        h: box.maxY - box.minY,
      }
    : { x: 0, y: 0, w: 0, h: 0 };
}

function distanceToFlattenedContour(
  point: ScenePoint,
  contour: CurveContour,
): number {
  const samples = flattenContour(contour, HIT_FLATTEN_TOLERANCE);
  if (samples.length === 0) return Number.POSITIVE_INFINITY;
  if (samples.length === 1) {
    return Math.hypot(point.x - samples[0].x, point.y - samples[0].y);
  }
  const edgeCount = contour.closed ? samples.length : samples.length - 1;
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < edgeCount; index += 1) {
    const next = samples[(index + 1) % samples.length];
    const distance = distanceToSegment(point, samples[index], next);
    if (distance < best) best = distance;
  }
  return best;
}

/**
 * Попадание курсора в `arc`/v7 `path`. Заливка — evenodd по замкнутым
 * контурам (дырки вырезаются, части складываются), плюс допуск у контура;
 * открытые контуры — только обводка: расстояние до линии плюс `width/2`,
 * иначе тонкую дугу/линию нельзя было бы выбрать мышью. Замкнутая стена
 * или дверь выбирается так же, как замкнутая заливка: по области и контуру,
 * даже если роль рисует её одной обводкой.
 */
export function curvePrimitiveContainsPoint(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  const contours = toCurveContours(primitive);
  const region = toCurveRegion(primitive);
  if (region && pointInRegion(point, region)) return true;
  for (const contour of contours) {
    if (!contour.closed) continue;
    if (distanceToFlattenedContour(point, contour) <= tolerance) return true;
  }
  const strokeThreshold =
    tolerance + (primitive.width ?? PATH_DEFAULT_WIDTH) / 2;
  for (const contour of contours) {
    if (contour.closed) continue;
    if (distanceToFlattenedContour(point, contour) <= strokeThreshold) {
      return true;
    }
  }
  return false;
}

function translatePathSegment(
  segment: ScenePathSegment,
  dx: number,
  dy: number,
): ScenePathSegment {
  if (segment.type === 'L') {
    return { ...segment, x: segment.x + dx, y: segment.y + dy };
  }
  if (segment.type === 'C') {
    return {
      ...segment,
      c1x: segment.c1x + dx,
      c1y: segment.c1y + dy,
      c2x: segment.c2x + dx,
      c2y: segment.c2y + dy,
      x: segment.x + dx,
      y: segment.y + dy,
    };
  }
  // Дуга: радиусы, поворот и флаги SVG не меняются — сдвигаются только концы.
  return { ...segment, x: segment.x + dx, y: segment.y + dy };
}

/** Сдвиг `arc` (центр) и `path` (start, концы, контрольные точки `C`, концы `A`). */
export function translateCurvePrimitive(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
  dx: number,
  dy: number,
): SceneArcPrimitive | ScenePathPrimitive {
  if (primitive.kind === 'arc') {
    return { ...primitive, cx: primitive.cx + dx, cy: primitive.cy + dy };
  }
  return {
    ...primitive,
    contours: primitive.contours.map((contour) => ({
      ...contour,
      start: { x: contour.start.x + dx, y: contour.start.y + dy },
      segments: contour.segments.map((segment) =>
        translatePathSegment(segment, dx, dy),
      ),
    })),
  };
}

interface FitTransform {
  scale: number;
  tx: number;
  ty: number;
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function fitScale(min: number, max: number, limit: number): number {
  const span = max - min;
  if (!(span > limit) || span <= 0) return 1;
  return limit / span;
}

function fitShift(
  min: number,
  max: number,
  limit: number,
  scale: number,
): number {
  const low = min * scale;
  const high = max * scale;
  if (low < 0) return -low;
  if (high > limit) return limit - high;
  return 0;
}

function fitTransform(box: Box, grid: SceneGrid): FitTransform {
  const scale = Math.min(
    1,
    fitScale(box.minX, box.maxX, grid.cols),
    fitScale(box.minY, box.maxY, grid.rows),
  );
  return {
    scale,
    tx: fitShift(box.minX, box.maxX, grid.cols, scale),
    ty: fitShift(box.minY, box.maxY, grid.rows, scale),
  };
}

function extendBox(
  box: Box,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): Box {
  return {
    minX: Math.min(box.minX, minX),
    minY: Math.min(box.minY, minY),
    maxX: Math.max(box.maxX, maxX),
    maxY: Math.max(box.maxY, maxY),
  };
}

/**
 * Рамка ограничений `path`: концы всех сегментов (они обязаны лежать в
 * сетке) и полные эллипсы `A`-сегментов (валидация требует, чтобы весь
 * эллипс дуги помещался в сетку, даже если сама дуга — только его часть).
 * Контрольные точки `C` сюда не входят: им разрешён запас за сеткой.
 */
function pathConstraintBox(primitive: ScenePathPrimitive): Box | null {
  let box: Box | null = null;
  for (const contour of primitive.contours) {
    let current = contour.start;
    box = box
      ? extendBox(box, current.x, current.y, current.x, current.y)
      : {
          minX: current.x,
          minY: current.y,
          maxX: current.x,
          maxY: current.y,
        };
    for (const segment of contour.segments) {
      if (segment.type === 'A') {
        const arc = svgArcCenter(
          current,
          segment.rx,
          segment.ry,
          segment.rotation,
          segment.largeArc,
          segment.sweep,
          { x: segment.x, y: segment.y },
        );
        if (arc) {
          const halfW = Math.hypot(
            arc.rx * Math.cos(arc.rotation),
            arc.ry * Math.sin(arc.rotation),
          );
          const halfH = Math.hypot(
            arc.rx * Math.sin(arc.rotation),
            arc.ry * Math.cos(arc.rotation),
          );
          box = extendBox(
            box,
            arc.cx - halfW,
            arc.cy - halfH,
            arc.cx + halfW,
            arc.cy + halfH,
          );
        }
      }
      current = { x: segment.x, y: segment.y };
      box = extendBox(box, current.x, current.y, current.x, current.y);
    }
  }
  return box;
}

function fitPoint(point: ScenePoint, fit: FitTransform): ScenePoint {
  return {
    x: point.x * fit.scale + fit.tx,
    y: point.y * fit.scale + fit.ty,
  };
}

function clampToGrid(point: ScenePoint, grid: SceneGrid): ScenePoint {
  return {
    x: clamp(point.x, 0, grid.cols),
    y: clamp(point.y, 0, grid.rows),
  };
}

function clampControlPoint(point: ScenePoint, grid: SceneGrid): ScenePoint {
  const margin = C_CONTROL_MARGIN_FACTOR * Math.max(grid.cols, grid.rows);
  return {
    x: clamp(point.x, -margin, grid.cols + margin),
    y: clamp(point.y, -margin, grid.rows + margin),
  };
}

function fitPathContour(
  contour: ScenePathContour,
  fit: FitTransform,
  grid: SceneGrid,
): ScenePathContour {
  const start = clampToGrid(fitPoint(contour.start, fit), grid);
  const segments: ScenePathSegment[] = contour.segments.map((segment) => {
    if (segment.type === 'C') {
      const c1 = clampControlPoint(
        fitPoint({ x: segment.c1x, y: segment.c1y }, fit),
        grid,
      );
      const c2 = clampControlPoint(
        fitPoint({ x: segment.c2x, y: segment.c2y }, fit),
        grid,
      );
      const end = clampToGrid(
        fitPoint({ x: segment.x, y: segment.y }, fit),
        grid,
      );
      return {
        ...segment,
        c1x: c1.x,
        c1y: c1.y,
        c2x: c2.x,
        c2y: c2.y,
        x: end.x,
        y: end.y,
      };
    }
    if (segment.type === 'L') {
      const end = clampToGrid(
        fitPoint({ x: segment.x, y: segment.y }, fit),
        grid,
      );
      return { ...segment, x: end.x, y: end.y };
    }
    const end = clampToGrid(
      fitPoint({ x: segment.x, y: segment.y }, fit),
      grid,
    );
    return {
      ...segment,
      rx: segment.rx * fit.scale,
      ry: segment.ry * fit.scale,
      x: end.x,
      y: end.y,
    };
  });
  return { closed: contour.closed, start, segments };
}

/**
 * Вписать `arc`/v7 `path` в сетку, не ломая форму. Вместо поштучного
 * прижатия вершин (оно искажало бы кривые и могло схлопнуть сегмент в ноль)
 * применяется общее преобразование подобия: сдвиг, а если фигура больше
 * новой сетки — равномерное масштабирование. Для `arc` и `A`-сегментов
 * учитывается полный эллипс, потому что валидация требует его целиком в
 * сетке; радиусы `A` масштабируются вместе с концами, поворот и флаги
 * сохраняются. Контрольные точки `C` едут вместе с фигурой и лишь
 * подрезаются по допустимому запасу, если вышли за него.
 *
 * `path`, чьи концы и эллипсы уже в сетке, возвращается без изменений
 * (кроме подрезки контрольных точек за запасом).
 */
export function fitCurvePrimitiveToGrid(
  primitive: SceneArcPrimitive,
  grid: SceneGrid,
): SceneArcPrimitive;
export function fitCurvePrimitiveToGrid(
  primitive: ScenePathPrimitive,
  grid: SceneGrid,
): ScenePathPrimitive;
export function fitCurvePrimitiveToGrid(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
  grid: SceneGrid,
): SceneArcPrimitive | ScenePathPrimitive;
export function fitCurvePrimitiveToGrid(
  primitive: SceneArcPrimitive | ScenePathPrimitive,
  grid: SceneGrid,
): SceneArcPrimitive | ScenePathPrimitive {
  if (primitive.kind === 'arc') {
    const box: Box = {
      minX: primitive.cx - primitive.rx,
      minY: primitive.cy - primitive.ry,
      maxX: primitive.cx + primitive.rx,
      maxY: primitive.cy + primitive.ry,
    };
    const fit = fitTransform(box, grid);
    const rx = Math.min(primitive.rx * fit.scale, grid.cols / 2);
    const ry = Math.min(primitive.ry * fit.scale, grid.rows / 2);
    return {
      ...primitive,
      cx: clamp(primitive.cx * fit.scale + fit.tx, rx, grid.cols - rx),
      cy: clamp(primitive.cy * fit.scale + fit.ty, ry, grid.rows - ry),
      rx,
      ry,
    };
  }
  const box = pathConstraintBox(primitive);
  if (!box) return primitive;
  const fit = fitTransform(box, grid);
  return {
    ...primitive,
    contours: primitive.contours.map((contour) =>
      fitPathContour(contour, fit, grid),
    ),
  };
}
