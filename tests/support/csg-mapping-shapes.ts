import { expect } from 'vitest';

import {
  arcPointAtAngle,
  booleanCurved,
  componentsToCurveRegion,
  curveLoopSignedArea,
  parseScenePatch,
  parseSceneValue,
  toCurveContours,
  toCurveRegion,
  type CurveArc,
  type CurveComponent,
  type CurveLoop,
  type CurveRegion,
  type CurveSegment,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
} from '@/lib/scene';
import { mapCsgComponents } from '@/lib/scene/ops/csg/mapping';
import type {
  CsgFailureReason,
  CsgMapOptions,
  CsgMapResult,
  CsgStyle,
} from '@/lib/scene/ops/csg/types';

import { makeTestScene, TEST_SCENE_GRID } from './scene-fixtures';

/**
 * ─── LANDMARK: CSG MAPPING TEST SHAPES ────────────────────────────────────
 * Фикстуры и проверки маппинга CSG: петли L/A/C в мировых сегментах,
 * компоненты из примитивов через S0 (`toCurveRegion` → `booleanCurved`) и
 * строгая валидация результата v7. Только для тестов: в рантайм и корпус не
 * входит.
 */

const TWO_PI = Math.PI * 2;
export const EMPTY_REGION: CurveRegion = { contours: [] };

export const P = (x: number, y: number): ScenePoint => ({ x, y });

export const rad = (degrees: number): number => (degrees * Math.PI) / 180;
export const deg = (radians: number): number => (radians * 180) / Math.PI;

// ─── Сегменты и петли ────────────────────────────────────────────────────────

export function line(a: ScenePoint, b: ScenePoint): CurveSegment {
  return { kind: 'L', a: { ...a }, b: { ...b } };
}

export function arcSegment(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  rotation = 0,
): CurveArc {
  return { kind: 'A', cx, cy, rx, ry, rotation, start, end };
}

export function cubicSegment(
  p0: ScenePoint,
  c1: ScenePoint,
  c2: ScenePoint,
  p3: ScenePoint,
): CurveSegment {
  return {
    kind: 'C',
    p0: { ...p0 },
    c1: { ...c1 },
    c2: { ...c2 },
    p3: { ...p3 },
  };
}

/** Замкнутая петля из L по вершинам: последний сегмент возвращается в первую. */
export function lineLoop(points: readonly ScenePoint[]): CurveLoop {
  return {
    segments: points.map((point, index) =>
      line(point, points[(index + 1) % points.length]),
    ),
  };
}

/** Петля `arc` closed: дуга A и хорда L от её конца к началу. */
export function arcChordLoop(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  start: number,
  end: number,
  rotation = 0,
): CurveLoop {
  const arc = arcSegment(cx, cy, rx, ry, start, end, rotation);
  return {
    segments: [
      arc,
      line(arcPointAtAngle(arc, end), arcPointAtAngle(arc, start)),
    ],
  };
}

/** Полный эллипс двумя полудугами — то же представление, что у S0-адаптера. */
export function ellipseLoop(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rotation = 0,
): CurveLoop {
  return {
    segments: [
      arcSegment(cx, cy, rx, ry, 0, Math.PI, rotation),
      arcSegment(cx, cy, rx, ry, Math.PI, TWO_PI, rotation),
    ],
  };
}

export function component(
  outer: CurveLoop,
  holes: CurveLoop[] = [],
): CurveComponent {
  return { outer, holes };
}

export function single(loop: CurveLoop): CurveComponent {
  return { outer: loop, holes: [] };
}

// ─── Примитивы-операнды и компоненты из S0 ───────────────────────────────────

let nextShapeId = 0;

/** Детерминированный id операнда: уникален в пределах файла-теста. */
export function shapeId(): string {
  nextShapeId += 1;
  return `sp_${String(nextShapeId).padStart(10, '0')}`;
}

export function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  role: ScenePrimitiveRole = 'floor',
): SceneShapePrimitive {
  return { id: shapeId(), kind: 'rect', role, opacity: 1, x, y, w, h };
}

export function circle(
  cx: number,
  cy: number,
  r: number,
  role: ScenePrimitiveRole = 'water',
): SceneShapePrimitive {
  return {
    id: shapeId(),
    kind: 'ellipse',
    role,
    opacity: 1,
    cx,
    cy,
    rx: r,
    ry: r,
  };
}

export function ellipseShape(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  role: ScenePrimitiveRole = 'water',
): SceneShapePrimitive {
  return { id: shapeId(), kind: 'ellipse', role, opacity: 1, cx, cy, rx, ry };
}

export function arcPrimitive(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  startDeg: number,
  endDeg: number,
  closed = true,
  role: ScenePrimitiveRole = 'water',
): SceneShapePrimitive {
  return {
    id: shapeId(),
    kind: 'arc',
    role,
    opacity: 1,
    cx,
    cy,
    rx,
    ry,
    start: startDeg,
    end: endDeg,
    closed,
  };
}

