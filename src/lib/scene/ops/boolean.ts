import { newScenePrimitiveId } from '@/lib/storage/shared';

import type {
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { pruneSingletonGroups } from './group-membership';
import {
  clipping,
  isClosedPrimitive,
  primitivePolygon,
  RING_POINT_LIMIT,
  ringToPoints,
  simplify,
  type MultiPolygon,
  type Polygon,
} from './polygon-geometry';

/**
 * ─── LANDMARK: SCENE BOOLEANS ─────────────────────────────────────────────
 * «Объединить/Вычесть» — одноразовая операция, а не live-CSG: результат
 * считается здесь и сохраняется обычным полигоном сцены. Иначе редактору
 * пришлось бы хранить дерево операций и объяснять его серверу, а сцена
 * перестала бы быть простым JSON.
 *
 * Геометрия — MIT `polygon-clipping` (D7); контуры приходят из
 * rect/ellipse/polygon/closed path (см. `polygon-geometry.ts`), эллипс
 * аппроксимируется 32 отрезками, замкнутая кривая — сэмплами. Сцена хранит
 * полигоны с дырками (D42), поэтому входные дырки передаются в библиотеку
 * как внутренние кольца, а внутренние кольца результата сохраняются в
 * `holes`. Открытые полилинии/кривые и метки в операциях не участвуют: это
 * не заливка.
 */

export { isClosedPrimitive } from './polygon-geometry';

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
  // Результат наследует группу верхней фигуры; если в группе он остался
  // один (все остальные участники были операндами), группа растворяется.
  return pruneSingletonGroups({ ...scene, primitives });
}

/** Объединить выбранные замкнутые фигуры в полигоны (внешние кольца). */
export function mergePrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  return applyResult(
    scene,
    (rings) => clipping.union(rings[0], ...rings.slice(1)),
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
    (geoms) => clipping.difference(geoms[0], ...geoms.slice(1)),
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
    (geoms) => clipping.difference(geoms[0], ...geoms.slice(1)),
    unique,
    2,
    baseId,
  );
}

/** Есть ли среди выбранных хотя бы две замкнутые фигуры для булевой операции. */
export function canBoolean(scene: SceneRecord, ids: string[]): boolean {
  const operands = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (operands.length < 2) return false;
  return operands.every(isClosedPrimitive);
}
