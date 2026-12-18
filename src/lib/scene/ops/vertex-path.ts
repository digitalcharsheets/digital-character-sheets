import type {
  SceneGrid,
  SceneMatrix,
  ScenePathArcSegment,
  ScenePathContour,
  ScenePathCubicSegment,
  ScenePathLineSegment,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
} from '../model';
import { applyMatrix } from '../transform';
import { normalizeCurvePathGeometry } from '../validation/curves';
import { curveControlMargin, sameCurvePoint } from '../validation/path';
import type {
  VertexHandle,
  VertexPathArcFlags,
  VertexPathArcInfo,
} from './vertex-edit';

/**
 * ─── LANDMARK: VERTEX EDIT PATH ───────────────────────────────────────────
 * Ручки и правка v7-`path` для vertex editing: якоря (start и концы
 * сегментов), контрольные точки `C` (`c1`/`c2`) с направляющими,
 * перемещение/удаление якорей и переключатели `A`. Добавление якоря живёт в
 * `vertex-path-add.ts`, чтобы оба файла оставались в бюджете строк.
 *
 * Модель контура: `start` — якорь 0; конец сегмента `k−1` — якорь `k`.
 * Замкнутый контур, у которого последний конец уже пришёл в `start`, хранит
 * этот конец в `start` (якорь 0): отдельной ручки-дубля нет, перемещение
 * якоря 0 двигает и `start`, и последний конец. Иначе замыкание неявное
 * (прямая из последнего конца в `start`), и якорь последнего конца отдельный.
 *
 * Правила правки:
 * - якоря и контрольные точки — off-grid, без привязки к 0.5; концы
 *   клэмпятся в сетку, контрольные `C` — в запас `2 × max(cols, rows)`;
 * - каждый кандидат проходит ту же строгую проверку, что серверный разбор
 *   (`normalizeCurvePathGeometry`): концы в сетке, полный эллипс каждого `A`
 *   в сетке, ненулевые `L`/`A`, лимиты 32 контура / 256 сегментов. Если
 *   кандидат невалиден, операция возвращает `null` (нет изменения);
 * - добавление якоря (`L` — проекция, `C` — де Кастело, `A` — по углу,
 *   неявное замыкание — `L` в конец) живёт в `vertex-path-add.ts`;
 * - удаление якоря соединяет соседей прямой `L` (для `C`/`A` — осознанная
 *   деградация); удаление контрольной точки убирает пару `c1/c2` и
 *   превращает `C` в `L`. Минимумы: открытый контур — ≥ 1 сегмента
 *   (2 якоря), замкнутый — ≥ 2 сегментов и ≥ 2 якорей, чисто `L`-замкнутый —
 *   ≥ 3 якорей.
 */

