import { SCENE_LIMITS } from '../limits';
import type {
  SceneArcPrimitive,
  SceneGrid,
  ScenePathArcSegment,
  ScenePathContour,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
} from '../model';
import { svgArcCenter } from '../ops/curve';
import { invalid, isRecord } from './fields';
import {
  arcFullEllipseInGrid,
  curveControlCoord,
  curveControlMargin,
  curveEndpointCoords,
  curvePointInGrid,
  curveStrokeWidth,
  finiteCurveNumber,
  fullArcEllipseInGrid,
  sameCurvePoint,
} from './path';

/**
 * ─── LANDMARK: SCENE CURVE VALIDATION ─────────────────────────────────────
 * Строгий разбор точной геометрии v7: параметрической дуги `arc` и
 * контурного `path` (L/C/A). Сетка 0.5 к ним не применяется — концы, углы и
 * контрольные точки дробные; проверяются конечность, пределы холста, запас
 * контрольных точек C и габарит полного эллипса дуг. v6-форму `path`
 * (`points`/`closed`) отвергает: её конвертирует ленивое чтение
 * (`upgradeSceneV6`), а не строгий разбор записи.
 */

/** Поля v6-пути: в v7 их место заняли `contours`, поэтому ошибка называет форму. */
const V6_PATH_FIELDS = ['points', 'holes', 'closed'] as const;

type ArcGeometry = Pick<
  SceneArcPrimitive,
  'kind' | 'cx' | 'cy' | 'rx' | 'ry' | 'start' | 'end' | 'closed' | 'width'
>;

type CurvePathGeometry = Pick<
  ScenePathPrimitive,
  'kind' | 'fillRule' | 'contours' | 'width'
>;

/**
 * `arc`: осевая эллиптическая дуга в градусах (0° = +X, положительное
 * направление — по часовой в экранных координатах). `0 ≤ start < 360`,
 * `start < end < start + 360`: полный оборот 360° не храним — полный круг
 * это `ellipse`. Полный эллипс дуги обязан лежать в сетке, поэтому разрез
 * или окно внутри холста всегда дают допустимую дугу. `width` — только у
 * открытой дуги; у замкнутой (дуга + хорда) толщина не хранится.
 */
export function normalizeArcGeometry(
  value: Record<string, unknown>,
  grid: SceneGrid,
): ArcGeometry {
  for (const field of ['points', 'holes'] as const) {
    if (value[field] !== undefined) invalid(`arc.${field} is not supported`);
  }
  const closed = value.closed;
  if (typeof closed !== 'boolean') {
    invalid('arc.closed must be a boolean');
  }
  const cx = finiteCurveNumber(value.cx, 'arc.cx');
  const cy = finiteCurveNumber(value.cy, 'arc.cy');
  const rx = finiteCurveNumber(value.rx, 'arc.rx');
  const ry = finiteCurveNumber(value.ry, 'arc.ry');
  if (rx <= 0) invalid('arc.rx must be > 0');
  if (ry <= 0) invalid('arc.ry must be > 0');
  const start = finiteCurveNumber(value.start, 'arc.start');
  const end = finiteCurveNumber(value.end, 'arc.end');
  if (start < 0 || start >= 360) {
    invalid('arc.start must be 0…360 (360 exclusive)');
  }
  if (end <= start) invalid('arc.end must be greater than arc.start');
  if (end >= start + 360) invalid('arc.end must be less than arc.start + 360');
  if (!fullArcEllipseInGrid(cx, cy, rx, ry, grid)) {
    invalid(`arc full ellipse must be inside 0…${grid.cols} × 0…${grid.rows}`);
  }
  if (closed) {
    if (value.width !== undefined) {
      invalid('arc.width is allowed for open arcs only');
    }
    return { kind: 'arc', cx, cy, rx, ry, start, end, closed };
  }
  const width = curveStrokeWidth(value.width, 'arc');
  return {
    kind: 'arc',
    cx,
    cy,
    rx,
    ry,
    start,
    end,
    closed,
    ...(width === undefined ? {} : { width }),
  };
}

/**
 * `path` v7: один или несколько контуров `L`/`C`/`A`, заливка строго
 * `evenodd`. Верхнеуровневых `points`/`holes`/`closed` нет — они от v6-формы
 * и отклоняются с подсказкой. Лимиты: контуров 1…32, сегментов суммарно
 * 1…256; замкнутый контур — минимум 2 сегмента, открытый — 1. `start` и
 * концы сегментов дробные в пределах сетки, контрольные `C` — с запасом,
 * полный эллипс каждого `A` — в сетке. `width` допустим у любого v7 `path`.
 */
export function normalizeCurvePathGeometry(
  value: Record<string, unknown>,
  grid: SceneGrid,
): CurvePathGeometry {
  for (const field of V6_PATH_FIELDS) {
    if (value[field] !== undefined) {
      invalid(
        `path.${field} is not supported in v8: the v6 path form is migrated to contours`,
      );
    }
  }
  if (value.fillRule !== 'evenodd') {
    invalid(`path.fillRule must be 'evenodd'`);
  }
  if (!Array.isArray(value.contours)) {
    invalid('path.contours must be an array');
  }
  const rawContours = value.contours;
  if (
    rawContours.length === 0 ||
    rawContours.length > SCENE_LIMITS.pathContoursPerPrimitive
  ) {
    invalid(`path.contours must be 1…${SCENE_LIMITS.pathContoursPerPrimitive}`);
  }
  const contours = rawContours.map((raw, index) =>
    normalizeContour(raw, grid, index),
  );
  let segmentCount = 0;
  for (const contour of contours) segmentCount += contour.segments.length;
  if (segmentCount > SCENE_LIMITS.pathSegmentsPerPrimitive) {
    invalid(
      `path must have at most ${SCENE_LIMITS.pathSegmentsPerPrimitive} segments`,
    );
  }
  const width = curveStrokeWidth(value.width, 'path');
  return {
    kind: 'path',
    fillRule: 'evenodd',
    contours,
    ...(width === undefined ? {} : { width }),
  };
}

