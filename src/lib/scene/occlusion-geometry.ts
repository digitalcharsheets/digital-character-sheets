/**
 * ─── LANDMARK: OCCLUSION GEOMETRY ─────────────────────────────────────────
 * Базовые типы и габариты экранной геометрии перекрытий. Вынесены из
 * `occlusion.ts`, чтобы и модель перекрытий, и порядок отрисовки диорамы
 * (`occlusion-order.ts`) пользовались одним набором без дублирования и без
 * цикла во время выполнения (D94).
 */

export interface OcclusionPoint {
  x: number;
  y: number;
}

export interface OcclusionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcclusionBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boundsOfPoints(
  points: readonly OcclusionPoint[],
): OcclusionBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}

export function boundsOfRect(rect: OcclusionRect): OcclusionBounds {
  return {
    minX: rect.x,
    minY: rect.y,
    maxX: rect.x + rect.width,
    maxY: rect.y + rect.height,
  };
}

export function boundsOverlap(
  first: OcclusionBounds,
  second: OcclusionBounds,
): boolean {
  return (
    first.minX < second.maxX &&
    second.minX < first.maxX &&
    first.minY < second.maxY &&
    second.minY < first.maxY
  );
}
