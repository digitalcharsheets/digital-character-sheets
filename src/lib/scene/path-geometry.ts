import { distanceToSegment, pointInPolygon } from './geometry';
import type { ScenePathPrimitive, ScenePoint } from './model';
import { SCENE_CELL_PX } from './palette';

/**
 * ─── LANDMARK: PATH GEOMETRY ──────────────────────────────────────────────
 * Кривая Безье для примитива `path`: опорные точки проходят через плавную
 * Catmull-Rom-интерполяцию, а не ломаную. Один расчёт сегментов питает и
 * SVG-`d` (flat/skew), и сэмплы для bounds/hit-test/boolean/ножа/диорамы:
 * иначе картинка и попадание курсора разошлись бы.
 *
 * Catmull-Rom с натяжением 1/6 переводится в кубические Безье без изменения
 * формы: для сегмента P1→P2 контрольные точки — P1 + (P2−P0)/6 и
 * P2 − (P3−P1)/6. У открытой кривой концы дублируются (P0 на старте, Pn на
 * конце), у замкнутой соседи берутся по кругу, и контур замыкается.
 */

/** Толщина открытой линии по умолчанию в клетках (как у полилинии). */
export const PATH_DEFAULT_WIDTH = 0.24;
/** Сколько сэмплов снимать с одного сегмента кривой по умолчанию. */
export const PATH_SAMPLES_PER_SEGMENT = 8;

const BEZIER_TENSION = 1 / 6;

interface PathSegment {
  c1: ScenePoint;
  c2: ScenePoint;
  end: ScenePoint;
}

/** Кубика Catmull-Rom в форме Безье: начало, две контрольные точки, конец. */
export interface CatmullRomBezier {
  start: ScenePoint;
  c1: ScenePoint;
  c2: ScenePoint;
  end: ScenePoint;
}

/**
 * Опорные точки плавной кривой → кубические Безье (натяжение 1/6). Формула
 * вынесена наружу, потому что её же использует адаптер ядра кривых: миграция
 * v6→v7 обязана сохранить форму старого `path` до последнего коэффициента.
 */
export function catmullRomBeziers(
  points: readonly ScenePoint[],
  closed: boolean,
): CatmullRomBezier[] {
  const count = points.length;
  if (count < 2) return [];
  const segmentCount = closed ? count : count - 1;
  const beziers: CatmullRomBezier[] = [];
  for (let index = 0; index < segmentCount; index += 1) {
    const p1 = points[index];
    const p2 = points[(index + 1) % count];
    const p0 = closed
      ? points[(index - 1 + count) % count]
      : points[Math.max(0, index - 1)];
    const p3 = closed
      ? points[(index + 2) % count]
      : points[Math.min(count - 1, index + 2)];
    beziers.push({
      start: p1,
      c1: {
        x: p1.x + (p2.x - p0.x) * BEZIER_TENSION,
        y: p1.y + (p2.y - p0.y) * BEZIER_TENSION,
      },
      c2: {
        x: p2.x - (p3.x - p1.x) * BEZIER_TENSION,
        y: p2.y - (p3.y - p1.y) * BEZIER_TENSION,
      },
      end: p2,
    });
  }
  return beziers;
}

function cubicSegments(primitive: ScenePathPrimitive): PathSegment[] {
  return catmullRomBeziers(primitive.points, primitive.closed).map(
    ({ c1, c2, end }) => ({ c1, c2, end }),
  );
}

function cubicPoint(
  start: ScenePoint,
  segment: PathSegment,
  t: number,
): ScenePoint {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * start.x + b * segment.c1.x + c * segment.c2.x + d * segment.end.x,
    y: a * start.y + b * segment.c1.y + c * segment.c2.y + d * segment.end.y,
  };
}

/**
 * Сэмплы плавной кривой в координатах клеток: у открытой — от первой
 * опорной точки до последней, у замкнутой — кольцо без повторения первой
 * точки в конце (как у полигона).
 */
export function pathToPolyline(
  primitive: ScenePathPrimitive,
  samplesPerSegment: number = PATH_SAMPLES_PER_SEGMENT,
): ScenePoint[] {
  const points = primitive.points;
  if (points.length === 0) return [];
  if (points.length === 1) return [{ ...points[0] }];
  const samples = Math.max(1, Math.floor(samplesPerSegment));
  const segments = cubicSegments(primitive);
  const result: ScenePoint[] = [{ ...points[0] }];
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    for (let step = 1; step <= samples; step += 1) {
      // Замкнутая кривая на последнем шаге возвращается в первую точку:
      // дублировать её в кольце не нужно.
      if (
        primitive.closed &&
        index === segments.length - 1 &&
        step === samples
      ) {
        continue;
      }
      result.push(cubicPoint(points[index], segment, step / samples));
    }
  }
  return result;
}

function round(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function svgPoint(point: ScenePoint, scale: number): string {
  return `${round(point.x * scale)} ${round(point.y * scale)}`;
}

/**
 * SVG-`d` для flat/skew в пикселях viewBox (`SCENE_CELL_PX`): `M` и `C`-
 * команды кубических Безье; замкнутый контур закрывается `Z`. Диорама
 * проецирует сэмплы сама: у неё своя изометрия и экструзия.
 */
export function pathToSvgD(primitive: ScenePathPrimitive): string {
  const points = primitive.points;
  if (points.length === 0) return '';
  const scale = SCENE_CELL_PX;
  if (points.length === 1) {
    return `M ${svgPoint(points[0], scale)}`;
  }
  const commands = [`M ${svgPoint(points[0], scale)}`];
  const segments = cubicSegments(primitive);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    commands.push(
      `C ${svgPoint(segment.c1, scale)} ${svgPoint(segment.c2, scale)} ${svgPoint(
        segment.end,
        scale,
      )}`,
    );
  }
  return `${commands.join(' ')}${primitive.closed ? ' Z' : ''}`;
}

/**
 * Попадание курсора в кривую. Замкнутая — как полигон по сэмплам плюс
 * допуск у контура; открытая — расстояние до сэмплированной линии с учётом
 * половины толщины, иначе тонкую кривую нельзя было бы выбрать мышью.
 */
export function pathContainsPoint(
  primitive: ScenePathPrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  const samples = pathToPolyline(primitive);
  if (samples.length < 2) return false;
  if (primitive.closed) {
    if (samples.length >= 3 && pointInPolygon(point, samples)) return true;
    for (let index = 0; index < samples.length; index += 1) {
      const next = samples[(index + 1) % samples.length];
      if (distanceToSegment(point, samples[index], next) <= tolerance) {
        return true;
      }
    }
    return false;
  }
  const threshold = tolerance + (primitive.width ?? PATH_DEFAULT_WIDTH) / 2;
  for (let index = 1; index < samples.length; index += 1) {
    if (
      distanceToSegment(point, samples[index - 1], samples[index]) <= threshold
    ) {
      return true;
    }
  }
  return false;
}
