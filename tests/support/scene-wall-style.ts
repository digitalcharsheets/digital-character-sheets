import {
  isoProject,
  makePath,
  type DioramaPoint,
  type DioramaWallDashEdge,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { modelFor, point, wallObjectsOf } from './curve-render-shapes';
import { TEST_SCENE_GRID as GRID } from './scene-fixtures';

/** Конкретные члены union: иначе spread теряет `width`/`x` на границе модуля. */
type PolylineShape = Extract<SceneShapePrimitive, { kind: 'polyline' }>;
type RectShape = Extract<SceneShapePrimitive, { kind: 'rect' }>;

/**
 * ─── LANDMARK: WALL WIDTH / DASH TEST SHAPES ──────────────────────────────
 * Общие фикстуры и разбор геометрии для `diorama-wall-style*`: открытая
 * полилиния-стена, rect-стена и замкнутая path-стена, а также проверки
 * «есть ли кромка/угол призмы». Вынесено в support, чтобы два тестовых файла
 * R-11 не дублировали фикстуры (`dedupe:check`) и не расходились в допусках.
 */

/** Допуск сравнения точек: рендер округляет координаты до сотых. */
export const WALL_POINT_EPS = 0.011;

export function samePoint(a: DioramaPoint, b: DioramaPoint): boolean {
  return (
    Math.abs(a.x - b.x) < WALL_POINT_EPS && Math.abs(a.y - b.y) < WALL_POINT_EPS
  );
}

/**
 * Есть ли кромка между точками. Направление не важно: у почти
 * горизонтальных рёбер округление до сотых может поменять порядок концов.
 */
export function hasEdge(
  edges: readonly DioramaWallDashEdge[],
  a: DioramaPoint,
  b: DioramaPoint,
): boolean {
  return edges.some(
    (edge) =>
      (samePoint(edge.from, a) && samePoint(edge.to, b)) ||
      (samePoint(edge.from, b) && samePoint(edge.to, a)),
  );
}

/** Объект стены по id (призма ребра, куб вершины) в modelFor-сцене. */
export function wallOf(
  primitives: ScenePrimitive[],
  id: string,
): DioramaWallObject {
  const wall = wallObjectsOf(modelFor(primitives)).find(
    (object) => object.id === id,
  );
  if (!wall) throw new Error(`стена ${id} не найдена`);
  return wall;
}

/** Есть ли у призмы точка мира `(x; y)` на высоте `z` — толщина/подъём. */
export function hasCorner(
  wall: DioramaWallObject,
  x: number,
  y: number,
  z = 1,
): boolean {
  const expected = isoProject(x, y, z);
  return wall.faces.some((face) =>
    face.points.some((corner) => samePoint(corner, expected)),
  );
}

/** Шаг пунктира призмы ребра стены (`<id>:s0`). */
export function dashArray(primitive: SceneShapePrimitive): string | undefined {
  return wallOf([primitive], `${primitive.id}:s0`).dash?.dashArray;
}

/** Открытая стена вдоль +X: полилиния 4 клетки, width 0.24, dashSpacing 3. */
export const OPEN_WALL: PolylineShape = {
  id: 'sp_wall_open',
  kind: 'polyline',
  role: 'wall',
  opacity: 1,
  width: 0.24,
  dash: true,
  dashSpacing: 3,
  points: [point(0, 0), point(4, 0)],
};

/** Замкнутая rect-стена без явного `width` (дефолт 0.24; с v11 поле допустимо). */
export const WALL_RECT: RectShape = {
  id: 'sp_wall_rect',
  kind: 'rect',
  role: 'wall',
  opacity: 1,
  x: 2,
  y: 2,
  w: 4,
  h: 3,

  wallMode: 'line',
};

/**
 * Замкнутая стена-кривая: 4 вершины, `width` у path допустим схемой.
 * `makePath` (инструмент «Кривой») ширину замкнутого не ставит; у path v7
 * поле допустимо, поэтому задаём его явно — как после ножа/CSG.
 */
export function closedPath(id: string, width?: number): SceneShapePrimitive {
  const base = makePath(
    GRID,
    [point(2, 2), point(6, 2), point(6, 6), point(2, 6)],
    { role: 'wall', closed: true },
  );
  return {
    ...base,
    id,
    wallMode: 'line',
    ...(width === undefined ? {} : { width }),
  };
}
