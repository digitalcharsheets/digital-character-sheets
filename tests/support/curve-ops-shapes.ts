import { expect } from 'vitest';

import {
  addPrimitive,
  booleanCurved,
  makeRect,
  parseSceneValue,
  polygonArea,
  subtractFromPrimitives,
  toCurveRegion,
  type SceneArcPrimitive,
  type ScenePathContour,
  type ScenePathLineSegment,
  type ScenePathPrimitive,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';

import { TEST_SCENE_GRID as GRID, makeTestScene } from './scene-fixtures';

/**
 * ─── LANDMARK: CURVE OPS TEST SHAPES ──────────────────────────────────────
 * Общие фикстуры и инварианты тестов `ops/edit` и Boolean/CSG для
 * `arc`/v7 `path`: конструкторы фигур (`rect`, `arc`, `path`, `lPath`),
 * сцена из набора примитивов, площадь результата по точному evenodd-ядру
 * (независимый оракул для L) и проверки формы результата. Вынесены в
 * support, чтобы тестовые файлы не дублировали boilerplate (`dedupe:check`).
 * Только для тестов.
 */

export const point = (x: number, y: number): ScenePoint => ({ x, y });

let nextId = 0;
/** Детерминированный id примитива: уникален в пределах файла-теста. */
export function nextPrimitiveId(): string {
  nextId += 1;
  return `sp_${String(nextId).padStart(10, '0')}`;
}

export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  role: ScenePrimitiveRole = 'floor',
): SceneShapePrimitive {
  return makeRect(GRID, point(x, y), point(x + w, y + h), role)!;
}

export interface ArcShapeOptions {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  start: number;
  end: number;
  closed: boolean;
  role?: ScenePrimitiveRole;
  label?: string;
  dash?: boolean;
  width?: number;
  wallMode?: SceneArcPrimitive['wallMode'];
}

/** Примитив `arc`: по умолчанию заливка-вода; `width` — только у открытой. */
export function arc(options: ArcShapeOptions): SceneArcPrimitive {
  return {
    id: nextPrimitiveId(),
    kind: 'arc',
    role: options.role ?? 'water',
    opacity: 1,
    cx: options.cx,
    cy: options.cy,
    rx: options.rx,
    ry: options.ry,
    start: options.start,
    end: options.end,
    closed: options.closed,
    ...(options.label === undefined ? {} : { label: options.label }),
    ...(options.dash === undefined ? {} : { dash: options.dash }),
    ...(options.width === undefined ? {} : { width: options.width }),
    ...(options.wallMode === undefined ? {} : { wallMode: options.wallMode }),
  };
}

export const line = (x: number, y: number): ScenePathLineSegment => ({
  type: 'L',
  x,
  y,
});

/** Сцена с заданными примитивами: порядок аргументов = z-order. */
export function sceneWith(...primitives: ScenePrimitive[]): SceneRecord {
  let next = makeTestScene();
  for (const primitive of primitives) next = addPrimitive(next, primitive);
  return next;
}

/** Все `path` сцены в порядке отрисовки. */
export function paths(record: SceneRecord): ScenePathPrimitive[] {
  return record.primitives.filter(
    (primitive): primitive is ScenePathPrimitive => primitive.kind === 'path',
  );
}

/** Произвольный v7 `path`; по умолчанию — заливка-вода, evenodd. */
export function path(
  contours: ScenePathContour[],
  extra: Partial<ScenePathPrimitive> = {},
): ScenePathPrimitive {
  return {
    id: nextPrimitiveId(),
    kind: 'path',
    role: 'water',
    opacity: 1,
    fillRule: 'evenodd',
    contours,
    ...extra,
  };
}

export type LPathOptions = Pick<
  Partial<ScenePathPrimitive>,
  'role' | 'label' | 'dash' | 'dashSpacing' | 'width' | 'wallMode'
>;

