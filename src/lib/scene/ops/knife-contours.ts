import type { ScenePoint } from '../model';

/**
 * ─── LANDMARK: KNIFE CONTOURS ──────────────────────────────────────────────
 * Резание контуров-ломаных для ножа: прямоугольные/полигональные стены,
 * сэмплы кривых и открытые линии. Контур задаётся вершинами и признаком
 * замкнутости; пересечения считаются по длине дуги от первой вершины, а
 * результат — дуги/куски между найденными точками.
 *
 * Здесь только геометрия в координатах сцены: точки результата не
 * привязываются к сетке (это делает сборщик примитивов), но все вычисления
 * устойчивы к вершинам и рёбрам, лежащим ровно на режущей прямой/отрезке.
 */

const POSITION_EPSILON = 1e-7;
const HIT_EPSILON = 1e-9;

export interface ContourHit {
  /** Длина дуги от первой вершины контура до точки пересечения. */
  pos: number;
  point: ScenePoint;
}

export interface PolylineContour {
  points: ScenePoint[];
  closed: boolean;
}

export interface ContourLayout {
  points: ScenePoint[];
  closed: boolean;
  /** Длина дуги от первой вершины до каждой вершины (cumulative[0] = 0). */
  cumulative: number[];
  total: number;
}

/** Собрать раскладку контура по длине дуги; `null` у вырожденного контура. */
export function createContourLayout(
  contour: PolylineContour,
): ContourLayout | null {
  const { points, closed } = contour;
  if (closed ? points.length < 3 : points.length < 2) return null;
  const cumulative: number[] = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(
      cumulative[index - 1] +
        Math.hypot(
          points[index].x - points[index - 1].x,
          points[index].y - points[index - 1].y,
        ),
    );
  }
  let total = cumulative[cumulative.length - 1];
  if (closed) {
    total += Math.hypot(
      points[0].x - points[points.length - 1].x,
      points[0].y - points[points.length - 1].y,
    );
  }
  if (total <= POSITION_EPSILON) return null;
  return { points, closed, cumulative, total };
}

/** Длина ломаной (для выбора части с подписью). */
export function polylineLength(points: readonly ScenePoint[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
  }
  return total;
}

/** Оставить не больше `max` точек, сохранив первую и последнюю. */
export function simplifyWithEnds(
  points: readonly ScenePoint[],
  max: number,
): ScenePoint[] {
  if (points.length <= max) return points.map((point) => ({ ...point }));
  if (max < 2)
    return [points[0], points[points.length - 1]].map((p) => ({ ...p }));
  const step = (points.length - 1) / (max - 1);
  const result: ScenePoint[] = [];
  let lastIndex = -1;
  for (let index = 0; index < max; index += 1) {
    let source = Math.round(index * step);
    if (source <= lastIndex) source = lastIndex + 1;
    if (source >= points.length) source = points.length - 1;
    result.push({ ...points[source] });
    lastIndex = source;
  }
  return result;
}

/** Убрать подряд идущие совпавшие точки (после привязки к сетке). */
export function dedupeAdjacent(points: readonly ScenePoint[]): ScenePoint[] {
  const result: ScenePoint[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (
      !last ||
      Math.hypot(point.x - last.x, point.y - last.y) > POSITION_EPSILON
    ) {
      result.push({ ...point });
    }
  }
  return result;
}

function edgeCount(layout: ContourLayout): number {
  return layout.closed ? layout.points.length : layout.points.length - 1;
}

function edgeAt(
  layout: ContourLayout,
  index: number,
): { start: ScenePoint; end: ScenePoint; startPos: number; length: number } {
  const count = layout.points.length;
  const start = layout.points[index];
  const end = layout.points[(index + 1) % count];
  const startPos = layout.cumulative[index];
  return {
    start,
    end,
    startPos,
    length: Math.hypot(end.x - start.x, end.y - start.y),
  };
}

