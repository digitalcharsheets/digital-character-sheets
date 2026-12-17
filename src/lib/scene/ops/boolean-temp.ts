import { newScenePrimitiveId } from '@/lib/storage/shared';

import { polygonArea } from '../geometry';
import { countScenePoints, SCENE_LIMITS } from '../limits';
import type {
  ScenePathContour,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '../model';
import { csgStyleFields } from './csg/mapping';
import type { CsgKind, CsgStyle } from './csg/types';
import {
  clipping,
  closedCurveRings,
  type MultiPolygon,
  type Polygon,
  type Ring,
} from './polygon-geometry';

/**
 * ─── LANDMARK: TEMP BOOLEAN (C-PATHS) ─────────────────────────────────────
 * Временный путь Boolean для `path` с кубическими сегментами: пока точный CSG
 * не умеет C (этап 2), такие операнды адаптивно уплотняются ядром кривых,
 * evenodd-контуры складываются через `xor`, а результат — off-grid `path` из
 * `L`-сегментов (по одному на связную часть, дырки — внутренними контурами,
 * без 0.5-снапа). L/A-операнды (rect/ellipse/polygon/arc/closed path без C)
 * идут точным CSG и сюда не попадают; этот путь удаляется на этапе 2.
 *
 * Упрощение Дугласом–Пекером здесь осознанное: временный результат не обязан
 * быть строгим, но обязан уложиться в лимиты `path` (256 сегментов/32
 * контура/600 бюджета), иначе операция отменяется, а не пишет обрезанный
 * результат.
 */

/** Округление координат результата: убирает шум плавающей точки. */
const RESULT_PRECISION = 1e6;
const RING_EPSILON = 1e-9;
/**
 * Прореживание при превышении лимитов: допуск Дугласа–Пекера растёт, пока
 * результат не уложится в 256 сегментов/32 контура/600 точек сцены.
 */
const SIMPLIFY_EPSILONS = [0.005, 0.01, 0.02, 0.04, 0.08, 0.15, 0.25, 0.4];

/**
 * Evenodd-область операнда как мультиполигон: каждый замкнутый контур
 * складывается XOR-ом, поэтому вложенные контуры вырезают дырки, а части
 * остаются отдельными полигонами. `null` — у операнда нет замкнутых колец
 * или библиотека не смогла собрать область.
 */
function operandEvenodd(primitive: ScenePrimitive): MultiPolygon | null {
  const rings = closedCurveRings(primitive);
  if (rings.length === 0) return null;
  const polygons: Polygon[] = rings.map((ring) => [ring]);
  try {
    return clipping.xor(polygons[0], ...polygons.slice(1));
  } catch {
    return null;
  }
}

function curveBoolean(
  mode: CsgKind,
  ordered: ScenePrimitive[],
): MultiPolygon | null {
  const operands: MultiPolygon[] = [];
  for (const primitive of ordered) {
    const multi = operandEvenodd(primitive);
    if (!multi) return null;
    operands.push(multi);
  }
  try {
    return mode === 'merge'
      ? clipping.union(operands[0], ...operands.slice(1))
      : clipping.difference(operands[0], ...operands.slice(1));
  } catch {
    return null;
  }
}

/** Координата результата: округлить и прижать к сетке без снапа к 0.5. */
function clampCoordinate(value: number, limit: number): number {
  const rounded = Math.round(value * RESULT_PRECISION) / RESULT_PRECISION;
  return Math.min(limit, Math.max(0, rounded));
}

/**
 * Коллинеарные вершины после `polygon-clipping` не нужны: они не меняют
 * форму, но съедают лимит сегментов. Точка убирается, только если лежит
 * между соседями (иначе это возврат/остриё, которое надо сохранить).
 */
function removeCollinear(points: ScenePoint[]): ScenePoint[] {
  let current = points;
  let changed = true;
  while (changed && current.length > 3) {
    changed = false;
    const next: ScenePoint[] = [];
    for (let index = 0; index < current.length; index += 1) {
      const previous = current[(index - 1 + current.length) % current.length];
      const point = current[index];
      const following = current[(index + 1) % current.length];
      const spanX = following.x - previous.x;
      const spanY = following.y - previous.y;
      const cross =
        (point.x - previous.x) * spanY - (point.y - previous.y) * spanX;
      const dot =
        (point.x - previous.x) * spanX + (point.y - previous.y) * spanY;
      if (
        dot >= 0 &&
        Math.abs(cross) <= RING_EPSILON * Math.hypot(spanX, spanY)
      ) {
        changed = true;
        continue;
      }
      next.push(point);
    }
    current = next;
  }
  return current;
}

/** Кольцо `polygon-clipping` → вершины без замыкающего дубля и без шума. */
function cleanRing(ring: Ring, cols: number, rows: number): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (const [rawX, rawY] of ring) {
    const point = {
      x: clampCoordinate(rawX, cols),
      y: clampCoordinate(rawY, rows),
    };
    const previous = points[points.length - 1];
    if (
      previous &&
      Math.hypot(point.x - previous.x, point.y - previous.y) <= RING_EPSILON
    ) {
      continue;
    }
    points.push(point);
  }
  while (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= RING_EPSILON) {
      points.pop();
    } else {
      break;
    }
  }
  return removeCollinear(points);
}

