import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  SceneArcPrimitive,
  SceneGrid,
  ScenePathContour,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
  ScenePrimitive,
  SceneShapePrimitive,
} from '../model';
import { PATH_DEFAULT_WIDTH } from '../path-geometry';
import {
  arcPointAtAngle,
  arcSweep,
  crossSegmentWithLine,
  CURVE_EPS,
  curveComponentsArea,
  segmentEnd,
  segmentLength,
  segmentParamAtLength,
  segmentStart,
  splitSegmentAt,
  toCurveContours,
  type CurveArc,
  type CurveComponent,
  type CurveLine,
  type CurveSegment,
} from './curve';

/**
 * ─── LANDMARK: KNIFE CURVES ───────────────────────────────────────────────
 * Общий слой ножа для кривых: стиль/толщина, перевод сегментов ядра в
 * примитивы `arc`/`path` и обратно, сборка `path` с прижатием дробных
 * «хвостов» к сетке и разбиение контура прямой. Геометрия остаётся строгой:
 * `A`/`C` не уплотняются, точки концов — точные (off-grid), а в старые
 * `polygon`/`polyline` попадают только старые формы (их привязка к 0.5 — в
 * `knife-walls.ts`).
 *
 * Контуры ядра всегда замкнуты инвариантом `segmentEnd ≈ segmentStart`;
 * модель v7 разрешает неявное замыкание, поэтому замыкающий `L` пишется
 * только когда конец реально не пришёл в начало.
 */

const TWO_PI = Math.PI * 2;
/** Порог нулевого `L` и совпадения концов — как у strict-валидатора v7. */
export const KNIFE_POINT_EPS = 1e-6;
/** Минимальная длина куска стены: короче — это точка/касание, не часть. */
const MIN_PIECE_LENGTH = 1e-6;
/** Минимальная площадь стороны/пересечения: ниже — разрез был касанием. */
export const KNIFE_MIN_AREA = 1e-7;

/**
 * Внутренний сигнал «геометрический сбой»: диспетчер ножа ловит его и
 * отменяет операцию целиком, не оставляя частичных разрезов.
 */
class KnifeGeometryAbort extends Error {
  constructor() {
    super('knife geometry failure');
    this.name = 'KnifeGeometryAbort';
  }
}

export function abortKnifeGeometry(): never {
  throw new KnifeGeometryAbort();
}

// ─── Стиль и толщина ────────────────────────────────────────────────────────

export function styleFields(source: SceneShapePrimitive): {
  role: SceneShapePrimitive['role'];
  opacity: number;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
} {
  return {
    role: source.role,
    opacity: source.opacity,
    ...(source.dash === undefined ? {} : { dash: source.dash }),
    ...(source.dashSpacing === undefined
      ? {}
      : { dashSpacing: source.dashSpacing }),
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
  };
}

/** Толщина части стены: исходная (в пределах лимита) или 0.24 по умолчанию. */
export function wallWidth(source: SceneShapePrimitive): number {
  const raw = 'width' in source ? source.width : undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(
      SCENE_LIMITS.strokeWidthMax,
      Math.max(SCENE_LIMITS.strokeWidthMin, raw),
    );
  }
  return PATH_DEFAULT_WIDTH;
}

/** Толщина заливки (v11: у любой фигуры) наследуется; без `width` — не появляется. */
export function fillWidth(source: SceneShapePrimitive): number | undefined {
  return source.width;
}

// ─── Мелкая геометрия ───────────────────────────────────────────────────────

