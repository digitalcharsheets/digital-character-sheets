import {
  describeVertexHandles,
  type ScenePrimitive,
  type SceneRecord,
  type VertexHandle,
} from '@/lib/scene';

import {
  arcPrimitive,
  pathPrimitive,
  polygonPrimitive,
} from './scene-affine-fixtures';
import { A, sceneWith } from './transform-ops';

/**
 * ─── LANDMARK: VERTEX EDIT TEST SHAPES ────────────────────────────────────
 * Фигуры и помощники UI-тестов правки вершин: полигон без дырок, `path` с
 * кубикой, дуга, `path` с `A`-сегментом (валидным и с полным эллипсом вне
 * сетки) и поиск ручки по id. Вынесены в support, чтобы чистые и DOM-тесты
 * не дублировали контуры и boilerplate (`dedupe:check`).
 */

const POLYGON_POINTS = [
  { x: 2, y: 6 },
  { x: 6, y: 6 },
  { x: 8, y: 2 },
];

/** Полигон без дырок (4 вершины) с id `A`; overrides — точки/матрица/группа. */
export function polygonScene(
  overrides: Partial<Extract<ScenePrimitive, { kind: 'polygon' }>> = {},
): SceneRecord {
  return sceneWith(polygonPrimitive({ id: A, holes: [], ...overrides }));
}

/** Открытый `path` с L и C-сегментом (3 якоря + 2 контрольные точки). */
export function pathScene(
  overrides: Partial<Extract<ScenePrimitive, { kind: 'path' }>> = {},
): SceneRecord {
  return sceneWith(pathPrimitive({ id: A, ...overrides }));
}

/** Дуга 30°…200° (центр, rx/ry и два конца). */
export function arcScene(
  overrides: Partial<Extract<ScenePrimitive, { kind: 'arc' }>> = {},
): SceneRecord {
  return sceneWith(arcPrimitive({ id: A, ...overrides }));
}

/** `path` L + `A` (сегмент 2): валиден при обоих значениях `largeArc`. */
export function arcPathScene(
  options: { largeArc?: boolean } = {},
): SceneRecord {
  return pathScene({
    contours: [
      {
        closed: false,
        start: { x: 2, y: 6 },
        segments: [
          { type: 'L', x: 8, y: 6 },
          {
            type: 'A',
            rx: 3,
            ry: 2,
            rotation: 0,
            largeArc: options.largeArc ?? false,
            sweep: true,
            x: 11,
            y: 6,
          },
        ],
      },
    ],
  });
}

/**
 * `path` L + `A` из (1,2) в (3,2) с rx=ry=2: исходный полный эллипс в сетке,
 * а после смены `largeArc`/`sweep` — уже нет, поэтому оба переключателя
 * флагов должны гаснуть.
 */
export function blockedArcPathScene(): SceneRecord {
  return pathScene({
    contours: [
      {
        closed: false,
        start: { x: 2, y: 8 },
        segments: [
          { type: 'L', x: 1, y: 2 },
          {
            type: 'A',
            rx: 2,
            ry: 2,
            rotation: 0,
            largeArc: false,
            sweep: true,
            x: 3,
            y: 2,
          },
        ],
      },
    ],
  });
}

/** Точки полигона из сцены (ошибка теста, если примитив не полигон). */
export function polygonPoints(scene: SceneRecord): { x: number; y: number }[] {
  const shape = scene.primitives[0];
  if (shape.kind !== 'polygon') throw new Error('polygon expected');
  return shape.points;
}

/** Ручка по id из `describeVertexHandles`; отсутствие — ошибка теста. */
export function firstHandle(
  scene: SceneRecord,
  handleId: string,
): VertexHandle {
  const primitive = scene.primitives[0];
  const handle = describeVertexHandles(primitive).handles.find(
    (item) => item.id === handleId,
  );
  if (!handle) throw new Error(`handle ${handleId} not found`);
  return handle;
}

/** Треугольник (минимум вершин для удаления) с id `A`. */
export function triangleScene(): SceneRecord {
  return polygonScene({ points: POLYGON_POINTS });
}

/** Полигон из 64 точек (лимит `pointsPerPrimitive`) с id `A`. */
export function maxPointsPolygonScene(): SceneRecord {
  const points = Array.from({ length: 64 }, (_, index) => ({
    x: 2 + (index % 8) * 0.5,
    y: 2 + Math.floor(index / 8) * 0.5,
  }));
  return polygonScene({ points, holes: [] });
}