/** Связная часть результата: внешний контур и его дырки. */
interface TempComponent {
  outer: ScenePoint[];
  holes: ScenePoint[][];
  area: number;
}

function sortComponents(components: TempComponent[]): TempComponent[] {
  return [...components].sort((left, right) => right.area - left.area);
}

function buildComponents(
  multi: MultiPolygon,
  cols: number,
  rows: number,
): TempComponent[] {
  const components: TempComponent[] = [];
  for (const polygon of multi) {
    const outerRing = polygon[0];
    if (!outerRing) continue;
    const outer = cleanRing(outerRing, cols, rows);
    const outerArea = polygonArea(outer);
    if (outer.length < 3 || outerArea <= RING_EPSILON) continue;
    const holes: ScenePoint[][] = [];
    for (const holeRing of polygon.slice(1)) {
      const hole = cleanRing(holeRing, cols, rows);
      if (hole.length < 3 || polygonArea(hole) <= RING_EPSILON) continue;
      holes.push(hole);
    }
    const area =
      outerArea - holes.reduce((sum, hole) => sum + polygonArea(hole), 0);
    if (area <= RING_EPSILON) continue;
    components.push({ outer, holes, area });
  }
  return sortComponents(components);
}

function componentPoints(component: TempComponent): number {
  return (
    component.outer.length +
    component.holes.reduce((sum, hole) => sum + hole.length, 0)
  );
}

function componentContours(component: TempComponent): number {
  return 1 + component.holes.length;
}

/**
 * Лимиты результата: до 32 контуров и 256 сегментов на каждый `path`
 * (сегментов в замкнутом кольце из n вершин — n−1: замыкание неявное) и
 * общий бюджет 600 с учётом остальных фигур сцены.
 */
function tempLimitsFit(
  components: TempComponent[],
  remaining: ScenePrimitive[],
): boolean {
  if (remaining.length + components.length > SCENE_LIMITS.primitivesPerScene) {
    return false;
  }
  let scenePoints = countScenePoints(remaining);
  for (const component of components) {
    const contours = componentContours(component);
    const points = componentPoints(component);
    if (contours > SCENE_LIMITS.pathContoursPerPrimitive) return false;
    if (points - contours > SCENE_LIMITS.pathSegmentsPerPrimitive) {
      return false;
    }
    scenePoints += points;
  }
  return scenePoints <= SCENE_LIMITS.totalPointsPerScene;
}

function perpendicularDistance(
  point: ScenePoint,
  start: ScenePoint,
  end: ScenePoint,
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  return Math.abs((point.x - start.x) * dy - (point.y - start.y) * dx) / length;
}

function simplifyChain(
  points: ScenePoint[],
  first: number,
  last: number,
  epsilon: number,
  keep: boolean[],
): void {
  let maxDistance = 0;
  let index = -1;
  for (let cursor = first + 1; cursor < last; cursor += 1) {
    const distance = perpendicularDistance(
      points[cursor],
      points[first],
      points[last],
    );
    if (distance > maxDistance) {
      maxDistance = distance;
      index = cursor;
    }
  }
  if (index < 0 || maxDistance <= epsilon) return;
  keep[index] = true;
  simplifyChain(points, first, index, epsilon, keep);
  simplifyChain(points, index, last, epsilon, keep);
}

