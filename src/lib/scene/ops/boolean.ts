import { countScenePoints, SCENE_LIMITS } from '../limits';
import type { ScenePrimitive, SceneRecord } from '../model';
import { parseSceneValue } from '../validation';
import { tempBooleanPaths } from './boolean-temp';
import {
  booleanComponents,
  mapCsgComponents,
  type CsgFailureReason,
  type CsgKind,
  type CsgStyle,
} from './csg';
import { pruneSingletonGroups } from './group-membership';
import { isClosedPrimitive } from './polygon-geometry';

/**
 * ─── LANDMARK: SCENE BOOLEANS ─────────────────────────────────────────────
 * «Объединить/Вычесть» — одноразовая операция, а не live-CSG: результат
 * считается здесь и сохраняется обычными примитивами сцены. Иначе редактору
 * пришлось бы хранить дерево операций и объяснять его серверу, а сцена
 * перестала бы быть простым JSON.
 *
 * Операнды — замкнутые фигуры (rect/ellipse/polygon/arc/closed path/wall).
 * L/A-геометрия идёт точным CSG (`ops/csg`): ядро кривых разбивает границы,
 * классифицирует их предикатом union/difference и собирает петли, а маппинг
 * отдаёт strict-примитивы (`polygon` на 0.5, `arc`/`ellipse`, `path` с L/A).
 * Дуги и эллипсы не уплотняются в 32-угольник, результат не прореживается и
 * не снапится.
 *
 * `path` с кубическими сегментами пока остаётся на временном пути
 * (`ops/boolean-temp`: уплотнение + `polygon-clipping` → `path` из L):
 * кубические кривые приходят в точный CSG на следующем этапе. Открытые
 * линии/кривые и метки в операциях не участвуют: это не заливка.
 *
 * Rich-API `booleanOperation` возвращает причину отказа
 * (`invalid_operands|degenerate|numeric|limit`) для тоста; обёртки
 * `mergePrimitives`/`subtractPrimitives`/`subtractFromPrimitives` сохраняют
 * контракт `scene | null`. Пустой результат легален: сцена без операндов и
 * пустой `createdIds` (UI отключает «Вычесть» по `isEmptyBooleanResult`).
 */

export { isClosedPrimitive };

/** Операция Boolean: `merge` — объединение, `subtract` — вычитание. */
export type BooleanOperationKind = CsgKind;

/** Причина отказа rich-API; совпадает с кодами CSG-ядра. */
export type BooleanFailureReason = CsgFailureReason;

export interface BooleanOperationRequest {
  kind: BooleanOperationKind;
  ids: string[];
  /**
   * База вычитания: обязана входить в `ids`. Без неё вычитается из нижней
   * выбранной по сцене; для `merge` не используется.
   */
  baseId?: string;
}

export type BooleanOperationResult =
  | { ok: true; scene: SceneRecord; createdIds: string[] }
  | { ok: false; reason: BooleanFailureReason };

