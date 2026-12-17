import { SCENE_LIMITS } from '../limits';
import type { SceneGrid, ScenePoint } from '../model';
import { invalid, isRecord } from './fields';
import { coordinateInRange, type GeometryContext } from './snap';

/**
 * Разбор массивов точек контуров: общие правила для полигонов, линий и
 * дырок. Вынесено из основного валидатора, чтобы `polygon`/`polyline`
 * проверялись одной арифметикой сетки 0.5 (точная геометрия v7 `arc`/`path`
 * живёт в `curves.ts`).
 */

export function normalizePoint(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): ScenePoint {
  if (!isRecord(value)) invalid('point must be an object');
  if (!coordinateInRange(value.x, grid.cols, 'x', ctx)) {
    invalid(`point.x must be snapped inside 0…${grid.cols}`);
  }
  if (!coordinateInRange(value.y, grid.rows, 'y', ctx)) {
    invalid(`point.y must be snapped inside 0…${grid.rows}`);
  }
  return { x: value.x, y: value.y };
}

export function normalizePoints(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
  min: number = SCENE_LIMITS.minPointsPerPrimitive,
): ScenePoint[] {
  if (!Array.isArray(value)) invalid('geometry.points must be an array');
  if (value.length < min || value.length > SCENE_LIMITS.pointsPerPrimitive) {
    invalid(
      `geometry.points must be ${min}…${SCENE_LIMITS.pointsPerPrimitive}`,
    );
  }
  return value.map((point) => normalizePoint(point, grid, ctx));
}

/** Дырки полигона: кольцо минимум из трёх точек. */
export function normalizeHoles(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): ScenePoint[][] {
  if (!Array.isArray(value)) invalid('geometry.holes must be an array');
  if (value.length > SCENE_LIMITS.pointsPerPrimitive) {
    invalid('too many polygon holes');
  }
  return value.map((ring) =>
    normalizePoints(ring, grid, ctx, SCENE_LIMITS.minPointsPerClosedPrimitive),
  );
}