const COORD_ROUNDING = 1_000_000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundCoord(value: number): number {
  if (!Number.isFinite(value)) return value;
  const rounded = Math.round(value * COORD_ROUNDING) / COORD_ROUNDING;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Локальная точка указателя с округлением до 1e-6 и зажимом в сетку. */
function gridTarget(local: ScenePoint, grid: SceneGrid): ScenePoint {
  return {
    x: clamp(roundCoord(local.x), 0, grid.cols),
    y: clamp(roundCoord(local.y), 0, grid.rows),
  };
}

function anchorHandleId(contour: number, anchor: number): string {
  return `path:${contour}:anchor:${anchor}`;
}

function controlHandleId(
  contour: number,
  segment: number,
  control: 'c1' | 'c2',
): string {
  return `path:${contour}:control:${segment}:${control}`;
}

/**
 * Сколько якорей у контура и пришёл ли последний сегмент в `start` сам.
 * Замкнутый контур с явным концом в `start` хранит его в `start` (якорь 0),
 * поэтому число якорей равно числу сегментов; иначе якорей на один больше.
 */
function contourAnchors(contour: ScenePathContour): {
  count: number;
  closedExplicit: boolean;
} {
  const count = contour.segments.length;
  if (contour.closed && count > 0) {
    const last = contour.segments[count - 1];
    if (sameCurvePoint({ x: last.x, y: last.y }, contour.start)) {
      return { count, closedExplicit: true };
    }
  }
  return { count: count + 1, closedExplicit: false };
}

/** Локальная точка якоря: 0 — `start`, k > 0 — конец сегмента `k−1`. */
export function anchorPoint(
  contour: ScenePathContour,
  index: number,
): ScenePoint {
  if (index <= 0) return { x: contour.start.x, y: contour.start.y };
  const segment = contour.segments[index - 1];
  return { x: segment.x, y: segment.y };
}

function segmentEndAnchor(
  contour: ScenePathContour,
  segmentIndex: number,
  closedExplicit: boolean,
): number {
  return closedExplicit && segmentIndex === contour.segments.length - 1
    ? 0
    : segmentIndex + 1;
}

/**
 * Ручки `path` в мировых координатах: якоря и контрольные `C` с
 * направляющими «якорь → контрольная точка». Плюс метаданные `A`-сегментов
 * для переключателей `largeArc`/`sweep` в UI (ручек радиуса/поворота у `A`
 * внутри `path` нет — полный эллипс-редактор только у standalone `arc`).
 */
export function pathVertexHandles(
  primitive: ScenePathPrimitive,
  matrix: SceneMatrix,
): { handles: VertexHandle[]; pathArcs: VertexPathArcInfo[] } {
  const handles: VertexHandle[] = [];
  const pathArcs: VertexPathArcInfo[] = [];
  const world = (local: ScenePoint): ScenePoint => applyMatrix(matrix, local);
  primitive.contours.forEach((contour, contourIndex) => {
    const info = contourAnchors(contour);
    for (let anchor = 0; anchor < info.count; anchor += 1) {
      const local = anchorPoint(contour, anchor);
      handles.push({
        id: anchorHandleId(contourIndex, anchor),
        kind: 'anchor',
        local,
        world: world(local),
        index: anchor,
        contour: contourIndex,
      });
    }
    contour.segments.forEach((segment, segmentIndex) => {
      const startAnchor = segmentIndex;
      const endAnchor = segmentEndAnchor(
        contour,
        segmentIndex,
        info.closedExplicit,
      );
      const startLocal = anchorPoint(contour, startAnchor);
      const endLocal = anchorPoint(contour, endAnchor);
      if (segment.type === 'C') {
        const c1Local: ScenePoint = { x: segment.c1x, y: segment.c1y };
        const c2Local: ScenePoint = { x: segment.c2x, y: segment.c2y };
        const c1World = world(c1Local);
        const c2World = world(c2Local);
        handles.push({
          id: controlHandleId(contourIndex, segmentIndex, 'c1'),
          kind: 'control',
          local: c1Local,
          world: c1World,
          index: segmentIndex,
          contour: contourIndex,
          segment: segmentIndex,
          control: 'c1',
          guide: { from: world(startLocal), to: c1World },
        });
        handles.push({
          id: controlHandleId(contourIndex, segmentIndex, 'c2'),
          kind: 'control',
          local: c2Local,
          world: c2World,
          index: segmentIndex,
          contour: contourIndex,
          segment: segmentIndex,
          control: 'c2',
          guide: { from: world(endLocal), to: c2World },
        });
      }
      if (segment.type === 'A') {
        pathArcs.push({
          contour: contourIndex,
          segment: segmentIndex,
          rx: segment.rx,
          ry: segment.ry,
          rotation: segment.rotation,
          largeArc: segment.largeArc,
          sweep: segment.sweep,
          startHandleId: anchorHandleId(contourIndex, startAnchor),
          endHandleId: anchorHandleId(contourIndex, endAnchor),
          localStart: startLocal,
          localEnd: endLocal,
          worldStart: world(startLocal),
          worldEnd: world(endLocal),
        });
      }
    });
  });
  return { handles, pathArcs };
}

/**
 * Строгая проверка кандидата тем же разбором, что у серверного PATCH:
 * возвращает нормализованную геометрию или `null`, если кандидат невалиден.
 */
export function validatePath(
  candidate: ScenePathPrimitive,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  try {
    const geometry = normalizeCurvePathGeometry({ ...candidate }, grid);
    return { ...candidate, ...geometry };
  } catch {
    return null;
  }
}

function withSegmentEnd(
  segment: ScenePathSegment,
  point: ScenePoint,
): ScenePathSegment {
  return { ...segment, x: point.x, y: point.y };
}

/** Заменить один сегмент контура; пустой массив сегментов запрещён. */
export function withContourSegments(
  primitive: ScenePathPrimitive,
  contourIndex: number,
  segments: ScenePathSegment[],
  start?: ScenePoint,
): ScenePathPrimitive {
  return {
    ...primitive,
    contours: primitive.contours.map((contour, index) =>
      index === contourIndex
        ? {
            closed: contour.closed,
            start: start ? { ...start } : { ...contour.start },
            segments,
          }
        : contour,
    ),
  };
}

/**
 * Перенос якоря `path` к локальной точке указателя. Якорь 0 в замкнутом
 * контуре с явным концом в `start` двигает и `start`, и последний конец,
 * сохраняя замыкание. Якорь у конца `A`-сегмента проверяется строго: если
 * полный эллипс дуги выходит из сетки, операция отклоняется (`null`).
 */
export function movePathAnchor(
  primitive: ScenePathPrimitive,
  handle: VertexHandle,
  localTarget: ScenePoint,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  if (
    !Number.isFinite(localTarget.x) ||
    !Number.isFinite(localTarget.y) ||
    handle.contour === undefined ||
    handle.index < 0
  ) {
    return null;
  }
  const contour = primitive.contours[handle.contour];
  if (!contour) return null;
  const info = contourAnchors(contour);
  if (handle.index >= info.count) return null;
  const target = gridTarget(localTarget, grid);
  const anchor = handle.index;
  const current = anchorPoint(contour, anchor);
  if (current.x === target.x && current.y === target.y) return null;
  let start = contour.start;
  let segments = contour.segments;
  if (anchor === 0) {
    start = target;
    if (info.closedExplicit) {
      const lastIndex = segments.length - 1;
      segments = segments.map((segment, index) =>
        index === lastIndex ? withSegmentEnd(segment, target) : segment,
      );
    }
  } else {
    const segmentIndex = anchor - 1;
    segments = segments.map((segment, index) =>
      index === segmentIndex ? withSegmentEnd(segment, target) : segment,
    );
  }
  const candidate = withContourSegments(
    primitive,
    handle.contour,
    segments,
    start,
  );
  return validatePath(candidate, grid);
}

/**
 * Перенос контрольной точки `C` к локальной точке указателя. Контрольные
 * точки off-grid и могут выходить за сетку в запас `2 × max(cols, rows)` —
 * туда и клэмпится; форма кубики не проверяется отдельно, только строгий
 * разбор целиком.
 */
export function movePathControl(
  primitive: ScenePathPrimitive,
  handle: VertexHandle,
  localTarget: ScenePoint,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  if (
    !Number.isFinite(localTarget.x) ||
    !Number.isFinite(localTarget.y) ||
    handle.contour === undefined ||
    handle.segment === undefined ||
    (handle.control !== 'c1' && handle.control !== 'c2')
  ) {
    return null;
  }
  const contour = primitive.contours[handle.contour];
  if (!contour) return null;
  const segment = contour.segments[handle.segment];
  if (!segment || segment.type !== 'C') return null;
  const margin = curveControlMargin(grid);
  const x = clamp(roundCoord(localTarget.x), -margin, grid.cols + margin);
  const y = clamp(roundCoord(localTarget.y), -margin, grid.rows + margin);
  const changed: ScenePathCubicSegment =
    handle.control === 'c1'
      ? { ...segment, c1x: x, c1y: y }
      : { ...segment, c2x: x, c2y: y };
  if (
    changed.c1x === segment.c1x &&
    changed.c1y === segment.c1y &&
    changed.c2x === segment.c2x &&
    changed.c2y === segment.c2y
  ) {
    return null;
  }
  const segments = contour.segments.map((item, index) =>
    index === handle.segment ? changed : item,
  );
  return validatePath(
    withContourSegments(primitive, handle.contour, segments),
    grid,
  );
}

function meetsAnchorMinimums(contour: ScenePathContour): boolean {
  const anchors = contourAnchors(contour).count;
  if (!contour.closed) return contour.segments.length >= 1 && anchors >= 2;
  if (contour.segments.length < 2 || anchors < 2) return false;
  if (contour.segments.every((segment) => segment.type === 'L')) {
    return anchors >= 3;
  }
  return true;
}

function deleteClosedExplicitAnchor(
  contour: ScenePathContour,
  anchor: number,
): ScenePathContour | null {
  const count = contour.segments.length;
  const segments = contour.segments;
  if (anchor === 0) {
    if (count < 2) return null;
    const nextStart = anchorPoint(contour, 1);
    const previous = anchorPoint(contour, count - 1);
    if (sameCurvePoint(previous, nextStart)) return null;
    const closing: ScenePathLineSegment = {
      type: 'L',
      x: nextStart.x,
      y: nextStart.y,
    };
    return {
      closed: true,
      start: { ...nextStart },
      segments: [...segments.slice(1, count - 1), closing],
    };
  }
  const previous = anchorPoint(contour, anchor - 1);
  const next = anchorPoint(contour, (anchor + 1) % count);
  if (sameCurvePoint(previous, next)) return null;
  const replacement: ScenePathLineSegment = {
    type: 'L',
    x: next.x,
    y: next.y,
  };
  return {
    closed: true,
    start: { ...contour.start },
    segments: [
      ...segments.slice(0, anchor - 1),
      replacement,
      ...segments.slice(anchor + 1),
    ],
  };
}

function deleteOpenOrImplicitAnchor(
  contour: ScenePathContour,
  anchor: number,
): ScenePathContour | null {
  const count = contour.segments.length;
  const segments = contour.segments;
  if (anchor === 0) {
    if (count < 1) return null;
    const nextSegments = segments.slice(1);
    if (nextSegments.length === 0) return null;
    return {
      closed: contour.closed,
      start: anchorPoint(contour, 1),
      segments: nextSegments,
    };
  }
  if (anchor === count) {
    if (count < 1) return null;
    const nextSegments = segments.slice(0, count - 1);
    if (nextSegments.length === 0) return null;
    return {
      closed: contour.closed,
      start: { ...contour.start },
      segments: nextSegments,
    };
  }
  const previous = anchorPoint(contour, anchor - 1);
  const next = anchorPoint(contour, anchor + 1);
  if (sameCurvePoint(previous, next)) return null;
  const replacement: ScenePathLineSegment = {
    type: 'L',
    x: next.x,
    y: next.y,
  };
  return {
    closed: contour.closed,
    start: { ...contour.start },
    segments: [
      ...segments.slice(0, anchor - 1),
      replacement,
      ...segments.slice(anchor + 1),
    ],
  };
}

/**
 * Удаление якоря `path`: соседи соединяются прямой `L` (для `C`/`A` —
 * осознанная деградация). Якорь 0 замкнутого контура с явным концом в
 * `start` удаляет и `start`, и последний сегмент; новый `start` — бывший
 * якорь 1. Если после удаления контур не проходит минимумы или строгий
 * разбор, возвращается `null`.
 */
export function deletePathAnchor(
  primitive: ScenePathPrimitive,
  handle: VertexHandle,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  if (handle.contour === undefined || handle.index < 0) return null;
  const contour = primitive.contours[handle.contour];
  if (!contour) return null;
  const info = contourAnchors(contour);
  if (handle.index >= info.count) return null;
  const nextContour = info.closedExplicit
    ? deleteClosedExplicitAnchor(contour, handle.index)
    : deleteOpenOrImplicitAnchor(contour, handle.index);
  if (!nextContour || !meetsAnchorMinimums(nextContour)) return null;
  const candidate: ScenePathPrimitive = {
    ...primitive,
    contours: primitive.contours.map((item, index) =>
      index === handle.contour ? nextContour : item,
    ),
  };
  return validatePath(candidate, grid);
}

/**
 * Удаление контрольной точки `C`: убирается пара `c1`/`c2`, сегмент
 * деградирует в прямую `L` между теми же якорями. Якоря и число сегментов не
 * меняются; вырожденный `L` в ноль отклоняется строгим разбором.
 */
export function deletePathControlPair(
  primitive: ScenePathPrimitive,
  handle: VertexHandle,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  if (handle.contour === undefined || handle.segment === undefined) return null;
  const contour = primitive.contours[handle.contour];
  if (!contour) return null;
  const segment = contour.segments[handle.segment];
  if (!segment || segment.type !== 'C') return null;
  const from = anchorPoint(contour, handle.segment);
  const end = { x: segment.x, y: segment.y };
  if (sameCurvePoint(from, end)) return null;
  const replacement: ScenePathLineSegment = {
    type: 'L',
    x: end.x,
    y: end.y,
  };
  const segments = contour.segments.map((item, index) =>
    index === handle.segment ? replacement : item,
  );
  return validatePath(
    withContourSegments(primitive, handle.contour, segments),
    grid,
  );
}

/**
 * Переключатели `largeArc`/`sweep` у `A`-сегмента `path`. Флаги меняют
 * сторону/размер дуги при тех же концах, поэтому результат проверяется
 * строго: если полный эллипс новой дуги выходит из сетки, возвращается
 * `null` (операция отклоняется). Без изменений — тоже `null`.
 */
export function applyPathArcFlags(
  primitive: ScenePathPrimitive,
  contourIndex: number,
  segmentIndex: number,
  flags: VertexPathArcFlags,
  grid: SceneGrid,
): ScenePathPrimitive | null {
  const contour = primitive.contours[contourIndex];
  if (!contour) return null;
  const segment = contour.segments[segmentIndex];
  if (!segment || segment.type !== 'A') return null;
  const largeArc = flags.largeArc ?? segment.largeArc;
  const sweep = flags.sweep ?? segment.sweep;
  if (largeArc === segment.largeArc && sweep === segment.sweep) return null;
  const changed: ScenePathArcSegment = { ...segment, largeArc, sweep };
  const segments = contour.segments.map((item, index) =>
    index === segmentIndex ? changed : item,
  );
  return validatePath(
    withContourSegments(primitive, contourIndex, segments),
    grid,
  );
}