function styleOf(primitive: ScenePrimitive): CsgStyle {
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

interface BooleanPlan {
  /** Выбранные операнды в порядке сцены. */
  operands: ScenePrimitive[];
  /** Подлежащая вычитанию фигура: нижняя из выбранных или заданная явно. */
  base: ScenePrimitive;
  insertAt: number;
  source: ScenePrimitive;
}

/**
 * Проверка запроса и план вставки. Все переданные `ids` обязаны найтись в
 * сцене: молча игнорировать пропавший id значило бы объединить не то, что
 * выбрал мастер. Для `subtract` явная база обязана входить в `ids`; без неё
 * база — нижняя выбранная. `baseId` для `merge` не проверяется: порядок
 * геометрии на объединение не влияет.
 */
function plan(
  scene: SceneRecord,
  kind: BooleanOperationKind,
  ids: string[],
  baseId?: string,
): BooleanPlan | null {
  const unique = [...new Set(ids)];
  if (unique.length < 2) return null;
  const operands = scene.primitives.filter((primitive) =>
    unique.includes(primitive.id),
  );
  if (operands.length !== unique.length) return null;
  if (!operands.every(isClosedPrimitive)) return null;
  const base =
    kind === 'merge' || baseId === undefined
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

/**
 * Кубические сегменты точный CSG пока не разбирает, поэтому `path` с хотя бы
 * одним `C` (включая мигрированные v6-пути) временно идёт старым путём;
 * остальные операнды — L/A — идут точным CSG и сюда не попадают.
 */
function needsTempBoolean(primitive: ScenePrimitive): boolean {
  if (primitive.kind !== 'path') return false;
  return primitive.contours.some((contour) =>
    contour.segments.some((segment) => segment.type === 'C'),
  );
}

/**
 * Собрать кандидата, вставить на место верхнего операнда и прогнать strict
 * v7 (как PATCH). Лимиты и геометрию уже проверили ядро и маппинг; здесь
 * ловятся границы сцены, id и структура — ошибка кандидата не должна
 * оставлять сцену в невалидном состоянии.
 */
function finalize(
  scene: SceneRecord,
  prepared: BooleanPlan,
  results: ScenePrimitive[],
): BooleanOperationResult {
  const nextScene = insertResults(scene, prepared, results);
  try {
    parseSceneValue(nextScene, null, false);
  } catch {
    return { ok: false, reason: 'numeric' };
  }
  return {
    ok: true,
    scene: nextScene,
    createdIds: results.map((primitive) => primitive.id),
  };
}

function exactBoolean(
  scene: SceneRecord,
  prepared: BooleanPlan,
  kind: BooleanOperationKind,
  ordered: ScenePrimitive[],
): BooleanOperationResult {
  const result = booleanComponents(kind, ordered);
  if (!result.ok) return { ok: false, reason: result.reason };
  const operandIds = new Set(prepared.operands.map((item) => item.id));
  const remaining = scene.primitives.filter(
    (primitive) => !operandIds.has(primitive.id),
  );
  // Лимиты считаются от остатка сцены: результат занимает место операндов.
  const maxPrimitives = SCENE_LIMITS.primitivesPerScene - remaining.length;
  const maxPoints =
    SCENE_LIMITS.totalPointsPerScene - countScenePoints(remaining);
  const mapped = mapCsgComponents(result.components, {
    style: styleOf(prepared.source),
    grid: scene.grid,
    maxPrimitives,
    maxPoints,
  });
  if (!mapped.ok) return { ok: false, reason: mapped.reason };
  return finalize(scene, prepared, mapped.primitives);
}

/**
 * Объединить/вычесть выбранные замкнутые фигуры. Порядок `ids` на геометрию
 * не влияет: для `subtract` база всегда первая (явная `baseId` или нижняя
 * выбранная), остальные вычитаемые — в порядке сцены; `merge` идёт в порядке
 * сцены. Сцена при отказе не меняется, `createdIds` — новые примитивы
 * результата (пустой результат даёт пустой список).
 */
export function booleanOperation(
  scene: SceneRecord,
  request: BooleanOperationRequest,
): BooleanOperationResult {
  const { kind, ids, baseId } = request;
  const prepared = plan(scene, kind, ids, baseId);
  if (!prepared) return { ok: false, reason: 'invalid_operands' };
  const ordered =
    kind === 'subtract'
      ? [
          prepared.base,
          ...prepared.operands.filter(
            (primitive) => primitive.id !== prepared.base.id,
          ),
        ]
      : prepared.operands;
  if (ordered.some(needsTempBoolean)) {
    // Временный путь: все операнды уплотняются, результат — off-grid `path`
    // из L. Точный CSG для C подключится на следующем этапе.
    const operandIds = new Set(prepared.operands.map((item) => item.id));
    const temp = tempBooleanPaths(
      kind,
      ordered,
      scene,
      operandIds,
      styleOf(prepared.source),
    );
    if (!temp.ok) return { ok: false, reason: temp.reason };
    return finalize(scene, prepared, temp.primitives);
  }
  return exactBoolean(scene, prepared, kind, ordered);
}

/** Объединить выбранные замкнутые фигуры; `null` — отказ. */
export function mergePrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const result = booleanOperation(scene, { kind: 'merge', ids });
  return result.ok ? result.scene : null;
}

/**
 * Вычесть из нижней выбранной фигуры все остальные выбранные. Порядок `ids`
 * не важен: база — нижняя по сцене, остальные вычитаемые — в порядке сцены.
 */
export function subtractPrimitives(
  scene: SceneRecord,
  ids: string[],
): SceneRecord | null {
  const result = booleanOperation(scene, { kind: 'subtract', ids });
  return result.ok ? result.scene : null;
}

/**
 * Вычесть из явно выбранной базы все остальные выбранные фигуры. Порядок
 * `ids` не важен: база всегда первая, а стиль, дырки и место вставки
 * результата считаются теми же правилами, что и у `subtractPrimitives`.
 * Порядок сцены на выбор базы не влияет.
 *
 * `baseId === undefined` — вызов без явной базы (старые места/контекстное
 * меню): работает как `subtractPrimitives`, то есть вычитает из нижней.
 */
export function subtractFromPrimitives(
  scene: SceneRecord,
  baseId: string | undefined,
  ids: string[],
): SceneRecord | null {
  const result = booleanOperation(scene, {
    kind: 'subtract',
    ids,
    ...(baseId === undefined ? {} : { baseId }),
  });
  return result.ok ? result.scene : null;
}

/** Есть ли среди выбранных хотя бы две замкнутые фигуры для булевой операции. */
export function canBoolean(scene: SceneRecord, ids: string[]): boolean {
  const operands = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (operands.length < 2) return false;
  return operands.every(isClosedPrimitive);
}