function requireRegion(primitive: ScenePrimitive): CurveRegion {
  const region = toCurveRegion(primitive);
  if (!region) throw new Error(`${primitive.id}: примитив не даёт региона`);
  return region;
}

function unwrap(result: ReturnType<typeof booleanCurved>) {
  if (!result.ok) {
    throw new Error(`booleanCurved: ${result.reason} ${result.message ?? ''}`);
  }
  return result;
}

function combine(
  kind: 'union' | 'difference',
  primitives: readonly ScenePrimitive[],
): CurveComponent[] {
  if (primitives.length === 0) return [];
  let current = requireRegion(primitives[0]);
  let components = unwrap(
    booleanCurved('union', current, EMPTY_REGION),
  ).components;
  for (let index = 1; index < primitives.length; index += 1) {
    const result = unwrap(
      booleanCurved(kind, current, requireRegion(primitives[index])),
    );
    components = result.components;
    current = componentsToCurveRegion(components);
  }
  return components;
}

/** Компоненты объединения операндов (S0 `booleanCurved`), как их отдаст CSG. */
export function unionComponents(
  ...primitives: ScenePrimitive[]
): CurveComponent[] {
  return combine('union', primitives);
}

/** Компоненты `base − clips…` (первый операнд — уменьшаемое). */
export function subtractComponents(
  base: ScenePrimitive,
  ...clips: ScenePrimitive[]
): CurveComponent[] {
  return combine('difference', [base, ...clips]);
}

// ─── Геометрические фикстуры для лимитов ─────────────────────────────────────

/**
 * Квадрат [1, 10]² с заданным числом вершин на сетке 0.5: вершины идут по
 * периметру, поэтому коллинеарные L допустимы, а площадь всегда 81. Для
 * 64 и 65 вершин кольцо покрывает весь квадрат; нужно для границы polygon
 * 64/65.
 */
export function squarePerimeterLoop(pointCount: number): CurveLoop {
  const points: ScenePoint[] = [];
  for (let x = 1; x <= 10; x += 0.5) points.push(P(x, 1));
  for (let y = 1.5; y <= 10; y += 0.5) points.push(P(10, y));
  for (let x = 9.5; x >= 1; x -= 0.5) points.push(P(x, 10));
  for (let y = 9.5; y >= 1.5; y -= 0.5) points.push(P(1, y));
  if (pointCount < 55 || pointCount > points.length) {
    throw new Error(
      `squarePerimeterLoop: ${pointCount} вне 55…${points.length}`,
    );
  }
  return lineLoop(points.slice(0, pointCount));
}

/**
 * Петля из L с off-grid точками на нижней стороне квадрата [2, 22]×[2, 12]:
 * ровно `segmentCount` сегментов (включая замыкающий), площадь 200. Нужна
 * для границы path 256/257 сегментов.
 */
export function offGridLongLoop(segmentCount: number): CurveLoop {
  const bottomSegments = segmentCount - 3;
  if (bottomSegments < 2) throw new Error('offGridLongLoop: мало сегментов');
  const points: ScenePoint[] = [];
  for (let index = 0; index <= bottomSegments; index += 1) {
    const x = index === bottomSegments ? 22 : 2 + (20 * index) / bottomSegments;
    points.push(P(x, 2));
  }
  points.push(P(22, 12), P(2, 12));
  return lineLoop(points);
}

/** `count` квадратных дырок 0.5×0.5 внутри [2, 22]×[2, 12] на сетке 0.5. */
export function holeSquares(count: number): CurveLoop[] {
  const holes: CurveLoop[] = [];
  for (let index = 0; index < count; index += 1) {
    const x = 3 + 2 * (index % 8);
    const y = 3 + 2 * Math.floor(index / 8);
    holes.push(
      lineLoop([P(x, y), P(x + 0.5, y), P(x + 0.5, y + 0.5), P(x, y + 0.5)]),
    );
  }
  return holes;
}

/** Внешний квадрат [2, 22]×[2, 12] с заданным числом квадратных дырок. */
export function holedSquareComponent(holes: number): CurveComponent {
  return component(
    lineLoop([P(2, 2), P(22, 2), P(22, 12), P(2, 12)]),
    holeSquares(holes),
  );
}

/** Стиль без подписи: роль, прозрачность, пунктир и группа — у всех частей. */
export const DECOR_BASE = {
  role: 'hazard',
  opacity: 0.6,
  dash: true,
  dashSpacing: 3,
  groupId: 'grp_0123456789',
} as const;

/** Тот же стиль с подписью — для проверки `label` у крупнейшей части. */
export const DECOR_STYLE: CsgStyle = { ...DECOR_BASE, label: 'Зал' };

