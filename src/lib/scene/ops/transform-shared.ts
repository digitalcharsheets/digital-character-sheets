import type {
  SceneMatrix,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '../model';
import {
  applyMatrix,
  isIdentityMatrix,
  matrixDet,
  matrixSingularValues,
  multiplyMatrices,
  roundSceneMatrix,
  SCENE_MATRIX_LIMITS,
} from '../transform';
import {
  activeSceneMatrix,
  primitiveLocalBounds,
  primitiveWorldBounds,
  primitiveWorldCanvasBounds,
} from '../world-geometry';
import type { PlaneBounds, ResizeCorner } from './edit';
import { groupMembers } from './group-membership';
import { primitiveIdsOf, tokenIdsOf, type SceneSelection } from './selection';

/**
 * ─── LANDMARK: SCENE TRANSFORM SHARED ─────────────────────────────────────
 * Общий слой операций трансформации: цель по выделению, рамка, канон записи
 * матрицы, проверка кандидата (пределы + мировые границы), общие матричные
 * помощники и пределы полей. Вынесено из `ops/transform.ts`, чтобы и
 * геометрические жесты (`transform.ts`), и числовые поля
 * (`transform-numeric.ts`) укладывались в бюджет строк и не дублировали
 * проверки.
 *
 * Соглашения (этап 3, §5.8): pivot поворота/полей — центр мирового AABB
 * цели; identity-матрица после округления опускается; невалидный кандидат
 * (пределы матрицы или выход за холст) не возвращается. `groupId` и
 * локальная геометрия не меняются.
 */

const IDENTITY_MATRIX: SceneMatrix = [1, 0, 0, 1, 0, 0];

/**
 * Пределы числовых полей и рамки. Угол — до 10 оборотов; наклон строго
 * меньше 90° (иначе `K` вырожден); масштабы — проценты 1…10000, остальное
 * ловят пределы матрицы (`σ` 0.01…100). Смещение ручки поворота — 0.6 клетки
 * над верхней стороной рамки в её локальных/мировых осях.
 */
export const SCENE_TRANSFORM_LIMITS = {
  minScalePercent: 1,
  maxScalePercent: 10_000,
  maxAngleDegrees: 3_600,
  skewLimitDegrees: 90,
  minPositiveScale: 1e-3,
  minExtent: 0.5,
  minEllipseExtent: 1,
  rotateHandleOffset: 0.6,
} as const;

/** Поля секции «Трансформация»: углы в градусах, масштабы в процентах. */
export interface TransformFields {
  angle: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
}

export interface SingleTransformTarget {
  kind: 'single';
  primitive: ScenePrimitive;
  /** Матрица примитива; отсутствие поля эквивалентно identity. */
  matrix: SceneMatrix;
  /** Локальный визуальный bbox — рамка ручек в локальных осях. */
  localBounds: PlaneBounds;
  /** Мировой AABB (у метки — по отрисованной рамке текста). */
  worldBounds: PlaneBounds;
  /** Центр `worldBounds` — pivot поворота/наклона/числовых полей. */
  center: ScenePoint;
}

export interface GroupTransformTarget {
  kind: 'group';
  /** Полный состав группы в порядке сцены. */
  primitives: ScenePrimitive[];
  worldBounds: PlaneBounds;
  center: ScenePoint;
}

export type TransformTarget = SingleTransformTarget | GroupTransformTarget;

export interface TransformFrame {
  kind: 'single' | 'group';
  corners: Record<ResizeCorner, ScenePoint>;
  /** Ручка поворота: над верхней стороной рамки на 0.6 клетки. */
  rotateHandle: ScenePoint;
  center: ScenePoint;
}

export interface ResizeTargetOptions {
  /** Shift: одинаковый масштаб по осям с ненулевым extent (без shear). */
  uniform?: boolean;
}

export type ApplyTransformFailure = 'invalid' | 'bounds';

export interface ApplyTransformResult {
  scene: SceneRecord;
  ok: boolean;
  reason?: ApplyTransformFailure;
}

export function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

export function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Угол в градусах в канон `(−180, 180]`; `-0` превращается в `0`. */
export function normalizeAngleDegrees(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let wrapped = angle % 360;
  if (wrapped > 180) wrapped -= 360;
  else if (wrapped <= -180) wrapped += 360;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

/** Центр прямоугольника. */
export function boundsCenter(bounds: PlaneBounds): ScenePoint {
  return { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
}

/** Объединение мировых AABB участников; пустой список не используется. */
function unionBounds(bounds: readonly PlaneBounds[]): PlaneBounds {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const item of bounds) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.w);
    maxY = Math.max(maxY, item.y + item.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function cornerPoint(
  bounds: PlaneBounds,
  corner: ResizeCorner,
): ScenePoint {
  switch (corner) {
    case 'nw':
      return { x: bounds.x, y: bounds.y };
    case 'ne':
      return { x: bounds.x + bounds.w, y: bounds.y };
    case 'se':
      return { x: bounds.x + bounds.w, y: bounds.y + bounds.h };
    case 'sw':
      return { x: bounds.x, y: bounds.y + bounds.h };
  }
}

/** Угол, противоположный перетаскиваемому: он остаётся на месте. */
export const OPPOSITE_CORNER: Record<ResizeCorner, ResizeCorner> = {
  nw: 'se',
  ne: 'sw',
  se: 'nw',
  sw: 'ne',
};

/** Четыре угла рамки в порядке по часовой стрелке от `nw`. */
export function boundsCorners(
  bounds: PlaneBounds,
): Record<ResizeCorner, ScenePoint> {
  return {
    nw: cornerPoint(bounds, 'nw'),
    ne: cornerPoint(bounds, 'ne'),
    se: cornerPoint(bounds, 'se'),
    sw: cornerPoint(bounds, 'sw'),
  };
}

/**
 * Линейная часть `R(angle) · S(sx, sy) · K(skew)` — канон декомпозиции
 * `decomposeSceneMatrix` (§5.8): `S·K = [[sx, sx·tanα], [0, sy]]`, поэтому
 * `a = cosθ·sx`, `b = sinθ·sx`, `c = cosθ·sx·tanα − sinθ·sy`,
 * `d = sinθ·sx·tanα + cosθ·sy`.
 */
export function linearMatrix(
  angleDegrees: number,
  skewDegrees: number,
  scaleX: number,
  scaleY: number,
): SceneMatrix {
  const angle = toRadians(angleDegrees);
  const skew = toRadians(skewDegrees);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tan = Math.tan(skew);
  return [
    cos * scaleX,
    sin * scaleX,
    cos * scaleX * tan - sin * scaleY,
    sin * scaleX * tan + cos * scaleY,
    0,
    0,
  ];
}

/**
 * `D = T(pivot) · linear · T(−pivot)`: линейная часть `linear` вокруг точки
 * мира `pivot`. Так строятся поворот, skew, resize и числовые поля; перенос
 * сокращается в `e`/`f` без отдельного умножения матриц.
 *
 * Линейная часть сначала округляется до 1e-6, и только потом из неё
 * считается перенос: иначе округлённые `c` и `e` расходятся на 1e-6 и
 * «нейтральное» применение поля (например, наклон 30° → 0°) оставляло бы
 * паразитный сдвиг вместо identity.
 */
export function aroundPivot(
  linear: SceneMatrix,
  pivot: ScenePoint,
): SceneMatrix {
  const [a, b, c, d] = roundSceneMatrix(linear);
  return [
    a,
    b,
    c,
    d,
    pivot.x - (a * pivot.x + c * pivot.y),
    pivot.y - (b * pivot.x + d * pivot.y),
  ];
}

function matricesEqual(left: SceneMatrix, right: SceneMatrix): boolean {
  return left.every((value, index) => value === right[index]);
}

/**
 * Записать матрицу примитиву по канону: identity опускается, совпадающая
 * матрица не создаёт новый объект (нужно, чтобы операция без изменений
 * вернула исходную сцену и не породила пустой undo).
 */
export function withMatrix(
  primitive: ScenePrimitive,
  matrix: SceneMatrix,
): ScenePrimitive {
  if (isIdentityMatrix(matrix)) {
    if (primitive.matrix === undefined) return primitive;
    const { matrix: _matrix, ...rest } = primitive;
    return rest as ScenePrimitive;
  }
  if (primitive.matrix && matricesEqual(primitive.matrix, matrix)) {
    return primitive;
  }
  return { ...primitive, matrix };
}

/** Пределы матрицы — те же, что у строгого разбора `validation/matrix.ts`. */
export function matrixWithinLimits(matrix: SceneMatrix): boolean {
  if (!matrix.every(Number.isFinite)) return false;
  if (Math.abs(matrixDet(matrix)) < SCENE_MATRIX_LIMITS.minDet) return false;
  const [sigma1, sigma2] = matrixSingularValues(matrix);
  if (
    !Number.isFinite(sigma1) ||
    !Number.isFinite(sigma2) ||
    sigma2 < SCENE_MATRIX_LIMITS.minScale ||
    sigma1 > SCENE_MATRIX_LIMITS.maxScale
  ) {
    return false;
  }
  return (
    Math.abs(matrix[4]) <= SCENE_MATRIX_LIMITS.maxTranslate &&
    Math.abs(matrix[5]) <= SCENE_MATRIX_LIMITS.maxTranslate
  );
}

/** Есть ли у примитива действующая (не identity) матрица. */
export function hasTransformMatrix(primitive: ScenePrimitive): boolean {
  return activeSceneMatrix(primitive) !== undefined;
}

/** Синоним `hasTransformMatrix`; меню и панель используют разные имена. */
export function primitiveHasMatrix(primitive: ScenePrimitive): boolean {
  return hasTransformMatrix(primitive);
}

/**
 * Все примитивы с `matrix` лежат в мире: фигуры — визуальным AABB, метка —
 * точкой якоря `M·(x, y)` (текстовый хвост может выступать за холст), допуск
 * `1e-4`. Примитивы без матрицы пропускаются: их локальная геометрия уже
 * проверена правилами v7 (сервер повторяет это же условие — мир проверяется
 * только при наличии `matrix`). Нечисловые габариты считаются выходом.
 */
export function sceneWithinWorldBounds(scene: SceneRecord): boolean {
  const tolerance = SCENE_MATRIX_LIMITS.worldTolerance;
  const { cols, rows } = scene.grid;
  for (const primitive of scene.primitives) {
    if (primitive.matrix === undefined) continue;
    const bounds = primitiveWorldCanvasBounds(primitive);
    if (
      !Number.isFinite(bounds.x) ||
      !Number.isFinite(bounds.y) ||
      !Number.isFinite(bounds.w) ||
      !Number.isFinite(bounds.h)
    ) {
      return false;
    }
    if (
      bounds.x < -tolerance ||
      bounds.y < -tolerance ||
      bounds.x + bounds.w > cols + tolerance ||
      bounds.y + bounds.h > rows + tolerance
    ) {
      return false;
    }
  }
  return true;
}

/** Пределы каждой матрицы сцены (без проверки мировых границ холста). */
export function matrixLimitsValid(scene: SceneRecord): boolean {
  for (const primitive of scene.primitives) {
    if (
      primitive.matrix !== undefined &&
      !matrixWithinLimits(primitive.matrix)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Применить мировую матрицу `transform` к матрицам цели: `M_i' = D · M_i`.
 * Identity-участник получает `D`; identity после округления опускается.
 * Возвращает исходную сцену, если ни одна матрица не изменилась.
 */
export function composeTarget(
  scene: SceneRecord,
  target: TransformTarget,
  transform: SceneMatrix,
): SceneRecord {
  const targetIds = new Set(
    target.kind === 'single'
      ? [target.primitive.id]
      : target.primitives.map((primitive) => primitive.id),
  );
  let changed = false;
  const primitives = scene.primitives.map((primitive) => {
    if (!targetIds.has(primitive.id)) return primitive;
    const current = primitive.matrix ?? IDENTITY_MATRIX;
    const next = roundSceneMatrix(multiplyMatrices(transform, current));
    const updated = withMatrix(primitive, next);
    if (updated !== primitive) changed = true;
    return updated;
  });
  return changed ? { ...scene, primitives } : scene;
}

/**
 * Цель трансформации по выделению:
 * - `single` — ровно один выбранный примитив без `groupId` (обычный клик или
 *   Ctrl+клик по участнику группы дают одиночного участника — тогда `null`);
 * - `group` — выделение содержит полный состав одной группы (≥2 участников)
 *   и не содержит токенов/посторонних фигур;
 * - `null` — токен, смешанное, множественное без полной группы, одиночный
 *   участник группы, отсутствующие id. Move для таких наборов работает как
 *   раньше, ручек и числовых полей нет.
 */
export function transformTarget(
  scene: SceneRecord,
  selection: SceneSelection,
): TransformTarget | null {
  const selectedIds = primitiveIdsOf(selection);
  if (selectedIds.length === 0) return null;
  // Токены в выделении — смешанный набор: трансформировать их нельзя, а
  // частичная трансформация группы запрещена.
  if (tokenIdsOf(selection).length > 0) return null;
  const wanted = new Set(selectedIds);
  const selected = scene.primitives.filter((primitive) =>
    wanted.has(primitive.id),
  );
  if (selected.length !== wanted.size) return null;
  if (selected.length === 1) {
    const primitive = selected[0];
    if (primitive.groupId !== undefined) return null;
    const matrix = primitive.matrix ?? IDENTITY_MATRIX;
    const localBounds = primitiveLocalBounds(primitive);
    const worldBounds = primitiveWorldBounds(primitive);
    return {
      kind: 'single',
      primitive,
      matrix,
      localBounds,
      worldBounds,
      center: boundsCenter(worldBounds),
    };
  }
  const groupId = selected[0].groupId;
  if (
    groupId === undefined ||
    !selected.every((primitive) => primitive.groupId === groupId)
  ) {
    return null;
  }
  const members = groupMembers(scene, groupId);
  if (members.length !== selected.length) return null;
  const worldBounds = unionBounds(members.map(primitiveWorldBounds));
  return {
    kind: 'group',
    primitives: members,
    worldBounds,
    center: boundsCenter(worldBounds),
  };
}

/**
 * Рамка цели: углы и ручка поворота. У одиночной фигуры углы — образы углов
 * локального bbox через её матрицу (ориентированная рамка), ручка — образ
 * точки над локальной верхней стороной, поэтому при повороте/отражении она
 * остаётся «над рамкой» в её осях. У группы рамка — мировой AABB, ручка — над
 * его верхней стороной. `center` — pivot поворота (центр мирового AABB).
 */
export function transformFrame(target: TransformTarget): TransformFrame {
  const offset = SCENE_TRANSFORM_LIMITS.rotateHandleOffset;
  if (target.kind === 'group') {
    return {
      kind: 'group',
      corners: boundsCorners(target.worldBounds),
      rotateHandle: {
        x: target.center.x,
        y: target.worldBounds.y - offset,
      },
      center: target.center,
    };
  }
  const local = boundsCorners(target.localBounds);
  const { matrix } = target;
  return {
    kind: 'single',
    corners: {
      nw: applyMatrix(matrix, local.nw),
      ne: applyMatrix(matrix, local.ne),
      se: applyMatrix(matrix, local.se),
      sw: applyMatrix(matrix, local.sw),
    },
    // Ручка — образ локальной точки (cx, y − offset): при отражении/повороте
    // она идёт вдоль локальной −y, а не мировой вертикали.
    rotateHandle: applyMatrix(matrix, {
      x: target.localBounds.x + target.localBounds.w / 2,
      y: target.localBounds.y - offset,
    }),
    center: target.center,
  };
}