function pointAtPosition(layout: ContourLayout, position: number): ScenePoint {
  const { points, closed, cumulative, total } = layout;
  let pos = position;
  if (closed) {
    pos = ((pos % total) + total) % total;
  } else {
    pos = Math.min(total, Math.max(0, pos));
  }
  const edges = edgeCount(layout);
  for (let index = 0; index < edges; index += 1) {
    const startPos = cumulative[index];
    const endPos = index + 1 < points.length ? cumulative[index + 1] : total;
    if (pos <= endPos + POSITION_EPSILON || index === edges - 1) {
      const start = points[index];
      const end = points[(index + 1) % points.length];
      if (endPos - startPos <= POSITION_EPSILON) return { ...start };
      const t = Math.min(
        1,
        Math.max(0, (pos - startPos) / (endPos - startPos)),
      );
      return {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      };
    }
  }
  return { ...points[points.length - 1] };
}

/** Дуга контура от `startPos` до `endPos` (для замкнутого `endPos` может быть > total). */
function extractContourArc(
  layout: ContourLayout,
  startPos: number,
  endPos: number,
): ScenePoint[] {
  const { points, closed, cumulative, total } = layout;
  let start = startPos;
  let end = endPos;
  if (closed) {
    if (end <= start + POSITION_EPSILON) end += total;
    // Полный оборот без разреза не является дугой: вызывающий код его не просит.
    if (end - start >= total - POSITION_EPSILON) return [];
  } else {
    start = Math.min(total, Math.max(0, start));
    end = Math.min(total, Math.max(0, end));
    if (end <= start + POSITION_EPSILON) return [];
  }
  // Вершины дуги упорядочиваем по положению на контуре: у дуги, переходящей
  // через замыкание, вершины до start идут в конце, а не в порядке массива.
  const vertices: Array<{ pos: number; point: ScenePoint }> = [];
  for (let index = 0; index < points.length; index += 1) {
    let pos = cumulative[index];
    if (closed && pos <= start + POSITION_EPSILON) pos += total;
    if (pos > start + POSITION_EPSILON && pos < end - POSITION_EPSILON) {
      vertices.push({ pos, point: { ...points[index] } });
    }
  }
  vertices.sort((left, right) => left.pos - right.pos);
  const result: ScenePoint[] = [
    pointAtPosition(layout, start),
    ...vertices.map((vertex) => vertex.point),
    pointAtPosition(layout, end),
  ];
  return dedupeAdjacent(result);
}

function sortAndDedupeHits(
  hits: ContourHit[],
  layout: ContourLayout,
): ContourHit[] {
  hits.sort((left, right) => left.pos - right.pos);
  const result: ContourHit[] = [];
  for (const hit of hits) {
    const last = result[result.length - 1];
    if (
      last &&
      (Math.abs(hit.pos - last.pos) <= 1e-6 ||
        Math.hypot(hit.point.x - last.point.x, hit.point.y - last.point.y) <=
          1e-6)
    ) {
      continue;
    }
    result.push(hit);
  }
  if (layout.closed && result.length > 1) {
    const first = result[0];
    const last = result[result.length - 1];
    if (layout.total - (last.pos - first.pos) <= 1e-6) {
      // Одна и та же точка на стыке замыкания: оставляем ту, что у начала.
      result.pop();
    }
  }
  return result;
}

function lineHits(
  layout: ContourLayout,
  a: ScenePoint,
  b: ScenePoint,
): ContourHit[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length <= HIT_EPSILON) return [];
  const sideOf = (point: ScenePoint): number =>
    (dx * (point.y - a.y) - dy * (point.x - a.x)) / length;
  const sides = layout.points.map(sideOf);
  let positive = false;
  let negative = false;
  for (const side of sides) {
    if (side > POSITION_EPSILON) positive = true;
    else if (side < -POSITION_EPSILON) negative = true;
  }
  if (layout.closed) {
    // Касание/ребро вдоль прямой не делит замкнутый контур на части.
    if (!positive || !negative) return [];
  } else if (!positive && !negative) {
    // Вся открытая линия лежит на прямой: резать нечего.
    return [];
  }
  const hits: ContourHit[] = [];
  for (let index = 0; index < layout.points.length; index += 1) {
    if (Math.abs(sides[index]) <= POSITION_EPSILON) {
      hits.push({
        pos: layout.cumulative[index],
        point: { ...layout.points[index] },
      });
    }
  }
  const edges = edgeCount(layout);
  for (let index = 0; index < edges; index += 1) {
    const first = sides[index];
    const second = sides[(index + 1) % layout.points.length];
    const opposite =
      (first > POSITION_EPSILON && second < -POSITION_EPSILON) ||
      (first < -POSITION_EPSILON && second > POSITION_EPSILON);
    if (!opposite) continue;
    const edge = edgeAt(layout, index);
    const t = first / (first - second);
    hits.push({
      pos: edge.startPos + t * edge.length,
      point: {
        x: edge.start.x + (edge.end.x - edge.start.x) * t,
        y: edge.start.y + (edge.end.y - edge.start.y) * t,
      },
    });
  }
  return sortAndDedupeHits(hits, layout);
}

