import { distanceToSegment, pointInPolygon } from '../geometry';
import type { ScenePoint } from '../model';

/**
 * ─── LANDMARK: SCENE HIT TEST ─────────────────────────────────────────────
 * Попадание курсора в полигоны/ломаные сетки 0.5 вынесено из `ops/edit.ts`
 * (файл на бюджете 1176 строк). Ребро дырки — такая же граница полигона, как
 * и внешнее ребро: клик по нему выбирает полигон, а не фигуру под ним.
 */

/** Габариты колец: общий быстрый отсев до перебора рёбер. */
function ringsBounds(rings: readonly (readonly ScenePoint[])[]) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const ring of rings) {
    for (const point of ring) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Точка в пределах `tolerance` от любого ребра кольца (кольцо замкнуто). */
function nearRing(
  point: ScenePoint,
  ring: readonly ScenePoint[],
  tolerance: number,
): boolean {
  for (let index = 0; index < ring.length; index += 1) {
    const next = ring[(index + 1) % ring.length];
    if (distanceToSegment(point, ring[index], next) <= tolerance) return true;
  }
  return false;
}

/**
 * Попадание в полигон с дырками: заливка по evenodd (внутри внешнего кольца
 * и вне дырок) плюс допуск у рёбер внешнего кольца и всех дырок. Внутри
 * дырки вдали от её границы попадания нет — клик проходит к фигуре под
 * полигоном; на границе дырки полигон выбирается.
 */
export function polygonContainsPoint(
  points: readonly ScenePoint[],
  holes: readonly (readonly ScenePoint[])[] | undefined,
  point: ScenePoint,
  tolerance: number,
): boolean {
  const rings = holes && holes.length > 0 ? [points, ...holes] : [points];
  const inHole = (holes ?? []).some((hole) => pointInPolygon(point, hole));
  if (!inHole && pointInPolygon(point, points)) return true;
  const bounds = ringsBounds(rings);
  if (
    point.x < bounds.x - tolerance ||
    point.x > bounds.x + bounds.w + tolerance ||
    point.y < bounds.y - tolerance ||
    point.y > bounds.y + bounds.h + tolerance
  ) {
    return false;
  }
  return rings.some((ring) => nearRing(point, ring, tolerance));
}

/** Попадание в открытую ломаную: только расстояние до её звеньев. */
export function polylineContainsPoint(
  points: readonly ScenePoint[],
  point: ScenePoint,
  tolerance: number,
): boolean {
  for (let index = 1; index < points.length; index += 1) {
    if (
      distanceToSegment(point, points[index - 1], points[index]) <= tolerance
    ) {
      return true;
    }
  }
  return false;
}