/** Замкнутый L-контур из вершин: start = первая, L до остальных, замыкание неявное. */
export function closedContour(points: readonly ScenePoint[]): ScenePathContour {
  return {
    closed: true,
    start: { ...points[0] },
    segments: points.slice(1).map((item) => line(item.x, item.y)),
  };
}

/** `path` из замкнутых L-контуров: точные вершины и площадь, без сглаживания. */
export function lPath(
  contours: readonly (readonly ScenePoint[])[],
  options: LPathOptions = {},
): ScenePathPrimitive {
  return path(contours.map(closedContour), options);
}

/**
 * Площадь заливки `path` по точному evenodd-ядру — независимый оракул для
 * L-контуров: результат Boolean/CSG не проверяется его же булевой
 * библиотекой.
 */
export function pathArea(primitive: ScenePrimitive): number {
  const region = toCurveRegion(primitive);
  if (!region) throw new Error('expected closed path');
  const result = booleanCurved('union', region, { contours: [] });
  if (!result.ok) throw new Error(`booleanCurved: ${result.reason}`);
  return result.area;
}

export function totalPathArea(record: SceneRecord): number {
  return paths(record).reduce((sum, primitive) => sum + pathArea(primitive), 0);
}

/** Площадь полигона с дырками (старые операнды Boolean). */
export function polygonShapeArea(primitive: ScenePrimitive): number {
  if (primitive.kind !== 'polygon') throw new Error('expected polygon');
  const holes = primitive.holes ?? [];
  return (
    polygonArea(primitive.points) -
    holes.reduce((sum, ring) => sum + polygonArea(ring), 0)
  );
}

export function totalPolygonArea(record: SceneRecord): number {
  return record.primitives.reduce(
    (sum, primitive) => sum + polygonShapeArea(primitive),
    0,
  );
}

/** Полигон-кольцо 2…10 с дыркой 4…8 (площадь 48): база старых Boolean-тестов. */
export function ringWithHole(
  role: ScenePrimitiveRole = 'floor',
): SceneShapePrimitive {
  return {
    id: 'sp_AAAAAAAAAA',
    kind: 'polygon',
    role,
    opacity: 1,
    points: [point(2, 2), point(10, 2), point(10, 10), point(2, 10)],
    holes: [[point(4, 4), point(8, 4), point(8, 8), point(4, 8)]],
  };
}

/** Результат Boolean/CSG из одних L обязан быть off-grid `path` из замкнутых L. */
export function expectPathResult(
  primitive: ScenePrimitive,
): ScenePathPrimitive {
  expect(primitive.kind).toBe('path');
  if (primitive.kind !== 'path') throw new Error('expected path');
  expect(primitive.fillRule).toBe('evenodd');
  for (const contour of primitive.contours) {
    expect(contour.closed).toBe(true);
    expect(contour.segments.length).toBeGreaterThanOrEqual(2);
    for (const segment of contour.segments) expect(segment.type).toBe('L');
  }
  return primitive;
}

/** Единственный `path` результата, прошедший `expectPathResult`. */
export function singlePathResult(record: SceneRecord): ScenePathPrimitive {
  const parts = paths(record);
  expect(parts).toHaveLength(1);
  return expectPathResult(parts[0]);
}

/** Вычитание `clip` из явной базы `base`: сцена `[base, clip]`, база первая. */
export function subtractFromBase(
  base: ScenePrimitive,
  clip: ScenePrimitive,
): SceneRecord | null {
  return subtractFromPrimitives(sceneWith(base, clip), base.id, [
    base.id,
    clip.id,
  ]);
}

/** Сцена результата проходит строгий разбор v7 (как PATCH). */
export function expectValidScene(record: SceneRecord): void {
  expect(() => parseSceneValue(record, null, false)).not.toThrow();
}

export function expectBounds(
  actual: { x: number; y: number; w: number; h: number },
  expected: { x: number; y: number; w: number; h: number },
): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
  expect(actual.w).toBeCloseTo(expected.w, 9);
  expect(actual.h).toBeCloseTo(expected.h, 9);
}