/** Блоб вокруг (8, 8) из четырёх C: строгие кубические сегменты результата. */
export function blobLoop(): CurveLoop {
  const k = 0.5522847498307936;
  const at = (x: number, y: number) => P(8 + x, 8 + y);
  return {
    segments: [
      cubicSegment(at(3, 0), at(3, 2 * k), at(3 * k, 2), at(0, 2)),
      cubicSegment(at(0, 2), at(-3 * k, 2), at(-3, 2 * k), at(-3, 0)),
      cubicSegment(at(-3, 0), at(-3, -2 * k), at(-3 * k, -2), at(0, -2)),
      cubicSegment(at(0, -2), at(3 * k, -2), at(3, -2 * k), at(3, 0)),
    ],
  };
}

/** Одиночный замкнутый C из (8, 8) в (8, 8): проверка деления на два C. */
export function teardropLoop(): CurveLoop {
  return {
    segments: [cubicSegment(P(8, 8), P(12, 4), P(12, 12), P(8, 8))],
  };
}

// ─── Опции маппинга ───────────────────────────────────────────────────────────

export const DEFAULT_STYLE: CsgStyle = { role: 'water', opacity: 0.8 };

export function mapOptions(
  overrides: Partial<CsgMapOptions> = {},
): CsgMapOptions {
  return {
    style: DEFAULT_STYLE,
    grid: { cols: TEST_SCENE_GRID.cols, rows: TEST_SCENE_GRID.rows },
    maxPrimitives: 300,
    maxPoints: 600,
    ...overrides,
  };
}

/** Успешный маппинг или исключение с причиной — для тестов happy-path. */
export function mapOrThrow(
  components: CurveComponent[],
  overrides: Partial<CsgMapOptions> = {},
): SceneShapePrimitive[] {
  const result = mapCsgComponents(components, mapOptions(overrides));
  if (!result.ok) {
    throw new Error(
      `mapCsgComponents: ${result.reason} ${result.message ?? ''}`,
    );
  }
  return result.primitives;
}

// ─── Проверки результата ──────────────────────────────────────────────────────

/** Отказ маппинга с ожидаемой причиной и без частичных примитивов. */
export function expectFailure(
  result: CsgMapResult,
  reason: CsgFailureReason,
): void {
  expect(result.ok, `ожидался отказ ${reason}`).toBe(false);
  if (result.ok) return;
  expect(result.reason).toBe(reason);
}

/**
 * Строгая валидация v7: и полный разбор сцены (`parseSceneValue`), и разбор
 * PATCH (`parseScenePatch`) обязаны принять все примитивы без послаблений.
 */
export function expectStrictScene(
  primitives: SceneShapePrimitive[],
): SceneRecord {
  const scene = makeTestScene({ primitives });
  const parsed = parseSceneValue(scene, null, false);
  parseScenePatch({ primitives }, TEST_SCENE_GRID);
  if (parsed.primitives.length !== primitives.length) {
    throw new Error('parseSceneValue потерял примитивы');
  }
  return parsed;
}

/**
 * Площадь маппинга, посчитанная обратным чтением примитива через S0
 * (`toCurveContours` → `curveLoopSignedArea`): так проверяется и сохранение
 * площади, и round-trip A-сегментов через `svgArcCenter`. Для `polygon` и
 * `path` первый контур — внешний, остальные — дырки.
 */
export function mappedArea(primitive: SceneShapePrimitive): number {
  const contours = toCurveContours(primitive);
  if (contours.length === 0) return 0;
  const magnitudes = contours.map((contour) =>
    Math.abs(curveLoopSignedArea(contour.segments)),
  );
  if (primitive.kind === 'polygon' || primitive.kind === 'path') {
    const holes = magnitudes.slice(1).reduce((sum, value) => sum + value, 0);
    return magnitudes[0] - holes;
  }
  return magnitudes[0];
}

export function totalMappedArea(
  primitives: readonly SceneShapePrimitive[],
): number {
  return primitives.reduce((sum, primitive) => sum + mappedArea(primitive), 0);
}

/** Примитив ожидаемого вида с сужением типа — иначе понятная ошибка теста. */
export function shapeOf<K extends SceneShapePrimitive['kind']>(
  primitive: SceneShapePrimitive | undefined,
  kind: K,
): Extract<SceneShapePrimitive, { kind: K }> {
  if (!primitive || primitive.kind !== kind) {
    throw new Error(`ожидался ${kind}, получен ${primitive?.kind ?? 'ничего'}`);
  }
  return primitive as Extract<SceneShapePrimitive, { kind: K }>;
}

/** Геометрия без случайных id — для проверки детерминизма. */
export function withoutIds(
  primitives: readonly SceneShapePrimitive[],
): Record<string, unknown>[] {
  return primitives.map((primitive) => {
    const copy: Record<string, unknown> = { ...primitive };
    delete copy.id;
    return copy;
  });
}