function segmentHits(
  layout: ContourLayout,
  a: ScenePoint,
  b: ScenePoint,
): ContourHit[] {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  if (Math.hypot(rx, ry) <= HIT_EPSILON) return [];
  const hits: ContourHit[] = [];
  const edges = edgeCount(layout);
  for (let index = 0; index < edges; index += 1) {
    const edge = edgeAt(layout, index);
    const sx = edge.end.x - edge.start.x;
    const sy = edge.end.y - edge.start.y;
    const ax = a.x - edge.start.x;
    const ay = a.y - edge.start.y;
    const denom = sx * ry - sy * rx;
    if (Math.abs(denom) > 1e-12) {
      const u = (ax * ry - ay * rx) / denom;
      const t = (ax * sy - ay * sx) / denom;
      if (u >= -1e-9 && u <= 1 + 1e-9 && t >= -1e-9 && t <= 1 + 1e-9) {
        const clamped = Math.min(1, Math.max(0, u));
        hits.push({
          pos: edge.startPos + clamped * edge.length,
          point: {
            x: edge.start.x + sx * clamped,
            y: edge.start.y + sy * clamped,
          },
        });
      }
      continue;
    }
    // Параллельные: пересечение есть только при коллинеарном наложении.
    if (Math.abs(ax * sy - ay * sx) > 1e-9) continue;
    const lengthSquared = sx * sx + sy * sy;
    if (lengthSquared <= HIT_EPSILON) continue;
    const ua = (ax * sx + ay * sy) / lengthSquared;
    const bx = b.x - edge.start.x;
    const by = b.y - edge.start.y;
    const ub = (bx * sx + by * sy) / lengthSquared;
    const low = Math.max(0, Math.min(ua, ub));
    const high = Math.min(1, Math.max(ua, ub));
    if (high < low - 1e-9) continue;
    for (const raw of [low, high]) {
      const clamped = Math.min(1, Math.max(0, raw));
      hits.push({
        pos: edge.startPos + clamped * edge.length,
        point: {
          x: edge.start.x + sx * clamped,
          y: edge.start.y + sy * clamped,
        },
      });
    }
  }
  return sortAndDedupeHits(hits, layout);
}

/** Пересечения конечного отрезка `a`–`b` с контуром (включая касание). */
export function contourSegmentHits(
  layout: ContourLayout,
  a: ScenePoint,
  b: ScenePoint,
): ContourHit[] {
  return segmentHits(layout, a, b);
}

/**
 * Разрезать контур бесконечной прямой на дуги/куски. Замкнутый контур с
 * числом пересечений < 2 не режется (касание или ребро вдоль прямой);
 * открытый режется в каждой точке пересечения, включая концы (пустые куски
 * отбрасываются).
 */
