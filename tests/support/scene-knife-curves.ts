import { expect } from 'vitest';

import {
  addPrimitive,
  arcLength,
  makeEllipse,
  makePath,
  makePolyline,
  makeRect,
  parseSceneValue,
  segmentLength,
  splitClosedPrimitivesByLine,
  toCurveContours,
  type PlaneBounds,
  type SceneArcPrimitive,
  type ScenePathArcSegment,
  type ScenePathContour,
  type ScenePathCubicSegment,
  type ScenePathLineSegment,
  type ScenePathPrimitive,
  type ScenePathSegment,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneShapePrimitive,
  type SplitClosedPrimitivesResult,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID, makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: KNIFE CURVES TEST HELPERS ──────────────────────────────────
 * Общие конструкторы v7-геометрии для тестов ножа: дуги, контуры `path`,
 * `path`-круги из двух дуг и сцена из набора примитивов. Вынесены в
 * support, чтобы тестовые файлы не дублировали boilerplate (и не росли
 * клоны в `dedupe:check`).
 */

export const point = (x: number, y: number): ScenePoint => ({ x, y });

/** Сцена с заданными примитивами (первый — на своём месте в z-order). */
export function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = makeTestScene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

export function expectValidScene(record: SceneRecord): void {
  expect(() => parseSceneValue(record, null, true)).not.toThrow();
}

export const line = (x: number, y: number): ScenePathLineSegment => ({
  type: 'L',
  x,
  y,
});

export const cubic = (
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x: number,
  y: number,
): ScenePathCubicSegment => ({
  type: 'C',
  c1x,
  c1y,
  c2x,
  c2y,
  x,
  y,
});

export function arcSeg(
  x: number,
  y: number,
  options: {
    rx?: number;
    ry?: number;
    rotation?: number;
    largeArc?: boolean;
    sweep?: boolean;
  } = {},
): ScenePathArcSegment {
  return {
    type: 'A',
    rx: options.rx ?? 3,
    ry: options.ry ?? 3,
    rotation: options.rotation ?? 0,
    largeArc: options.largeArc ?? false,
    sweep: options.sweep ?? true,
    x,
    y,
  };
}

/** Замкнутый контур из вершин: start = первая, L до остальных, замыкание неявное. */
export function polygonContour(
  points: readonly ScenePoint[],
): ScenePathContour {
  return {
    closed: true,
    start: { ...points[0] },
    segments: points.slice(1).map((item) => line(item.x, item.y)),
  };
}

export function rectContour(
  x: number,
  y: number,
  w: number,
  h: number,
): ScenePathContour {
  return {
    closed: true,
    start: point(x, y),
    segments: [line(x + w, y), line(x + w, y + h), line(x, y + h)],
  };
}

export type ArcExtra = Partial<
  Pick<
    SceneArcPrimitive,
    | 'role'
    | 'opacity'
    | 'label'
    | 'dash'
    | 'dashSpacing'
    | 'groupId'
    | 'closed'
    | 'width'
    | 'wallMode'
  >
>;

/** Примитив `arc`: по умолчанию открытая стена-дуга радиуса 3 вокруг (8,8). */
export function arcPrimitive(
  id: string,
  geometry: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    start: number;
    end: number;
  },
  extra: ArcExtra = {},
): SceneArcPrimitive {
  return {
    id,
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    closed: false,
    ...geometry,
    ...extra,
  };
}

export type PathExtra = Partial<
  Pick<
    ScenePathPrimitive,
    | 'role'
    | 'opacity'
    | 'label'
    | 'dash'
    | 'dashSpacing'
    | 'groupId'
    | 'width'
    | 'wallMode'
  >
>;

/** Примитив `path` v7: по умолчанию заливка-пол. */
export function pathPrimitive(
  id: string,
  contours: ScenePathContour[],
  extra: PathExtra = {},
): ScenePathPrimitive {
  return {
    id,
    kind: 'path',
    fillRule: 'evenodd',
    role: 'floor',
    opacity: 1,
    contours,
    ...extra,
  };
}

/** Круг-заливка `path` из двух строгих дуг (без `ellipse`-примитива). */
export function circlePath(
  id: string,
  cx: number,
  cy: number,
  radius: number,
  extra: PathExtra = {},
): ScenePathPrimitive {
  return pathPrimitive(
    id,
    [
      {
        closed: true,
        start: point(cx + radius, cy),
        segments: [
          arcSeg(cx - radius, cy, { rx: radius, ry: radius, sweep: true }),
          arcSeg(cx + radius, cy, { rx: radius, ry: radius, sweep: true }),
        ],
      },
    ],
    {
      ...(extra.role === 'wall' && extra.wallMode === undefined
        ? { wallMode: 'line' as const }
        : {}),
      ...extra,
    },
  );
}