export function pointDistance(a: ScenePoint, b: ScenePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Отрезок ядра по двум точкам сцены. */
export function curveLineSegment(a: ScenePoint, b: ScenePoint): CurveLine {
  return { kind: 'L', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
}

function cloneCurveSegment(seg: CurveSegment): CurveSegment {
  if (seg.kind === 'L') return { kind: 'L', a: { ...seg.a }, b: { ...seg.b } };
  if (seg.kind === 'A') return { ...seg };
  return {
    kind: 'C',
    p0: { ...seg.p0 },
    c1: { ...seg.c1 },
    c2: { ...seg.c2 },
    p3: { ...seg.p3 },
  };
}

/** Участок [t0, t1] сегмента без смены типа (L/A/C). */
function sliceCurveSegment(
  seg: CurveSegment,
  t0: number,
  t1: number,
): CurveSegment {
  if (t0 <= 1e-12 && t1 >= 1 - 1e-12) return cloneCurveSegment(seg);
  const [head] = splitSegmentAt(seg, t1);
  if (t0 <= 1e-12) return head;
  const [, tail] = splitSegmentAt(head, t0 / t1);
  return tail;
}

/** Суммарная длина цепочки сегментов (для выбора части с подписью). */
function curvePiecesLength(pieces: readonly CurveSegment[]): number {
  let total = 0;
  for (const seg of pieces) total += segmentLength(seg);
  return total;
}

// ─── Дуги: углы и примитивы ─────────────────────────────────────────────────

function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/** Угол в [0, 360); 360 из-за погрешности прижимается к нулю. */
function normalizedStartDegrees(radians: number): number {
  let degrees = toDegrees(radians) % 360;
  if (degrees < 0) degrees += 360;
  if (degrees >= 360 - 1e-9) degrees = 0;
  return degrees;
}

/** Дуга с положительным sweep (по возрастанию угла) — форма примитива `arc`. */
function positiveCurveArc(arc: CurveArc): CurveArc {
  return arcSweep(arc) >= 0
    ? { ...arc }
    : { ...arc, start: arc.end, end: arc.start };
}

function arcAnglesDegrees(
  arc: CurveArc,
): { start: number; end: number } | null {
  const positive = positiveCurveArc(arc);
  const sweepDeg = toDegrees(arcSweep(positive));
  if (!(sweepDeg > 1e-7) || sweepDeg >= 360 - 1e-9) return null;
  const start = normalizedStartDegrees(positive.start);
  return { start, end: start + sweepDeg };
}

/**
 * `arc`-примитив из дуги ядра: углы (start ∈ [0,360), end = start + sweep),
 * стиль/подпись источника и хвост (`closed` + `width`, с v11 у обеих дуг).
 * Непредставимая дуга (нулевой или полный оборот) — null.
 */
function arcPrimitiveFromCurve(
  arc: CurveArc,
  source: SceneShapePrimitive,
  label: string | undefined,
  tail: { closed: true; width?: number } | { closed: false; width: number },
): SceneArcPrimitive | null {
  const angles = arcAnglesDegrees(arc);
  if (!angles) return null;
  return {
    id: newScenePrimitiveId(),
    ...styleFields(source),
    ...(label === undefined ? {} : { label }),
    kind: 'arc',
    cx: arc.cx,
    cy: arc.cy,
    rx: arc.rx,
    ry: arc.ry,
    start: angles.start,
    end: angles.end,
    ...tail,
  };
}

/** Открытая дуга-стена: `width` обязателен, углы — точные (off-grid). */
function makeOpenArcPrimitive(
  arc: CurveArc,
  source: SceneShapePrimitive,
  label: string | undefined,
  width: number,
): SceneArcPrimitive | null {
  return arcPrimitiveFromCurve(arc, source, label, { closed: false, width });
}

/** Закрытая дуга-заливка (дуга + хорда); с v11 сохраняет `width` источника. */
export function makeClosedArcPrimitive(
  arc: CurveArc,
  source: SceneShapePrimitive,
  label: string | undefined,
): SceneArcPrimitive | null {
  const width = fillWidth(source);
  return arcPrimitiveFromCurve(arc, source, label, {
    closed: true,
    ...(width === undefined ? {} : { width }),
  });
}

// ─── Контуры `path` из сегментов ядра ───────────────────────────────────────

/**
 * Канон осей A-сегмента: `rx ≥ ry`, поворот в `[0, 180)`. Мировые дуги из
 * SVD уже дают `rx = σ1 ≥ σ2 = ry`, но поворот φ бывает отрицательным или
 * 180°; перестановка осей с +90° и приведение поворота по модулю 180° не
 * меняют ни эллипс, ни концы, ни направление обхода, зато результат совпадает
 * с каноном CSG-маппинга и корпуса (`rotation: 180` → `0`).
 */
function canonicalArcAxes(arc: CurveArc): {
  rx: number;
  ry: number;
  rotation: number;
} {
  let rx = arc.rx;
  let ry = arc.ry;
  let rotation = arc.rotation;
  if (rx < ry) {
    const swap = rx;
    rx = ry;
    ry = swap;
    rotation += Math.PI / 2;
  }
  rotation -= Math.floor(rotation / Math.PI) * Math.PI;
  if (rotation < 0) rotation += Math.PI;
  // Шум на точных 0°/180° иначе давал бы rotation ≈ 180 — вне канона.
  if (rotation <= CURVE_EPS.angle || rotation >= Math.PI - CURVE_EPS.angle) {
    rotation = 0;
  }
  return { rx, ry, rotation };
}

function pushArcSegment(out: ScenePathSegment[], arc: CurveArc): void {
  const sweep = arcSweep(arc);
  const end = arcPointAtAngle(arc, arc.end);
  const axes = canonicalArcAxes(arc);
  out.push({
    type: 'A',
    rx: axes.rx,
    ry: axes.ry,
    rotation: toDegrees(axes.rotation),
    largeArc: Math.abs(sweep) > Math.PI,
    sweep: sweep > 0,
    x: end.x,
    y: end.y,
  });
}

/**
 * Дописать сегмент ядра в контур модели. `cursor` — предыдущая точка модели:
 * по ней отбрасываются нулевые `L`/`A` (валидатор v7 запрещает L короче
 * 1e-6 и A с концом в предыдущей точке). Полный оборот дуги модель хранить
 * не умеет — он делится на две полудуги.
 */
function appendCurveSegment(
  out: ScenePathSegment[],
  seg: CurveSegment,
  cursor: ScenePoint,
): ScenePoint {
  if (seg.kind === 'L') {
    if (pointDistance(cursor, seg.b) <= KNIFE_POINT_EPS) return cursor;
    out.push({ type: 'L', x: seg.b.x, y: seg.b.y });
    return { x: seg.b.x, y: seg.b.y };
  }
  if (seg.kind === 'C') {
    out.push({
      type: 'C',
      c1x: seg.c1.x,
      c1y: seg.c1.y,
      c2x: seg.c2.x,
      c2y: seg.c2.y,
      x: seg.p3.x,
      y: seg.p3.y,
    });
    return { x: seg.p3.x, y: seg.p3.y };
  }
  const sweep = arcSweep(seg);
  const end = segmentEnd(seg);
  if (
    !(Math.abs(sweep) > 1e-9) ||
    pointDistance(cursor, end) <= KNIFE_POINT_EPS
  ) {
    return cursor;
  }
  if (Math.abs(sweep) >= TWO_PI - 1e-9) {
    const middle = seg.start + sweep / 2;
    pushArcSegment(out, { ...seg, end: middle });
    pushArcSegment(out, { ...seg, start: middle });
  } else {
    pushArcSegment(out, seg);
  }
  return { x: end.x, y: end.y };
}

/**
 * Контур модели из цепочки сегментов ядра. У замкнутого контура замыкающий
 * `L` дописывается, только если последний сегмент не пришёл в `start`;
 * одиночный сегмент в замкнутом контуре недопустим (валидатор v7 требует
 * минимум два) — это вырожденный случай, отменяющий операцию.
 */
export function buildPathContour(
  segments: readonly CurveSegment[],
  closed: boolean,
): ScenePathContour | null {
  const usable = segments.filter(
    (seg) => segmentLength(seg) > MIN_PIECE_LENGTH,
  );
  if (usable.length === 0) return null;
  const start = segmentStart(usable[0]);
  const out: ScenePathSegment[] = [];
  let cursor: ScenePoint = { ...start };
  for (const seg of usable) {
    cursor = appendCurveSegment(out, seg, cursor);
  }
  if (closed) {
    if (pointDistance(cursor, start) > KNIFE_POINT_EPS) {
      out.push({ type: 'L', x: start.x, y: start.y });
    }
    if (out.length < 2) return null;
  } else if (out.length === 0) {
    return null;
  }
  return { closed, start: { x: start.x, y: start.y }, segments: out };
}

/**
 * Прижать вершины контура к сетке: пересечения ядра/`polygon-clipping` на
 * границе карты могут дать −1e-16, а strict-валидатор требует точного
 * `[0, cols] × [0, rows]`. Сдвигаются только «хвосты» (≤1e-9), off-grid
 * концы и форма не меняются; схлопнувшиеся L/A отбрасываются (у замкнутого
 * контура замыкание неявное).
 */
function clampContourToGrid(
  contour: ScenePathContour,
  grid: SceneGrid,
): ScenePathContour {
  const clamp = (value: number, max: number): number =>
    Math.min(max, Math.max(0, value));
  const toGrid = (point: ScenePoint): ScenePoint => ({
    x: clamp(point.x, grid.cols),
    y: clamp(point.y, grid.rows),
  });
  const start = toGrid(contour.start);
  const segments: ScenePathSegment[] = [];
  let previous: ScenePoint = start;
  for (const segment of contour.segments) {
    const end = toGrid({ x: segment.x, y: segment.y });
    const collapsed = pointDistance(previous, end) <= KNIFE_POINT_EPS;
    if (segment.type === 'L') {
      if (!collapsed) segments.push({ type: 'L', x: end.x, y: end.y });
    } else if (segment.type === 'A') {
      if (!collapsed) {
        segments.push({
          type: 'A',
          rx: segment.rx,
          ry: segment.ry,
          rotation: segment.rotation,
          largeArc: segment.largeArc,
          sweep: segment.sweep,
          x: end.x,
          y: end.y,
        });
      }
    } else {
      segments.push({
        type: 'C',
        c1x: segment.c1x,
        c1y: segment.c1y,
        c2x: segment.c2x,
        c2y: segment.c2y,
        x: end.x,
        y: end.y,
      });
    }
    previous = end;
  }
  if (contour.closed && segments.length < 2) abortKnifeGeometry();
  return { closed: contour.closed, start, segments };
}

/** Собрать `path` v7 из готовых контуров с проверкой лимитов модели. */
export function makePathPrimitive(
  contours: ScenePathContour[],
  source: SceneShapePrimitive,
  label: string | undefined,
  width: number | undefined,
  grid?: SceneGrid,
): ScenePathPrimitive {
  if (
    contours.length === 0 ||
    contours.length > SCENE_LIMITS.pathContoursPerPrimitive
  ) {
    abortKnifeGeometry();
  }
  const prepared = grid
    ? contours.map((contour) => clampContourToGrid(contour, grid))
    : contours;
  const segments = prepared.reduce(
    (total, contour) => total + contour.segments.length,
    0,
  );
  if (segments <= 0 || segments > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    abortKnifeGeometry();
  }
  return {
    id: newScenePrimitiveId(),
    ...styleFields(source),
    ...(label === undefined ? {} : { label }),
    kind: 'path',
    fillRule: 'evenodd',
    contours: prepared,
    ...(width === undefined ? {} : { width }),
  };
}

function closedLoopContour(
  segments: readonly CurveSegment[],
): ScenePathContour {
  const contour = buildPathContour(segments, true);
  if (!contour) abortKnifeGeometry();
  return contour;
}

/** Компонента заливки (внешняя петля + дырки) → замкнутый `path`. */
function componentToPathPrimitive(
  component: CurveComponent,
  source: SceneShapePrimitive,
  label: string | undefined,
  width: number | undefined,
  extraContours: ScenePathContour[] = [],
  grid?: SceneGrid,
): ScenePathPrimitive {
  const contours: ScenePathContour[] = [
    closedLoopContour(component.outer.segments),
  ];
  for (const hole of component.holes) {
    contours.push(closedLoopContour(hole.segments));
  }
  contours.push(...extraContours);
  return makePathPrimitive(contours, source, label, width, grid);
}

/**
 * Компоненты заливки → части-`path`: одна компонента — один примитив
 * (дырки внутри неё — внутренние контуры), подпись — у самой большой по
 * площади, при равенстве у первой. `extraContours` (открытые контуры
 * исходного `path`) остаются за первой частью, чтобы не потерять обводку.
 */
export function componentsToPathPrimitives(
  components: CurveComponent[],
  source: SceneShapePrimitive,
  width: number | undefined,
  extraContours: ScenePathContour[] = [],
  grid?: SceneGrid,
): ScenePrimitive[] | null {
  if (components.length === 0) return null;
  const areas = components.map((component) => curveComponentsArea([component]));
  let labelIndex = 0;
  for (let index = 0; index < areas.length; index += 1) {
    if (!Number.isFinite(areas[index])) abortKnifeGeometry();
    if (areas[index] > areas[labelIndex]) labelIndex = index;
  }
  return components.map((component, index) =>
    componentToPathPrimitive(
      component,
      source,
      index === labelIndex ? source.label : undefined,
      width,
      index === 0 ? extraContours : [],
      grid,
    ),
  );
}

/**
 * Открытые контуры `path`: они не входят в заливку, но при разрезе/вырезе
 * заливки обязаны сохраниться — их прикрепляют к первой части результата.
 */
export function openContoursOfPath(
  primitive: SceneShapePrimitive,
): ScenePathContour[] {
  if (primitive.kind !== 'path') return [];
  const contours: ScenePathContour[] = [];
  for (const contour of toCurveContours(primitive)) {
    if (contour.closed) continue;
    const built = buildPathContour(contour.segments, false);
    if (built) contours.push(built);
  }
  return contours;
}

// ─── Кусок стены → примитив ─────────────────────────────────────────────────

/**
 * Кусок контура-стены: одиночная дуга у источника-дуги/эллипса остаётся
 * `arc` (точные углы), всё остальное — открытый `path` с L/C/A; у `path`
 * источник всегда даёт `path`, чтобы не менять тип геометрии.
 */
export function wallPiecesToPrimitives(
  pieces: CurveSegment[][],
  source: SceneShapePrimitive,
  allowArc: boolean,
  grid?: SceneGrid,
): ScenePrimitive[] | null {
  const usable = pieces.filter(
    (piece) => curvePiecesLength(piece) > MIN_PIECE_LENGTH,
  );
  if (usable.length === 0) return null;
  const lengths = usable.map((piece) => curvePiecesLength(piece));
  let labelIndex = 0;
  for (let index = 1; index < lengths.length; index += 1) {
    if (lengths[index] > lengths[labelIndex]) labelIndex = index;
  }
  const created: ScenePrimitive[] = [];
  for (let index = 0; index < usable.length; index += 1) {
    const piece = usable[index];
    const label = index === labelIndex ? source.label : undefined;
    if (allowArc && piece.length === 1 && piece[0].kind === 'A') {
      const arc = makeOpenArcPrimitive(
        piece[0],
        source,
        label,
        wallWidth(source),
      );
      if (arc) created.push(arc);
      continue;
    }
    const contour = buildPathContour(piece, false);
    if (!contour) continue;
    created.push(
      makePathPrimitive([contour], source, label, wallWidth(source), grid),
    );
  }
  return created.length > 0 ? created : null;
}

// ─── Разбиение границы прямой ───────────────────────────────────────────────

interface LineHitEvent {
  segIndex: number;
  t: number;
  point: ScenePoint;
}

function lineEventsForSegments(
  segments: readonly CurveSegment[],
  a: ScenePoint,
  b: ScenePoint,
): LineHitEvent[] {
  const events: LineHitEvent[] = [];
  for (let index = 0; index < segments.length; index += 1) {
    const hits = crossSegmentWithLine(segments[index], a, b);
    for (const hit of hits) {
      events.push({ segIndex: index, t: hit.t, point: hit.point });
    }
  }
  return events;
}

function clampParam(t: number): number {
  return Math.min(1, Math.max(0, t));
}

/** Позиция на контуре в единицах «номер сегмента + параметр» [0, n). */
function closedEventPositions(
  events: readonly LineHitEvent[],
  count: number,
): number[] {
  const positions: number[] = [];
  for (const event of events) {
    let pos = event.segIndex + clampParam(event.t);
    if (pos >= count - 1e-7 || pos <= 1e-7) pos = 0;
    positions.push(pos);
  }
  positions.sort((left, right) => left - right);
  const unique: number[] = [];
  for (const pos of positions) {
    const last = unique[unique.length - 1];
    if (last !== undefined && pos - last <= 1e-7) continue;
    unique.push(pos);
  }
  if (
    unique.length > 1 &&
    count - (unique[unique.length - 1] - unique[0]) <= 1e-7
  ) {
    unique.pop();
  }
  return unique;
}

/** Открытый контур: позиции разрезов, включая границы 0 и n. */
function openEventPositions(
  events: readonly LineHitEvent[],
  count: number,
): number[] {
  const inside: number[] = [];
  for (const event of events) {
    const pos = event.segIndex + clampParam(event.t);
    if (pos > 1e-7 && pos < count - 1e-7) inside.push(pos);
  }
  inside.sort((left, right) => left - right);
  const positions: number[] = [0];
  for (const pos of inside) {
    const last = positions[positions.length - 1];
    if (pos - last > 1e-7) positions.push(pos);
  }
  if (count - positions[positions.length - 1] > 1e-7) positions.push(count);
  return positions;
}

/**
 * Участок контура между позициями fromPos и toPos (fromPos < toPos,
 * toPos может превышать n на замыкании). Сегменты режутся без смены типа,
 * нулевые куски отбрасываются.
 */
function extractSegmentsRange(
  segments: readonly CurveSegment[],
  fromPos: number,
  toPos: number,
): CurveSegment[] {
  const count = segments.length;
  const result: CurveSegment[] = [];
  const firstIndex = Math.floor(fromPos + 1e-9);
  for (let step = firstIndex; step < toPos - 1e-9; step += 1) {
    const seg = segments[((step % count) + count) % count];
    const localFrom = Math.max(0, fromPos - step);
    const localTo = Math.min(1, toPos - step);
    if (localTo - localFrom <= 1e-9) continue;
    const piece = sliceCurveSegment(seg, localFrom, localTo);
    if (segmentLength(piece) > MIN_PIECE_LENGTH) result.push(piece);
  }
  return result;
}

/**
 * Разбить замкнутый контур в точках пересечения с прямой. Решение «прямая
 * действительно делит контур» принимает вызывающий (через площадь сторон
 * региона); здесь только режутся сегменты в найденных узлах.
 */
export function splitClosedBoundaryByLine(
  segments: readonly CurveSegment[],
  a: ScenePoint,
  b: ScenePoint,
): CurveSegment[][] {
  if (segments.length === 0) return [];
  const events = lineEventsForSegments(segments, a, b);
  if (events.length === 0) return [];
  const positions = closedEventPositions(events, segments.length);
  if (positions.length < 2) return [];
  const pieces: CurveSegment[][] = [];
  for (let index = 0; index < positions.length; index += 1) {
    const from = positions[index];
    const to =
      index + 1 < positions.length
        ? positions[index + 1]
        : positions[0] + segments.length;
    const chain = extractSegmentsRange(segments, from, to);
    if (chain.length > 0) pieces.push(chain);
  }
  return pieces;
}

function segmentLiesOnLine(
  seg: CurveSegment,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return false;
  const onLine = (point: ScenePoint): boolean =>
    Math.abs(dx * (point.y - a.y) - dy * (point.x - a.x)) / length <=
    CURVE_EPS.onCurve;
  if (seg.kind === 'L') return onLine(seg.a) && onLine(seg.b);
  if (seg.kind === 'C') {
    return onLine(seg.p0) && onLine(seg.c1) && onLine(seg.c2) && onLine(seg.p3);
  }
  return false;
}

/**
 * Разбить открытую цепочку в точках пересечения с прямой. Возвращает куски
 * между границами и узлами; один кусок означает, что разрез не состоялся
 * (прямая задела только конец или совпала с цепочкой) — решает вызывающий.
 */
export function splitOpenBoundaryByLine(
  segments: readonly CurveSegment[],
  a: ScenePoint,
  b: ScenePoint,
): CurveSegment[][] {
  if (segments.length === 0) return [];
  if (segments.every((seg) => segmentLiesOnLine(seg, a, b))) return [];
  const events = lineEventsForSegments(segments, a, b);
  if (events.length === 0) return [];
  const positions = openEventPositions(events, segments.length);
  const pieces: CurveSegment[][] = [];
  for (let index = 0; index + 1 < positions.length; index += 1) {
    const chain = extractSegmentsRange(
      segments,
      positions[index],
      positions[index + 1],
    );
    if (chain.length > 0) pieces.push(chain);
  }
  return pieces;
}

// ─── Выборка участка контура по длине дуги (Window) ─────────────────────────

/**
 * Участок контура по длине дуги. Для открытого контура [start, end] внутри
 * [0, total]; для замкнутого end может быть больше total (перенос через
 * начало). Сегменты режутся по параметру, найденному инверсией длины, тип
 * L/A/C сохраняется, лишние нулевые куски отбрасываются.
 */
export function extractChainByLength(
  segments: readonly CurveSegment[],
  lengths: readonly number[],
  total: number,
  startLength: number,
  endLength: number,
  closed: boolean,
): CurveSegment[] {
  if (!(total > 1e-9) || !(endLength - startLength > MIN_PIECE_LENGTH)) {
    return [];
  }
  const result: CurveSegment[] = [];
  const pushRange = (fromLength: number, toLength: number): void => {
    if (!(toLength - fromLength > 1e-9)) return;
    let cumulative = 0;
    for (let index = 0; index < segments.length; index += 1) {
      const seg = segments[index];
      const segLength = lengths[index];
      const segStart = cumulative;
      const segEnd = cumulative + segLength;
      cumulative = segEnd;
      const lo = Math.max(segStart, fromLength);
      const hi = Math.min(segEnd, toLength);
      if (!(hi - lo > 1e-9)) continue;
      if (lo <= segStart + 1e-9 && hi >= segEnd - 1e-9) {
        result.push(cloneCurveSegment(seg));
        continue;
      }
      const t0 = segmentParamAtLength(seg, lo - segStart);
      const t1 = segmentParamAtLength(seg, hi - segStart);
      if (!(t1 - t0 > 1e-12)) continue;
      const piece = sliceCurveSegment(seg, t0, t1);
      if (segmentLength(piece) > MIN_PIECE_LENGTH) result.push(piece);
    }
  };
  if (closed) {
    const start = ((startLength % total) + total) % total;
    const span = endLength - startLength;
    const end = start + span;
    if (end <= total) {
      pushRange(start, end);
    } else {
      pushRange(start, total);
      pushRange(0, end - total);
    }
  } else {
    pushRange(
      Math.min(total, Math.max(0, startLength)),
      Math.min(total, Math.max(0, endLength)),
    );
  }
  return result;
}
