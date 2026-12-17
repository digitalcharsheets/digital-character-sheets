import type {
  SceneArcPrimitive,
  ScenePathContour,
  ScenePoint,
  ScenePrimitive,
} from '../../model';
import {
  arcPointAtAngle,
  segmentEnd,
  segmentStart,
  svgArcCenter,
  type CurveArc,
  type CurveContour,
  type CurveRegion,
  type CurveSegment,
} from './segments';
import { CURVE_EPS } from './tolerances';

/**
 * ─── LANDMARK: CURVE ADAPTERS ─────────────────────────────────────────────
 * Перевод примитивов сцены в мировые сегменты ядра. Ядро не знает о ролях,
 * стилях и группах: адаптер отдаёт только геометрию в координатах клеток.
 * Замкнутые фигуры дают замкнутые контуры (evenodd-заливка), открытые —
 * открытые (стены/линии).
 *
 * `path` v7 переносится один в один: старт + сегменты L/C/A; `A` строится
 * через `svgArcCenter` (SVG F.6.5/F.6.6), поэтому дуга остаётся дугой на том
 * же эллипсе. Замкнутый контур получает замыкающую прямую, если последний
 * сегмент не пришёл в старт: ядро работает с кольцами, а SVG-`Z` — лишь
 * сокращение. Открытые контуры ядру тоже видны (`toCurveContours`), но
 * регионом не являются (`toCurveRegion`).
 *
 * `arc`-примитив: открытая дуга — один `A`; замкнутая — `A` и хорда `L`
 * от конца дуги к началу (область «дуга + хорда»).
 *
 * Catmull-Rom старого v6-`path` живёт в `path-geometry.ts` (`catmullRomBeziers`)
 * для миграции `upgradeSceneV6`; адаптер v6-форму не читает.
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

/** Дуга `arc`-примитива в мировых сегментах: `A` и, у замкнутой, хорда. */
function arcPrimitiveContour(primitive: SceneArcPrimitive): CurveContour {
  const { cx, cy, rx, ry } = primitive;
  if (
    ![cx, cy, rx, ry, primitive.start, primitive.end].every(Number.isFinite) ||
    !(rx > 0 && ry > 0)
  ) {
    // Валидатор такие дуги не пропускает; для ядра это просто пустая
    // геометрия, а не исключение посреди рендера или булевой операции.
    return { closed: primitive.closed, segments: [] };
  }
  const arc: CurveArc = {
    kind: 'A',
    cx,
    cy,
    rx,
    ry,
    rotation: 0,
    start: (primitive.start * Math.PI) / 180,
    end: (primitive.end * Math.PI) / 180,
  };
  const start = arcPointAtAngle(arc, arc.start);
  const end = arcPointAtAngle(arc, arc.end);
  const segments: CurveSegment[] = [arc];
  if (primitive.closed) {
    // Полный оборот (не хранится валидатором) дал бы нулевую хорду: её
    // пропускаем, кольцо и так замкнуто дугой.
    if (Math.hypot(end.x - start.x, end.y - start.y) > CURVE_EPS.point) {
      segments.push(line(end, start));
    }
  }
  return { closed: primitive.closed, segments };
}

/**
 * Контур v7-`path` в мировых сегментах. Текущая точка ведётся по реальным
 * концам сегментов: у `A` это точка на построенной дуге, поэтому стыки
 * следующего сегмента сходятся без зазора, даже если сохранённый `x,y`
 * отличается от тригонометрии на 1e-13.
 */
function pathContourToCurve(contour: ScenePathContour): CurveContour {
  const segments: CurveSegment[] = [];
  let current: ScenePoint = { x: contour.start.x, y: contour.start.y };
  for (const segment of contour.segments) {
    const end: ScenePoint = { x: segment.x, y: segment.y };
    if (segment.type === 'L') {
      // Валидатор нулевые L не пропускает; если такой всё же пришёл, ядру
      // он не нужен — точка просто остаётся на месте.
      if (Math.hypot(end.x - current.x, end.y - current.y) > CURVE_EPS.point) {
        segments.push(line(current, end));
      }
      current = end;
      continue;
    }
    if (segment.type === 'C') {
      segments.push({
        kind: 'C',
        p0: current,
        c1: { x: segment.c1x, y: segment.c1y },
        c2: { x: segment.c2x, y: segment.c2y },
        p3: end,
      });
      current = end;
      continue;
    }
    const arc = svgArcCenter(
      current,
      segment.rx,
      segment.ry,
      segment.rotation,
      segment.largeArc,
      segment.sweep,
      end,
    );
    if (arc) {
      segments.push(arc);
      current = segmentEnd(arc);
      continue;
    }
    // Вырожденная `A`: нулевые радиусы в SVG — это прямая, а совпавшие
    // концы — пропуск сегмента (полный оборот в A-сегменте не хранится).
    if (Math.hypot(end.x - current.x, end.y - current.y) > CURVE_EPS.point) {
      segments.push(line(current, end));
    }
    current = end;
  }
  if (contour.closed && segments.length > 0) {
    const ringStart = segmentStart(segments[0]);
    if (
      Math.hypot(current.x - ringStart.x, current.y - ringStart.y) >
      CURVE_EPS.point
    ) {
      segments.push(line(current, ringStart));
    }
  }
  return { closed: contour.closed, segments };
}

/**
 * Контуры примитива в мировых сегментах. `path` v7 отдаёт контур на каждый
 * свой контур (замкнутые и открытые), `arc` — один контур; старые фигуры —
 * rect/ellipse/polygon (с дырками)/polyline.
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
    case 'arc':
      return [arcPrimitiveContour(primitive)];
    case 'path':
      return primitive.contours.map(pathContourToCurve);
  }
}

/** Все сегменты примитива подряд (без информации о замкнутости контура). */
export function toCurveSegments(primitive: ScenePrimitive): CurveSegment[] {
  return toCurveContours(primitive).flatMap((contour) => contour.segments);
}

/**
 * Заливаемый регион примитива: только замкнутые контуры. `null` у метки,
 * полилинии, открытой дуги и `path` без замкнутых контуров — они не
 * участвуют в булевых операциях.
 */
export function toCurveRegion(primitive: ScenePrimitive): CurveRegion | null {
  const closed = toCurveContours(primitive).filter(
    (contour) => contour.closed && contour.segments.length > 0,
  );
  if (closed.length === 0) return null;
  return { contours: closed };
}