/** Все сегменты `path`-части подряд (для проверки сохранности C/A). */
export function pathSegments(
  primitive: ScenePathPrimitive,
): ScenePathSegment[] {
  return primitive.contours.flatMap((contour) => contour.segments);
}

/** Длина контура по сегментам `L` (для проверки проёмов и щелей). */
export function segmentTypeCount(
  primitive: ScenePathPrimitive,
  type: ScenePathSegment['type'],
): number {
  return pathSegments(primitive).filter((segment) => segment.type === type)
    .length;
}

/** Части, созданные последним разрезом (в порядке createdIds). */
export function createdParts(
  result: SplitClosedPrimitivesResult,
): ScenePrimitive[] {
  const created = new Set(result.createdIds);
  return result.scene.primitives.filter((primitive) =>
    created.has(primitive.id),
  );
}

export function createdPaths(
  result: SplitClosedPrimitivesResult,
): ScenePathPrimitive[] {
  return createdParts(result).filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

export function createdArcs(
  result: SplitClosedPrimitivesResult,
): SceneArcPrimitive[] {
  return createdParts(result).filter(
    (primitive): primitive is SceneArcPrimitive => primitive.kind === 'arc',
  );
}

type PolygonPart = Extract<SceneShapePrimitive, { kind: 'polygon' }>;

export function createdPolygons(
  result: SplitClosedPrimitivesResult,
): PolygonPart[] {
  return createdParts(result).filter(
    (primitive): primitive is PolygonPart => primitive.kind === 'polygon',
  );
}

/** Типы сегментов `path`-части подряд (A/L/C) — для проверки строгости. */
export function pathTypes(part: ScenePathPrimitive): string[] {
  return pathSegments(part).map((segment) => segment.type);
}

/** Первый сегмент `A` в `path`-части (ошибка, если дуги нет). */
export function firstArcSegment(part: ScenePathPrimitive): ScenePathArcSegment {
  const segment = pathSegments(part).find((item) => item.type === 'A');
  if (!segment || segment.type !== 'A') {
    throw new Error('в path-части нет сегмента A');
  }
  return segment;
}

/** «Окно» по одной заливке: щель `windowSize` вдоль отрезка `a`–`b`. */
export function windowFill(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  extra: ScenePrimitive[] = [],
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive, ...extra),
    [primitive.id],
    a,
    b,
    { mode: 'window', windowSize },
  );
}

/** Созданные части любой формы (без меток). */
export function createdShapes(
  result: SplitClosedPrimitivesResult,
): SceneShapePrimitive[] {
  return createdParts(result).filter(
    (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
  );
}

type PolylinePart = Extract<SceneShapePrimitive, { kind: 'polyline' }>;

/** Созданные открытые `polyline` (старые стены и Window по ним). */
export function createdPolylines(
  result: SplitClosedPrimitivesResult,
): PolylinePart[] {
  return createdParts(result).filter(
    (primitive): primitive is PolylinePart => primitive.kind === 'polyline',
  );
}

/** Длина дуги-примитива (`arc`) по её углам — ядром L/A/C. */
export function arcLengthOf(arc: SceneArcPrimitive): number {
  return arcLength({
    kind: 'A',
    cx: arc.cx,
    cy: arc.cy,
    rx: arc.rx,
    ry: arc.ry,
    rotation: 0,
    start: (arc.start * Math.PI) / 180,
    end: (arc.end * Math.PI) / 180,
  });
}

/** Точка на дуге-примитиве по углу в градусах (для проверки концов). */
export function arcPoint(arc: SceneArcPrimitive, angleDeg: number): ScenePoint {
  const radians = (angleDeg * Math.PI) / 180;
  return {
    x: arc.cx + Math.cos(radians) * arc.rx,
    y: arc.cy + Math.sin(radians) * arc.ry,
  };
}

/** Длина всех контуров примитива по сегментам ядра (A/C — точно). */
export function contourLength(primitive: ScenePrimitive): number {
  return toCurveContours(primitive).reduce(
    (total, contour) =>
      total +
      contour.segments.reduce(
        (sum, segment) => sum + segmentLength(segment),
        0,
      ),
    0,
  );
}

/** Split одной фигуры бесконечной прямой `a`–`b`. */
export function splitWallAt(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive),
    [primitive.id],
    a,
    b,
  );
}

