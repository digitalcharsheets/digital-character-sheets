import { newScenePrimitiveId } from '@/lib/storage/shared';

import { polygonArea } from '../geometry';
import { countScenePoints, SCENE_LIMITS } from '../limits';
import type {
  ScenePathContour,
  ScenePathPrimitive,
  ScenePoint,
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { pruneSingletonGroups } from './group-membership';
import {
  clipping,
  closedCurveRings,
  isClosedPrimitive,
  primitivePolygon,
  RING_POINT_LIMIT,
  ringToPoints,
  simplify,
  type MultiPolygon,
  type Polygon,
  type Ring,
} from './polygon-geometry';

/**
 * ─── LANDMARK: SCENE BOOLEANS ─────────────────────────────────────────────
 * «Объединить/Вычесть» — одноразовая операция, а не live-CSG: результат
 * считается здесь и сохраняется обычным полигоном сцены. Иначе редактору
 * пришлось бы хранить дерево операций и объяснять его серверу, а сцена
 * перестала бы быть простым JSON.
 *
 * Старые операнды (rect/ellipse/polygon) идут прежним путём: MIT
 * `polygon-clipping`, эллипс — 32 отрезка, результат — `polygon` с дырками
 * и привязкой к 0.5. Если среди операндов есть `arc` или v7 `path`, включается
 * временный путь: оба операнда адаптивно уплотняются ядром кривых, evenodd
 * контуры складываются через `xor`, а результат — off-grid `path` из
 * `L`-сегментов (по одному на связную часть, дырки — внутренними контурами,
 * без 0.5-снапа). Это осознанный компромисс до точного CSG: дуги и кубики
 * теряются, зато нет 32-угольной «пилы» и ступенек; заменяется точным CSG.
 *
 * Открытые полилинии/кривые и метки в операциях не участвуют: это не
 * заливка. Ошибка или пустой результат временного пути — `null` (тост);
 * старый путь на пустом результате возвращает сцену без операндов, как
 * ждут его вызывающие.
 */

export { isClosedPrimitive } from './polygon-geometry';

type BooleanMode = 'merge' | 'subtract';

/** Округление координат результата: убирает шум плавающей точки. */
const RESULT_PRECISION = 1e6;
const RING_EPSILON = 1e-9;
/**
 * Прореживание при превышении лимитов: допуск Дугласа–Пекера растёт, пока
 * результат не уложится в 256 сегментов/32 контура/600 точек сцены.
 */
const SIMPLIFY_EPSILONS = [0.005, 0.01, 0.02, 0.04, 0.08, 0.15, 0.25, 0.4];

function styleOf(primitive: ScenePrimitive): {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
  groupId?: string;
} {
  if (primitive.kind === 'label') {
    return { role: 'decor', opacity: primitive.opacity };
  }
  return {
    role: primitive.role,
    opacity: primitive.opacity,
    ...(primitive.label === undefined ? {} : { label: primitive.label }),
    ...(primitive.dash === undefined ? {} : { dash: primitive.dash }),
    ...(primitive.dashSpacing === undefined
      ? {}
      : { dashSpacing: primitive.dashSpacing }),
    ...(primitive.groupId === undefined ? {} : { groupId: primitive.groupId }),
  };
}

function resultPrimitives(
  multi: MultiPolygon,
  scene: SceneRecord,
  source: ScenePrimitive,
): SceneShapePrimitive[] {
  const style = styleOf(source);
  const primitives: SceneShapePrimitive[] = [];
  for (const polygon of multi) {
    const outer = polygon[0];
    if (!outer) continue;
    const points = simplify(
      ringToPoints(outer, scene.grid.cols, scene.grid.rows),
      RING_POINT_LIMIT,
    );
    if (points.length < 3) continue;
    // Внутренние кольца сохраняем как дырки: иначе «Вычесть» заливал бы
    // вырезанную область снова.
    const holes = polygon
      .slice(1)
      .map((ring) =>
        simplify(
          ringToPoints(ring, scene.grid.cols, scene.grid.rows),
          RING_POINT_LIMIT,
        ),
      )
      .filter((ring) => ring.length >= 3);
    primitives.push({
      id: newScenePrimitiveId(),
      kind: 'polygon',
      role: style.role,
      opacity: style.opacity,
      ...(style.label === undefined ? {} : { label: style.label }),
      ...(style.dash === undefined ? {} : { dash: style.dash }),
      ...(style.dashSpacing === undefined
        ? {}
        : { dashSpacing: style.dashSpacing }),
      ...(style.groupId === undefined ? {} : { groupId: style.groupId }),
      points,
      ...(holes.length === 0 ? {} : { holes }),
    });
  }
  return primitives;
}

interface BooleanPlan {
  operands: ScenePrimitive[];
  /** Подлежащая вычитанию фигура: нижняя из выбранных или заданная явно. */
  base: ScenePrimitive;
  insertAt: number;
  source: ScenePrimitive;
}

function plan(
  scene: SceneRecord,
  ids: string[],
  minimum: number,
  baseId?: string,
): BooleanPlan | null {
  const operands = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (operands.length < minimum) return null;
  if (!operands.every(isClosedPrimitive)) return null;
  const base =
    baseId === undefined
      ? operands[0]
      : operands.find((primitive) => primitive.id === baseId);
  // Явная база обязана быть среди выбранных замкнутых фигур.
  if (!base) return null;
  const insertAt = Math.max(
    ...operands.map((primitive) =>
      scene.primitives.findIndex((item) => item.id === primitive.id),
    ),
  );
  // Стиль берём с верхней из выбранных фигур: она «видна» мастеру.
  const source = operands[operands.length - 1];
  return { operands, base, insertAt, source };
}

/** Вставить результат на место верхней фигуры, сохраняя остальной z-order. */
function insertResults(
  scene: SceneRecord,
  prepared: BooleanPlan,
  results: ScenePrimitive[],
): SceneRecord {
  const operandIds = new Set(prepared.operands.map((item) => item.id));
  const primitives = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  const insertIndex = Math.min(
    primitives.length,
    Math.max(
      0,
      prepared.insertAt -
        prepared.operands.filter(
          (primitive) =>
            scene.primitives.indexOf(primitive) < prepared.insertAt,
        ).length,
    ),
  );
  primitives.splice(insertIndex, 0, ...results);
  // Результат наследует группу верхней фигуры; если в группе он остался
  // один (все остальные участники были операндами), группа растворяется.
  return pruneSingletonGroups({ ...scene, primitives });
}

// ─── Временный Boolean для arc/v7 path ──────────────────────────────────────

function isCurveOperand(primitive: ScenePrimitive): boolean {
  return primitive.kind === 'arc' || primitive.kind === 'path';
}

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
  mode: BooleanMode,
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

/**
 * Собрать компоненты результата и уложиться в лимиты: если уплотнение дало
 * слишком много вершин, пробуем упрощать кольца с растущим допуском; не
 * уложились — `null` (операция отменяется, а не пишет обрезанный результат).
 */
function fitTempComponents(
  multi: MultiPolygon,
  scene: SceneRecord,
  operandIds: Set<string>,
): TempComponent[] | null {
  const remaining = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  const base = buildComponents(multi, scene.grid.cols, scene.grid.rows);
  if (base.length === 0) return null;
  if (tempLimitsFit(base, remaining)) return base;
  for (const epsilon of SIMPLIFY_EPSILONS) {
    const simplified = simplifyComponents(base, epsilon);
    if (simplified.length === 0) return null;
    if (tempLimitsFit(simplified, remaining)) return simplified;
  }
  return null;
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
  source: ScenePrimitive,
): ScenePathPrimitive[] {
  const style = styleOf(source);
  return components.map((component, index) => {
    const label = index === 0 ? style.label : undefined;
    return {
      id: newScenePrimitiveId(),
      kind: 'path',
      role: style.role,
      opacity: style.opacity,
      fillRule: 'evenodd',
      contours: [component.outer, ...component.holes].map(ringToContour),
      ...(label === undefined ? {} : { label }),
      ...(style.dash === undefined ? {} : { dash: style.dash }),
      ...(style.dashSpacing === undefined
        ? {}
        : { dashSpacing: style.dashSpacing }),
      ...(style.groupId === undefined ? {} : { groupId: style.groupId }),
    };
  });
}

function applyCurveResult(
  scene: SceneRecord,
  prepared: BooleanPlan,
  ordered: ScenePrimitive[],
  mode: BooleanMode,
): SceneRecord | null {
  const multi = curveBoolean(mode, ordered);
  if (!multi) return null;
  const operandIds = new Set(prepared.operands.map((item) => item.id));
  const components = fitTempComponents(multi, scene, operandIds);
  if (!components) return null;
  return insertResults(
    scene,
    prepared,
    buildTempPaths(components, prepared.source),
  );
}

function applyResult(
  scene: SceneRecord,
  mode: BooleanMode,
  ids: string[],
  minimum: number,
  baseId?: string,
): SceneRecord | null {
  const prepared = plan(scene, ids, minimum, baseId);
  if (!prepared) return null;
  // Для difference порядок геометрий важен: вычитаемая база идёт первой,
  // даже если в сцене она лежит выше вырезающих фигур. Для union порядок
  // не влияет на результат.
  const ordered = [
    prepared.base,
    ...prepared.operands.filter(
      (primitive) => primitive.id !== prepared.base.id,
    ),
  ];
  if (ordered.some(isCurveOperand)) {
    return applyCurveResult(scene, prepared, ordered, mode);
  }
  const geoms = ordered
    .map(primitivePolygon)
    .filter((polygon): polygon is Polygon => polygon !== null);
  if (geoms.length < minimum) return null;

  let multi: MultiPolygon;
  try {
    multi =
      mode === 'merge'
        ? clipping.union(geoms[0], ...geoms.slice(1))
        : clipping.difference(geoms[0], ...geoms.slice(1));
  } catch {
    return null;
  }

  return insertResults(
    scene,
    prepared,
    resultPrimitives(multi, scene, prepared.source),
  );
}

/** Объединить выбранные замкнутые фигуры в полигоны (внешние кольца). */
export function mergePrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  return applyResult(scene, 'merge', ids, 2);
}

