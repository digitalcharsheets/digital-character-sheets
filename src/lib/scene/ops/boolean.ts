import polygonClipping from 'polygon-clipping';

import { newScenePrimitiveId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type {
  ScenePoint,
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';

/**
 * ─── LANDMARK: SCENE BOOLEANS ─────────────────────────────────────────────
 * «Объединить/Вычесть» — одноразовая операция, а не live-CSG: результат
 * считается здесь и сохраняется обычным полигоном сцены. Иначе редактору
 * пришлось бы хранить дерево операций и объяснять его серверу, а сцена
 * перестала бы быть простым JSON.
 *
 * Геометрия — MIT `polygon-clipping` (D7); контуры приходят из
 * rect/ellipse/polygon, эллипс аппроксимируется 32 отрезками. Сцена хранит
 * полигоны с дырками (D42), поэтому входные дырки передаются в библиотеку
 * как внутренние кольца, а внутренние кольца результата сохраняются в
 * `holes`. Полилинии в операциях не участвуют: это линия, а не заливка.
 */

const ELLIPSE_SEGMENTS = 32;

// Типы библиотеки объявлены как ambient-модуль без default-экспорта, а
// ESM-сборка отдаёт объект по умолчанию. Держим локальные типы, чтобы не
// зависеть от формы её d.ts.
type Pair = [number, number];
type Ring = Pair[];
type Polygon = Ring[];
type MultiPolygon = Polygon[];

const { union, difference } = polygonClipping as unknown as {
  union: (geom: Polygon, ...geoms: Polygon[]) => MultiPolygon;
  difference: (subject: Polygon, ...clips: Polygon[]) => MultiPolygon;
};

function closeRing(points: readonly ScenePoint[]): Ring {
  const ring: Ring = points.map(
    (point) => [point.x, point.y] as [number, number],
  );
  ring.push([...ring[0]] as Pair);
  return ring;
}

function primitivePolygon(primitive: ScenePrimitive): Polygon | null {
  if (primitive.kind === 'rect') {
    return [
      [
        [primitive.x, primitive.y],
        [primitive.x + primitive.w, primitive.y],
        [primitive.x + primitive.w, primitive.y + primitive.h],
        [primitive.x, primitive.y + primitive.h],
        [primitive.x, primitive.y],
      ],
    ];
  }
  if (primitive.kind === 'ellipse') {
    const ring: Ring = [];
    for (let index = 0; index < ELLIPSE_SEGMENTS; index += 1) {
      const angle = (index / ELLIPSE_SEGMENTS) * Math.PI * 2;
      ring.push([
        primitive.cx + Math.cos(angle) * primitive.rx,
        primitive.cy + Math.sin(angle) * primitive.ry,
      ]);
    }
    ring.push([...ring[0]] as Pair);
    return [ring];
  }
  if (primitive.kind === 'polygon') {
    if (primitive.points.length < 3) return null;
    return [
      closeRing(primitive.points),
      ...(primitive.holes ?? []).map((ring) => closeRing(ring)),
    ];
  }
  // Полилиния — линия, а не заливка: в булевых операциях не участвует.
  return null;
}

function snap(value: number): number {
  return Math.round(value * 2) / 2;
}

function ringToPoints(ring: Ring, cols: number, rows: number): ScenePoint[] {
  const points = ring
    .slice(0, -1)
    .map(([x, y]) => ({
      x: Math.min(cols, Math.max(0, snap(x))),
      y: Math.min(rows, Math.max(0, snap(y))),
    }))
    // Схлопнувшиеся после привязки вершины не нужны.
    .filter(
      (point, index, list) =>
        index === 0 ||
        point.x !== list[index - 1].x ||
        point.y !== list[index - 1].y,
    );
  if (points.length > 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first.x === last.x && first.y === last.y) points.pop();
  }
  return points;
}

/** Равномерное прореживание кольца до лимита точек сцены. */
function simplify(points: ScenePoint[], max: number): ScenePoint[] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const result: ScenePoint[] = [];
  for (let index = 0; index < max; index += 1) {
    result.push(points[Math.floor(index * step)]);
  }
  return result;
}

function styleOf(primitive: ScenePrimitive): {
  role: ScenePrimitiveRole;
  opacity: number;
  label?: string;
  dash?: boolean;
  dashSpacing?: number;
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
      SCENE_LIMITS.pointsPerPrimitive,
    );
    if (points.length < 3) continue;
    // Внутренние кольца сохраняем как дырки: иначе «Вычесть» заливал бы
    // вырезанную область снова.
    const holes = polygon
      .slice(1)
      .map((ring) =>
        simplify(
          ringToPoints(ring, scene.grid.cols, scene.grid.rows),
          SCENE_LIMITS.pointsPerPrimitive,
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
  const polygons = operands.map(primitivePolygon);
  if (polygons.some((polygon) => polygon === null)) return null;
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

function applyResult(
  scene: SceneRecord,
  operation: (geoms: Polygon[]) => MultiPolygon,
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
  const geoms = ordered
    .map(primitivePolygon)
    .filter((polygon): polygon is Polygon => polygon !== null);
  if (geoms.length < minimum) return null;

  let multi: MultiPolygon;
  try {
    multi = operation(geoms);
  } catch {
    return null;
  }

  const results = resultPrimitives(multi, scene, prepared.source);
  const operandIds = new Set(prepared.operands.map((item) => item.id));
  const primitives = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  // Вставляем результат на место верхней фигуры, сохраняя остальной z-order.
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
  return { ...scene, primitives };
}

/** Объединить выбранные замкнутые фигуры в полигоны (внешние кольца). */
export function mergePrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  return applyResult(
    scene,
    (rings) => union(rings[0], ...rings.slice(1)),
    ids,
    2,
  );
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
  return applyResult(
    scene,
    (geoms) => difference(geoms[0], ...geoms.slice(1)),
    ordered,
    2,
  );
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
  return applyResult(
    scene,
    (geoms) => difference(geoms[0], ...geoms.slice(1)),
    unique,
    2,
    baseId,
  );
}

/**
 * Замкнутая фигура (rect/ellipse/polygon с ≥3 точками): только такие
 * участвуют в булевых операциях и могут быть базой вычитания.
 */
export function isClosedPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  return primitivePolygon(primitive) !== null;
}

/** Есть ли среди выбранных хотя бы две замкнутые фигуры для булевой операции. */
export function canBoolean(scene: SceneRecord, ids: string[]): boolean {
  const operands = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (operands.length < 2) return false;
  return operands.every(isClosedPrimitive);
}
