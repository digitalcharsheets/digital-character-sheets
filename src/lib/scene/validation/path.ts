import { SCENE_LIMITS } from '../limits';
import type { SceneGrid, ScenePathPrimitive } from '../model';
import { invalid, isRecord } from './fields';
import { normalizePoints } from './points';
import type { GeometryContext } from './snap';

/**
 * Разбор геометрии `path`: `closed` обязателен, у замкнутой кривой минимум
 * три опорные точки и нет толщины, у открытой — минимум две и `width`
 * 0.1…2. Дырок у кривой нет (это не полигон); неизвестные поля отбрасываются,
 * как и у остальных фигур.
 */
export function normalizePathGeometry(
  value: Record<string, unknown>,
  grid: SceneGrid,
  ctx: GeometryContext,
): Pick<ScenePathPrimitive, 'kind' | 'points' | 'closed' | 'width'> {
  if (!isRecord(value)) invalid('primitive.geometry must be an object');
  if (typeof value.closed !== 'boolean') {
    invalid('path.closed must be a boolean');
  }
  const closed = value.closed;
  const points = normalizePoints(
    value.points,
    grid,
    ctx,
    closed
      ? SCENE_LIMITS.minPointsPerClosedPrimitive
      : SCENE_LIMITS.minPointsPerPrimitive,
  );
  if (value.holes !== undefined) {
    invalid('holes are allowed for polygons only');
  }
  if (closed) {
    if (value.width !== undefined) {
      invalid('width is allowed for open paths only');
    }
    return { kind: 'path', points, closed };
  }
  if (value.width === undefined) {
    return { kind: 'path', points, closed };
  }
  if (
    typeof value.width !== 'number' ||
    !Number.isFinite(value.width) ||
    value.width < SCENE_LIMITS.strokeWidthMin ||
    value.width > SCENE_LIMITS.strokeWidthMax
  ) {
    invalid(
      `path.width must be ${SCENE_LIMITS.strokeWidthMin}…${SCENE_LIMITS.strokeWidthMax}`,
    );
  }
  return { kind: 'path', points, closed, width: value.width };
}