/** Вычесть из нижней выбранной фигуры все остальные выбранные. */
export function subtractPrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const ordered = [...ids].sort(
    (left, right) =>
      scene.primitives.findIndex((item) => item.id === left) -
      scene.primitives.findIndex((item) => item.id === right),
  );
  return applyResult(scene, 'subtract', ordered, 2);
}

/**
 * Вычесть из явно выбранной базы все остальные выбранные фигуры. Порядок
 * `ids` не важен: база всегда первая, а стиль, дырки и место вставки
 * результата считаются теми же правилами `applyResult`, что и у
 * `subtractPrimitives`. Порядок сцены на выбор базы не влияет.
 *
 * `baseId === undefined` — вызов без явной базы (старые места/контекстное
 * меню): работает как `subtractPrimitives`, то есть вычитает из нижней.
 */
export function subtractFromPrimitives(
  scene: SceneRecord,
  baseId: string | undefined,
  ids: string[],
): SceneRecord | null {
  if (baseId === undefined) return subtractPrimitives(scene, ids);
  const unique = [...new Set(ids)];
  if (!unique.includes(baseId) || unique.length < 2) return null;
  return applyResult(scene, 'subtract', unique, 2, baseId);
}

/** Есть ли среди выбранных хотя бы две замкнутые фигуры для булевой операции. */
export function canBoolean(scene: SceneRecord, ids: string[]): boolean {
  const operands = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (operands.length < 2) return false;
  return operands.every(isClosedPrimitive);
}