export function splitContourByLine(
  layout: ContourLayout,
  a: ScenePoint,
  b: ScenePoint,
): ScenePoint[][] {
  const hits = lineHits(layout, a, b);
  if (layout.closed) {
    if (hits.length < 2) return [];
    const parts: ScenePoint[][] = [];
    for (let index = 0; index < hits.length; index += 1) {
      const start = hits[index].pos;
      const end =
        index + 1 < hits.length
          ? hits[index + 1].pos
          : hits[0].pos + layout.total;
      const arc = extractContourArc(layout, start, end);
      if (arc.length >= 2) parts.push(arc);
    }
    return parts;
  }
  if (hits.length === 0) return [];
  const boundaries = [0, ...hits.map((hit) => hit.pos), layout.total];
  const parts: ScenePoint[][] = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end - start <= POSITION_EPSILON) continue;
    const arc = extractContourArc(layout, start, end);
    if (arc.length >= 2) parts.push(arc);
  }
  return parts;
}

function mergeIntervals(
  intervals: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  const sorted = intervals
    .filter(([start, end]) => end - start > POSITION_EPSILON)
    .map(([start, end]) => [start, end] as [number, number])
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  const merged: Array<[number, number]> = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1] + POSITION_EPSILON) {
      last[1] = Math.max(last[1], interval[1]);
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

function gapIntervals(
  positions: readonly number[],
  windowSize: number,
  total: number,
  closed: boolean,
): Array<[number, number]> {
  const half = windowSize / 2;
  const raw: Array<[number, number]> = [];
  for (const position of positions) {
    if (closed) {
      if (windowSize >= total - POSITION_EPSILON) return [[0, total]];
      const start = position - half;
      const plan =
        start < 0
          ? ([
              [start + total, total],
              [0, position + half],
            ] as Array<[number, number]>)
          : position + half > total
            ? ([
                [start, total],
                [0, position + half - total],
              ] as Array<[number, number]>)
            : ([[start, position + half]] as Array<[number, number]>);
      raw.push(...plan);
    } else {
      const start = Math.max(0, position - half);
      const end = Math.min(total, position + half);
      if (end > start) raw.push([start, end]);
    }
  }
  return mergeIntervals(raw);
}

function complementIntervals(
  gaps: ReadonlyArray<readonly [number, number]>,
  total: number,
): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  let cursor = 0;
  for (const [start, end] of gaps) {
    if (start > cursor + POSITION_EPSILON) {
      result.push([cursor, Math.min(start, total)]);
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < total - POSITION_EPSILON) result.push([cursor, total]);
  return result;
}

/**
 * Остатки контура после вырезания проёмов: в каждом пересечении удаляется
 * отрезок дуги длиной `windowSize` (по половине в каждую сторону),
 * перекрывающиеся удаления объединяются. Замкнутый контур, у которого
 * остаток переходит через начало координат, склеивается в одну дугу.
 * Пустой массив — проём не найден или съел весь контур.
 */
export function windowRemainingIntervals(
  hitPositions: readonly number[],
  windowSize: number,
  total: number,
  closed: boolean,
): Array<[number, number]> {
  if (hitPositions.length === 0 || total <= POSITION_EPSILON) return [];
  const gaps = gapIntervals(hitPositions, windowSize, total, closed);
  if (gaps.length === 0) return [];
  let remaining = complementIntervals(gaps, total);
  if (closed && remaining.length > 1) {
    const first = remaining[0];
    const last = remaining[remaining.length - 1];
    if (first[0] <= POSITION_EPSILON && last[1] >= total - POSITION_EPSILON) {
      remaining = [...remaining.slice(1, -1), [last[0], first[1] + total]];
    }
  }
  return remaining;
}

/**
 * Вырезать проёмы из контура конечным отрезком `a`–`b`: в каждом
 * пересечении удаляется участок длиной `windowSize` по длине дуги.
 * Возвращает открытые куски/дуги; пустой массив — пересечений нет либо
 * проём съел весь контур.
 */
export function windowContour(
  layout: ContourLayout,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): ScenePoint[][] {
  const hits = segmentHits(layout, a, b);
  const remaining = windowRemainingIntervals(
    hits.map((hit) => hit.pos),
    windowSize,
    layout.total,
    layout.closed,
  );
  const parts: ScenePoint[][] = [];
  for (const [start, end] of remaining) {
    if (end - start <= POSITION_EPSILON) continue;
    const arc = extractContourArc(layout, start, end);
    if (arc.length >= 2) parts.push(arc);
  }
  return parts;
}