/** «Окно» по одной стене: проём `windowSize` вокруг отрезка `a`–`b`. */
export function windowWallAt(
  primitive: ScenePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
): SplitClosedPrimitivesResult | null {
  return splitClosedPrimitivesByLine(
    sceneWith(primitive),
    [primitive.id],
    a,
    b,
    { mode: 'window', windowSize },
  );
}

/** Результат не null и проходит strict v7. */
export function expectValidResult(
  result: SplitClosedPrimitivesResult | null,
): void {
  expect(result).not.toBeNull();
  expectValidScene(result!.scene);
}

/** Габариты с точностью до знака после запятой (аналитика даёт 1e-15). */
export function expectBoundsClose(
  actual: PlaneBounds,
  expected: PlaneBounds,
  digits = 9,
): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
  expect(actual.w).toBeCloseTo(expected.w, digits);
  expect(actual.h).toBeCloseTo(expected.h, digits);
}

// ─── Общие фикстуры ножа ────────────────────────────────────────────────────

/** Эллипс-стена (8,8) r=3 с подписью/стилем (Split/Window стен). */
export const KNIFE_WALL_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000001',
  label: 'Башня',
  opacity: 0.8,
  dash: true,
  dashSpacing: 2,
};

/** Прямоугольная стена [2,10]×[2,10] с подписью/стилем. */
export const KNIFE_WALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(10, 10), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000002',
  label: 'Комната',
  opacity: 0.6,
  dash: true,
  dashSpacing: 3,
};

/** Полигон-стена с дыркой [2,12]² и дыркой [6,8]². */
export const KNIFE_WALL_DONUT: SceneShapePrimitive = {
  id: 'sp_0000000006',
  kind: 'polygon',
  role: 'wall',
  opacity: 1,
  label: 'Кольцо',
  points: [point(2, 2), point(12, 2), point(12, 12), point(2, 12)],
  holes: [[point(6, 6), point(8, 6), point(8, 8), point(6, 8)]],

  wallMode: 'line',
};

/** Заполненный эллипс (8,8) r=3: вода, подпись, пунктир, группа. */
export const KNIFE_WATER_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(5, 5), point(11, 11), 'water')!,
  id: 'sp_0000000001',
  label: 'Озеро',
  opacity: 0.7,
  dash: true,
  dashSpacing: 3,
  groupId: 'grp_0000000002',
};

/** Старые формы для таргетинга: пол [2,8]×[2,8]. */
export const KNIFE_FLOOR_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(2, 2), point(8, 8), 'floor')!,
  id: 'sp_0000000011',
};

/** Старые формы для таргетинга: стена [10,14]×[2,8]. */
export const KNIFE_OLD_WALL_RECT: SceneShapePrimitive = {
  ...makeRect(GRID, point(10, 2), point(14, 8), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000012',
};

/** Старые формы для таргетинга: открытая стена y=10. */
export const KNIFE_OPEN_WALL: SceneShapePrimitive = {
  ...makePolyline([point(2, 10), point(12, 10)], 'wall'),
  id: 'sp_0000000013',
};

/** Старые формы для таргетинга: открытая не-стена y=12. */
export const KNIFE_OPEN_DECOR: SceneShapePrimitive = {
  ...makePolyline([point(2, 12), point(12, 12)], 'decor'),
  id: 'sp_0000000014',
};

/** Старые формы для таргетинга: эллипс-стена [16,22]×[2,8]. */
export const KNIFE_OLD_WALL_ELLIPSE: SceneShapePrimitive = {
  ...makeEllipse(GRID, point(16, 2), point(22, 8), 'wall')!,
  wallMode: 'line',
  id: 'sp_0000000015',
};

/** Старые формы для таргетинга: замкнутая path-стена [16,20]×[10,14]. */
export const KNIFE_OLD_WALL_CLOSED_PATH: ScenePathPrimitive = {
  ...makePath(
    GRID,
    [point(16, 10), point(20, 10), point(20, 14), point(16, 14)],
    { role: 'wall', closed: true },
  ),
  wallMode: 'line',
  id: 'sp_0000000016',
};

/** Старые формы для таргетинга: открытая не-стена-path y=14. */
export const KNIFE_OPEN_DECOR_PATH: ScenePathPrimitive = {
  ...makePath(GRID, [point(2, 14), point(8, 14)], {
    role: 'decor',
    closed: false,
  }),
  id: 'sp_0000000017',
};