/**
 * Контур: `start`, `closed` и цепочка сегментов. Замкнутый контур
 * замыкается прямой в `start`, если последний сегмент не пришёл туда сам;
 * явной замыкающей L-сегмента нет, поэтому последний конец может совпадать
 * со `start` (и не считаться дважды в бюджете).
 */
function normalizeContour(
  raw: unknown,
  grid: SceneGrid,
  index: number,
): ScenePathContour {
  const label = `path.contours[${index}]`;
  if (!isRecord(raw)) invalid(`${label} must be an object`);
  const closed = raw.closed;
  if (typeof closed !== 'boolean') {
    invalid(`${label}.closed must be a boolean`);
  }
  const start = curvePointInGrid(raw.start, grid, `${label}.start`);
  if (!Array.isArray(raw.segments)) {
    invalid(`${label}.segments must be an array`);
  }
  const rawSegments = raw.segments;
  if (rawSegments.length === 0) {
    invalid(`${label}.segments must not be empty`);
  }
  const segments: ScenePathSegment[] = [];
  let previous: ScenePoint = start;
  for (let position = 0; position < rawSegments.length; position += 1) {
    const segment = normalizeSegment(
      rawSegments[position],
      previous,
      grid,
      `${label}.segments[${position}]`,
    );
    previous = { x: segment.x, y: segment.y };
    segments.push(segment);
  }
  // Один сегмент не может задать замкнутую область: нужны хотя бы два
  // (например, дуга и хорда) — это же гарантирует невырожденность заливки.
  if (closed && segments.length < 2) {
    invalid(`${label} closed contour must have at least 2 segments`);
  }
  return { closed, start, segments };
}

function normalizeSegment(
  raw: unknown,
  previous: ScenePoint,
  grid: SceneGrid,
  label: string,
): ScenePathSegment {
  if (!isRecord(raw)) invalid(`${label} must be an object`);
  switch (raw.type) {
    case 'L': {
      const end = curveEndpointCoords(raw.x, raw.y, grid, label);
      if (sameCurvePoint(end, previous)) {
        invalid(`${label} zero-length L segment is not allowed`);
      }
      return { type: 'L', x: end.x, y: end.y };
    }
    case 'C': {
      const margin = curveControlMargin(grid);
      const c1x = curveControlCoord(raw.c1x, grid.cols, margin, `${label}.c1x`);
      const c1y = curveControlCoord(raw.c1y, grid.rows, margin, `${label}.c1y`);
      const c2x = curveControlCoord(raw.c2x, grid.cols, margin, `${label}.c2x`);
      const c2y = curveControlCoord(raw.c2y, grid.rows, margin, `${label}.c2y`);
      const end = curveEndpointCoords(raw.x, raw.y, grid, label);
      return {
        type: 'C',
        c1x,
        c1y,
        c2x,
        c2y,
        x: end.x,
        y: end.y,
      };
    }
    case 'A':
      return normalizeArcSegment(raw, previous, grid, label);
    default:
      invalid(`${label}.type must be L, C or A`);
  }
}

/**
 * A-сегмент как в SVG: конец, радиусы, поворот осей и флаги. Вырожденные
 * дуги (совпавшие концы, нулевые радиусы) запрещены; полный эллипс дуги
 * проверяется по фактическим осям после F.6.6-масштабирования малых
 * радиусов, с учётом поворота осей.
 */
function normalizeArcSegment(
  raw: Record<string, unknown>,
  previous: ScenePoint,
  grid: SceneGrid,
  label: string,
): ScenePathArcSegment {
  const rx = finiteCurveNumber(raw.rx, `${label}.rx`);
  const ry = finiteCurveNumber(raw.ry, `${label}.ry`);
  if (rx <= 0) invalid(`${label}.rx must be > 0`);
  if (ry <= 0) invalid(`${label}.ry must be > 0`);
  const rotation = finiteCurveNumber(raw.rotation, `${label}.rotation`);
  const largeArc = raw.largeArc;
  if (typeof largeArc !== 'boolean') {
    invalid(`${label}.largeArc must be a boolean`);
  }
  const sweep = raw.sweep;
  if (typeof sweep !== 'boolean') {
    invalid(`${label}.sweep must be a boolean`);
  }
  const end = curveEndpointCoords(raw.x, raw.y, grid, label);
  if (sameCurvePoint(end, previous)) {
    invalid(`${label} arc endpoint must differ from the previous point`);
  }
  const arc = svgArcCenter(previous, rx, ry, rotation, largeArc, sweep, end);
  if (!arc) invalid(`${label} arc is degenerate`);
  if (!arcFullEllipseInGrid(arc, grid)) {
    invalid(
      `${label} full ellipse must be inside 0…${grid.cols} × 0…${grid.rows}`,
    );
  }
  return {
    type: 'A',
    rx,
    ry,
    rotation,
    largeArc,
    sweep,
    x: end.x,
    y: end.y,
  };
}