/** Дуглас–Пекер для замкнутого кольца: первая вершина остаётся, форма — в допуске. */
function simplifyRing(points: ScenePoint[], epsilon: number): ScenePoint[] {
  if (points.length <= 3) return points;
  const closed = [...points, points[0]];
  const keep = closed.map(() => false);
  keep[0] = true;
  keep[closed.length - 1] = true;
  simplifyChain(closed, 0, closed.length - 1, epsilon, keep);
  const result = closed.filter((_, index) => keep[index]);
  // Последний элемент — дубль первой вершины.
  result.pop();
  return result;
}

function simplifyComponents(
  components: TempComponent[],
  epsilon: number,
): TempComponent[] {
  const result: TempComponent[] = [];
  for (const component of components) {
    const outer = simplifyRing(component.outer, epsilon);
    const outerArea = polygonArea(outer);
    if (outer.length < 3 || outerArea <= RING_EPSILON) continue;
    const holes = component.holes
      .map((hole) => simplifyRing(hole, epsilon))
      .filter((hole) => hole.length >= 3 && polygonArea(hole) > RING_EPSILON);
    const area = Math.max(
      0,
      outerArea - holes.reduce((sum, hole) => sum + polygonArea(hole), 0),
    );
    if (area <= RING_EPSILON) continue;
    result.push({ outer, holes, area });
  }
  return sortComponents(result);
}

type FitTempResult =
  | { ok: true; components: TempComponent[] }
  | { ok: false; reason: 'degenerate' | 'limit' };

/**
 * Собрать компоненты результата и уложиться в лимиты: если уплотнение дало
 * слишком много вершин, пробуем упрощать кольца с растущим допуском; не
 * уложились — отказ (`limit`), а не обрезанный результат. Пустые после
 * чистки компоненты — `degenerate`: библиотека вернула кольца, но площади в
 * них нет.
 */
function fitTempComponents(
  multi: MultiPolygon,
  scene: SceneRecord,
  operandIds: ReadonlySet<string>,
): FitTempResult {
  const remaining = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  const base = buildComponents(multi, scene.grid.cols, scene.grid.rows);
  if (base.length === 0) return { ok: false, reason: 'degenerate' };
  if (tempLimitsFit(base, remaining)) return { ok: true, components: base };
  for (const epsilon of SIMPLIFY_EPSILONS) {
    const simplified = simplifyComponents(base, epsilon);
    if (simplified.length === 0) return { ok: false, reason: 'degenerate' };
    if (tempLimitsFit(simplified, remaining)) {
      return { ok: true, components: simplified };
    }
  }
  return { ok: false, reason: 'limit' };
}

function ringToContour(points: ScenePoint[]): ScenePathContour {
  const [start, ...rest] = points;
  return {
    closed: true,
    start: { x: start.x, y: start.y },
    // Замыкание контура неявное (прямая от последней вершины к start).
    segments: rest.map((point) => ({
      type: 'L' as const,
      x: point.x,
      y: point.y,
    })),
  };
}

/**
 * Один `path` на связную часть: внешний контур первым, дырки — внутренними
 * контурами; evenodd заливает их как отверстия. Подпись остаётся только у
 * крупнейшей части (она сортируется первой), стиль и группа — с верхнего
 * операнда; `width` не переносится (у старых полигонов его не было).
 */
function buildTempPaths(
  components: TempComponent[],
  style: CsgStyle,
): ScenePathPrimitive[] {
  return components.map((component, index) => {
    const label = index === 0 ? style.label : undefined;
    return {
      id: newScenePrimitiveId(),
      kind: 'path',
      fillRule: 'evenodd',
      contours: [component.outer, ...component.holes].map(ringToContour),
      ...csgStyleFields(style, label),
    };
  });
}

export type TempBooleanOutcome =
  | { ok: true; primitives: ScenePathPrimitive[] }
  | { ok: false; reason: 'degenerate' | 'numeric' | 'limit' };

/**
 * Временный Boolean для операндов с C: пустой результат — легальная пустая
 * сцена без операндов (как у точного CSG), сбой библиотеки — `numeric`.
 */
export function tempBooleanPaths(
  mode: CsgKind,
  ordered: ScenePrimitive[],
  scene: SceneRecord,
  operandIds: ReadonlySet<string>,
  style: CsgStyle,
): TempBooleanOutcome {
  const multi = curveBoolean(mode, ordered);
  if (!multi) return { ok: false, reason: 'numeric' };
  if (multi.length === 0) return { ok: true, primitives: [] };
  const fitted = fitTempComponents(multi, scene, operandIds);
  if (!fitted.ok) return fitted;
  return { ok: true, primitives: buildTempPaths(fitted.components, style) };
}
