import type { ScenePoint, ScenePrimitive } from '../../model';
import { catmullRomBeziers } from '../../path-geometry';
import {
  type CurveContour,
  type CurveRegion,
  type CurveSegment,
} from './segments';

/**
 * ─── LANDMARK: CURVE ADAPTERS ─────────────────────────────────────────────
 * Перевод примитивов сцены в мировые сегменты ядра. Ядро не знает о ролях,
 * стилях и группах: адаптер отдаёт только геометрию в координатах клеток.
 * Замкнутые фигуры дают замкнутые контуры (evenodd-заливка), открытые —
 * открытые (стены/линии). `arc` и `path` v7 добавятся сюда вместе с моделью.
 *
 * Catmull-Rom для старого `path` берётся из `path-geometry.ts` (натяжение
 * 1/6): v6-кривая обязана сохранить форму при переходе на ядро, поэтому
 * формула живёт в одном месте, а не копируется в двух.
 */

function line(a: ScenePoint, b: ScenePoint): CurveSegment {
  return { kind: 'L', a: { ...a }, b: { ...b } };
}

function ringSegments(
  points: readonly ScenePoint[],
  closed: boolean,
): CurveSegment[] {
  const count = points.length;
  if (count < 2) return [];
  const segments: CurveSegment[] = [];
  for (let index = 0; index < points.length - (closed ? 0 : 1); index += 1) {
    segments.push(line(points[index], points[(index + 1) % count]));
  }
  return segments;
}

/** Старый `path` v6: один контур из кубик Catmull-Rom (см. path-geometry). */
function catmullRomSegments(
  points: readonly ScenePoint[],
  closed: boolean,
): CurveSegment[] {
  return catmullRomBeziers(points, closed).map((segment) => ({
    kind: 'C',
    p0: { ...segment.start },
    c1: { ...segment.c1 },
    c2: { ...segment.c2 },
    p3: { ...segment.end },
  }));
}

function ellipseContour(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): CurveContour {
  // Полный эллипс — две полудуги: так у контура есть шов, который можно
  // резать и склеивать, не получая вырожденный сегмент полного оборота.
  return {
    closed: true,
    segments: [
      { kind: 'A', cx, cy, rx, ry, rotation: 0, start: 0, end: Math.PI },
      {
        kind: 'A',
        cx,
        cy,
        rx,
        ry,
        rotation: 0,
        start: Math.PI,
        end: Math.PI * 2,
      },
    ],
  };
}

/**
 * Контуры примитива в мировых сегментах. `arc` и `path` v7 обрабатываются
 * здесь же после расширения модели; для текущей схемы — rect, ellipse,
 * polygon (с дырками), polyline и v6-path.
 */
export function toCurveContours(primitive: ScenePrimitive): CurveContour[] {
  switch (primitive.kind) {
    case 'label':
      return [];
    case 'rect':
      return [
        {
          closed: true,
          segments: ringSegments(
            [
              { x: primitive.x, y: primitive.y },
              { x: primitive.x + primitive.w, y: primitive.y },
              { x: primitive.x + primitive.w, y: primitive.y + primitive.h },
              { x: primitive.x, y: primitive.y + primitive.h },
            ],
            true,
          ),
        },
      ];
    case 'ellipse':
      return [
        ellipseContour(primitive.cx, primitive.cy, primitive.rx, primitive.ry),
      ];
    case 'polygon': {
      const contours: CurveContour[] = [
        { closed: true, segments: ringSegments(primitive.points, true) },
      ];
      for (const hole of primitive.holes ?? []) {
        contours.push({ closed: true, segments: ringSegments(hole, true) });
      }
      return contours;
    }
    case 'polyline':
      return [
        { closed: false, segments: ringSegments(primitive.points, false) },
      ];
    case 'path':
      return [
        {
          closed: primitive.closed,
          segments: catmullRomSegments(primitive.points, primitive.closed),
        },
      ];
  }
}

/** Все сегменты примитива подряд (без информации о замкнутости контура). */
export function toCurveSegments(primitive: ScenePrimitive): CurveSegment[] {
  return toCurveContours(primitive).flatMap((contour) => contour.segments);
}

/**
 * Заливаемый регион примитива: только замкнутые контуры. `null` у метки,
 * полилинии и открытой кривой — они не участвуют в булевых операциях.
 */
export function toCurveRegion(primitive: ScenePrimitive): CurveRegion | null {
  const closed = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (closed.length === 0) return null;
  return { contours: closed };
}
