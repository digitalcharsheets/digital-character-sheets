import { countScenePoints, SCENE_LIMITS } from '../limits';
import type {
  SceneMatrix,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '../model';
import { applyMatrix, invertMatrix, SCENE_MATRIX_LIMITS } from '../transform';
import { normalizeWallMode } from '../wall-mode';
import {
  activeSceneMatrix,
  primitiveWorldCanvasBounds,
} from '../world-geometry';
import type { PlaneBounds } from './curve-edit';
import {
  clampScenePoint,
  primitiveBounds,
  primitiveContainsPoint,
} from './edit';
import {
  arcVertexHandles,
  moveArcHandle,
  normalizeVertexArcAngles,
  VERTEX_ARC_MIN_RADIUS,
  VERTEX_ARC_MIN_SWEEP_DEGREES,
} from './vertex-arc';
import {
  applyPathArcFlags,
  deletePathAnchor,
  deletePathControlPair,
  movePathAnchor,
  movePathControl,
  pathVertexHandles,
} from './vertex-path';
import { addPathAnchor } from './vertex-path-add';

/**
 * ─── LANDMARK: VERTEX EDITING ─────────────────────────────────────────────
 * Чистая библиотека правки вершин, контрольных точек и дуг для будущего UI
 * (без React/DOM/канваса): polygon/polyline, v7-`path` (L/C/A) и `arc`.
 * Каждый вызов — чистая функция над `SceneRecord`: при изменении возвращается
 * новый документ (один жест — один шаг undo в контроллере), остальные поля,
 * `rev`/`updatedAt` и порядок примитивов не трогаются; отклонённая или
 * ничего не меняющая операция возвращает исходный `scene` (`===`), чтобы
 * контроллер не создавал пустой шаг истории.
 *
 * Ручки отдаются в мировых координатах (`matrix × локальная точка`), указатель
 * переводится в локальные координаты обратной матрицей — поэтому поворот,
 * масштаб и наклон v8 не «сплющивают» ручки и не меняют авторскую геометрию.
 * Для polygon/polyline вершина снапится к 0.5 и клэмпится в сетку (legacy
 * off-grid: двигается только выбранная вершина, остальные не ломаются);
 * `path`/`arc` — off-grid, без привязки. Strict-валидность сохраняется:
 * `path`/`arc` проходят ту же проверку, что серверный PATCH, а при выходе за
 * сетку/лимиты геометрия клэмпится (координаты, радиусы, центр) или операция
 * отклоняется (полный эллипс `A`, нулевой `L`/`A`, лимиты 64/256/600).
 *
 * Политика групп/readOnly не здесь: операции работают с любым примитивом по
 * id (в том числе участником группы и CSG-результатом), а показывать ли ручки
 * — решает UI/контроллер. rect/ellipse/label ручек не получают (у них
 * resize/inline v8).
 */

export type VertexEditKind = 'polygon' | 'polyline' | 'path' | 'arc' | 'none';

export type VertexHandleKind =
  | 'vertex'
  | 'anchor'
  | 'control'
  | 'arc-center'
  | 'arc-radius'
  | 'arc-start'
  | 'arc-end';

/** Направляющая ручки в мировых координатах (пунктир в UI). */
export interface VertexGuide {
  from: ScenePoint;
  to: ScenePoint;
}

/**
 * Дескриптор одной ручки. `local` — точка в локальной системе примитива,
 * `world` — она же после `matrix`; `index` — индекс вершины (polygon/
 * polyline), якоря (anchor) или сегмента (control); у `arc-*` — 0.
 */
export interface VertexHandle {
  id: string;
  kind: VertexHandleKind;
  local: ScenePoint;
  world: ScenePoint;
  index: number;
  /** polygon/polyline: 0 — внешнее кольцо, 1+ — дырки. */
  ring?: number;
  /** path: индекс контура. */
  contour?: number;
  /** path/control: индекс сегмента (равен `index`). */
  segment?: number;
  /** path/control: какая контрольная точка кубики. */
  control?: 'c1' | 'c2';
  /** arc-radius: локальная ось радиуса. */
  axis?: 'rx' | 'ry';
  /** arc-radius: текущий радиус, клетки. */
  radius?: number;
  /** arc-start/arc-end: угол в градусах, как хранится в данных. */
  angle?: number;
  /** Направляющая: C — якорь → контрольная точка; дуга — центр → ручка. */
  guide?: VertexGuide;
}

/** `A`-сегмент `path` для переключателей `largeArc`/`sweep` в UI. */
export interface VertexPathArcInfo {
  contour: number;
  segment: number;
  rx: number;
  ry: number;
  rotation: number;
  largeArc: boolean;
  sweep: boolean;
  startHandleId: string;
  endHandleId: string;
  localStart: ScenePoint;
  localEnd: ScenePoint;
  worldStart: ScenePoint;
  worldEnd: ScenePoint;
}

/** Набор ручек выделенного одиночного примитива (в мировых координатах). */
export interface VertexHandleSet {
  primitiveId: string;
  kind: VertexEditKind;
  editable: boolean;
  /** Активная матрица примитива; identity, если поля нет. */
  matrix: SceneMatrix;
  /** Мировые габариты примитива (`primitiveBounds`). */
  bounds: PlaneBounds;
  handles: VertexHandle[];
  /** `A`-сегменты `path`; у остальных видов пусто. */
  pathArcs: VertexPathArcInfo[];
}

/**
 * Параметры hit-test ручек. Радиус задан в экранных px (10–12 desktop,
 * ≥24 touch — см. `VERTEX_HANDLE_RADIUS_PX`), а расстояние считается в мире,
 * поэтому нужен масштаб `pxPerCell` (сколько экранных px в одной клетке).
 */
export interface VertexHitTestOptions {
  radiusPx: number;
  pxPerCell: number;
  /** Допуск попадания в тело в клетках; по умолчанию 0.25, как у выбора. */
  bodyTolerance?: number;
}

export interface VertexHandleHit {
  handle: VertexHandle;
  /** Расстояние от указателя до ручки в экранных px. */
  distancePx: number;
}

/**
 * Что под указателем у выделенного примитива: ручка (приоритет выше) или
 * тело фигуры. `null` — мимо.
 */
export type VertexEditTarget =
  | { kind: 'handle'; handle: VertexHandle; distancePx: number }
  | { kind: 'body'; primitive: ScenePrimitive };

/** Радиусы захвата ручек в экранных px: desktop 12, touch 24. */
export const VERTEX_HANDLE_RADIUS_PX = { desktop: 12, touch: 24 } as const;

/** Опции добавления вершины: `maxDistance` — предел в локальных клетках. */
export interface VertexAddOptions {
  maxDistance?: number;
}

/** Переключатели `A`-сегмента `path`. */
export interface VertexPathArcFlags {
  largeArc?: boolean;
  sweep?: boolean;
}

const IDENTITY_MATRIX: SceneMatrix = [1, 0, 0, 1, 0, 0];
const BODY_TOLERANCE = 0.25;
const HIT_EPS = 1e-9;

/**
 * Приоритет ручек при равном расстоянии (совпавшие позиции). У `path`
 * контрольная точка важнее якоря (иначе совпавшую с якорем `c1` нельзя
 * увести); у `arc` конец дуги важнее ручки радиуса: иначе дуга, начинающаяся
 * ровно на оси (0°/90°/180°/270°), навсегда застревала бы в этой точке.
 */
const HANDLE_PRIORITY: Record<VertexHandleKind, number> = {
  control: 0,
  'arc-start': 1,
  'arc-end': 1,
  'arc-radius': 2,
  anchor: 3,
  'arc-center': 4,
  vertex: 5,
};

function isFinitePoint(point: ScenePoint): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * Мировой образ матричного примитива обязан лежать в холсте: strict-разбор
 * проверяет это отдельно от локальной сетки (`assertWorldCanvasBounds`).
 * Локальный клэмп матрицу не учитывает, поэтому выход за холст в мире —
 * отказ операции, а не невалидный документ.
 */
function fitsWorldCanvas(
  primitive: ScenePrimitive,
  grid: SceneRecord['grid'],
): boolean {
  if (primitive.matrix === undefined) return true;
  const bounds = primitiveWorldCanvasBounds(primitive);
  const tolerance = SCENE_MATRIX_LIMITS.worldTolerance;
  return (
    bounds.x >= -tolerance &&
    bounds.y >= -tolerance &&
    bounds.x + bounds.w <= grid.cols + tolerance &&
    bounds.y + bounds.h <= grid.rows + tolerance
  );
}

/** Активная матрица примитива или identity (для ручек и обратного перевода). */
export function vertexPrimitiveMatrix(primitive: ScenePrimitive): SceneMatrix {
  return activeSceneMatrix(primitive) ?? IDENTITY_MATRIX;
}

/** Локальная точка примитива → мир (`matrix × точка`). */
export function vertexLocalToWorld(
  primitive: ScenePrimitive,
  local: ScenePoint,
): ScenePoint {
  return applyMatrix(vertexPrimitiveMatrix(primitive), local);
}

/**
 * Мировая точка → локальные координаты примитива обратной матрицей.
 * `null` при нечисловой точке или вырожденной матрице (валидная `matrix` v8
 * обратима, но API не полагается на это молча).
 */
export function vertexWorldToLocal(
  primitive: ScenePrimitive,
  world: ScenePoint,
): ScenePoint | null {
  if (!isFinitePoint(world)) return null;
  const matrix = vertexPrimitiveMatrix(primitive);
  const inverse = invertMatrix(matrix);
  if (!inverse) return null;
  return applyMatrix(inverse, world);
}

type PolygonLike = Extract<ScenePrimitive, { kind: 'polygon' | 'polyline' }>;

interface RingView {
  ring: number;
  points: readonly ScenePoint[];
  closed: boolean;
}

function polygonRings(primitive: PolygonLike): RingView[] {
  if (primitive.kind === 'polyline') {
    return [{ ring: 0, points: primitive.points, closed: false }];
  }
  return [
    { ring: 0, points: primitive.points, closed: true },
    ...(primitive.holes ?? []).map((points, index) => ({
      ring: index + 1,
      points,
      closed: true,
    })),
  ];
}

function ringPoints(
  primitive: PolygonLike,
  ring: number,
): readonly ScenePoint[] | null {
  return (
    polygonRings(primitive).find((item) => item.ring === ring)?.points ?? null
  );
}

function replaceRing(
  primitive: PolygonLike,
  ring: number,
  points: ScenePoint[],
): PolygonLike {
  if (ring === 0) return { ...primitive, points };
  if (primitive.kind === 'polyline') return primitive;
  return {
    ...primitive,
    holes: (primitive.holes ?? []).map((hole, index) =>
      index === ring - 1 ? points : hole,
    ),
  };
}

function polygonVertexHandles(
  primitive: PolygonLike,
  matrix: SceneMatrix,
): VertexHandle[] {
  const handles: VertexHandle[] = [];
  for (const { ring, points } of polygonRings(primitive)) {
    points.forEach((local, index) => {
      handles.push({
        id: `poly:${ring}:${index}`,
        kind: 'vertex',
        local: { x: local.x, y: local.y },
        world: applyMatrix(matrix, local),
        ring,
        index,
      });
    });
  }
  return handles;
}

interface EdgeProjection {
  ring: number;
  edge: number;
  point: ScenePoint;
  distance: number;
}

function projectOnEdge(
  from: ScenePoint,
  to: ScenePoint,
  point: ScenePoint,
): { point: ScenePoint; distance: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared > 0
      ? Math.min(
          1,
          Math.max(
            0,
            ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared,
          ),
        )
      : 0;
  const projected = { x: from.x + dx * t, y: from.y + dy * t };
  return {
    point: projected,
    distance: Math.hypot(point.x - projected.x, point.y - projected.y),
  };
}

/** Ближайшее ребро polygon (включая дырки) или polyline (без замыкания). */
function nearestPolygonEdge(
  primitive: PolygonLike,
  localPoint: ScenePoint,
): EdgeProjection | null {
  let best: EdgeProjection | null = null;
  for (const { ring, points, closed } of polygonRings(primitive)) {
    const edges = closed ? points.length : points.length - 1;
    for (let edge = 0; edge < edges; edge += 1) {
      const from = points[edge];
      const to = points[(edge + 1) % points.length];
      const projection = projectOnEdge(from, to, localPoint);
      if (!best || projection.distance < best.distance - HIT_EPS) {
        best = {
          ring,
          edge,
          point: projection.point,
          distance: projection.distance,
        };
      }
    }
  }
  return best;
}

function movePolygonVertex(
  primitive: PolygonLike,
  handle: VertexHandle,
  localTarget: ScenePoint,
  grid: SceneRecord['grid'],
): PolygonLike | null {
  if (!isFinitePoint(localTarget)) return null;
  const ring = handle.ring ?? 0;
  const points = ringPoints(primitive, ring);
  if (!points || handle.index < 0 || handle.index >= points.length) return null;
  // Привязка к 0.5 и зажим в сетку — только для перемещаемой вершины:
  // остальные (включая legacy off-grid) остаются как были.
  const target = clampScenePoint(localTarget, grid);
  const current = points[handle.index];
  if (current.x === target.x && current.y === target.y) return null;
  const next = points.map((point, index) =>
    index === handle.index ? target : point,
  );
  return replaceRing(primitive, ring, next);
}

function addPolygonVertex(
  primitive: PolygonLike,
  localPoint: ScenePoint,
  grid: SceneRecord['grid'],
  options: VertexAddOptions,
): PolygonLike | null {
  if (!isFinitePoint(localPoint)) return null;
  const best = nearestPolygonEdge(primitive, localPoint);
  if (!best) return null;
  if (
    options.maxDistance !== undefined &&
    best.distance > options.maxDistance
  ) {
    return null;
  }
  const points = ringPoints(primitive, best.ring);
  if (!points) return null;
  if (points.length >= SCENE_LIMITS.pointsPerPrimitive) return null;
  const target = clampScenePoint(best.point, grid);
  const from = points[best.edge];
  const to = points[(best.edge + 1) % points.length];
  // Вершина ровно в существующем конце ребра ничего не добавляет.
  if (
    (target.x === from.x && target.y === from.y) ||
    (target.x === to.x && target.y === to.y)
  ) {
    return null;
  }
  const next = [
    ...points.slice(0, best.edge + 1),
    target,
    ...points.slice(best.edge + 1),
  ];
  return replaceRing(primitive, best.ring, next);
}

function deletePolygonVertex(
  primitive: PolygonLike,
  handle: VertexHandle,
): PolygonLike | null {
  const ring = handle.ring ?? 0;
  const points = ringPoints(primitive, ring);
  if (!points || handle.index < 0 || handle.index >= points.length) return null;
  const minimum =
    ring === 0 && primitive.kind === 'polyline'
      ? SCENE_LIMITS.minPointsPerPrimitive
      : SCENE_LIMITS.minPointsPerClosedPrimitive;
  if (points.length <= minimum) return null;
  return replaceRing(
    primitive,
    ring,
    points.filter((_, index) => index !== handle.index),
  );
}

/**
 * Ручки выделенного одиночного примитива: polygon/polyline — вершины (и
 * вершины дырок), `path` — якоря и контрольные `C` с направляющими, `arc` —
 * центр, радиусы и концы. У rect/ellipse/label ручек нет (`kind: 'none'`).
 */
export function describeVertexHandles(
  primitive: ScenePrimitive,
): VertexHandleSet {
  const matrix = vertexPrimitiveMatrix(primitive);
  const bounds = primitiveBounds(primitive);
  const base = {
    primitiveId: primitive.id,
    matrix,
    bounds,
    pathArcs: [] as VertexPathArcInfo[],
  };
  if (primitive.kind === 'polygon' || primitive.kind === 'polyline') {
    return {
      ...base,
      kind: primitive.kind,
      editable: true,
      handles: polygonVertexHandles(primitive, matrix),
    };
  }
  if (primitive.kind === 'path') {
    const { handles, pathArcs } = pathVertexHandles(primitive, matrix);
    return { ...base, kind: 'path', editable: true, handles, pathArcs };
  }
  if (primitive.kind === 'arc') {
    return {
      ...base,
      kind: 'arc',
      editable: true,
      handles: arcVertexHandles(primitive, matrix),
    };
  }
  return { ...base, kind: 'none', editable: false, handles: [] };
}

/**
 * Ближайшая ручка в пределах экранного радиуса. Расстояние в мире
 * умножается на `pxPerCell`; при равной дистанции побеждает приоритет вида
 * (`HANDLE_PRIORITY`). Нечисловые/неположительные параметры — `null`.
 */
export function hitTestVertexHandle(
  handles: readonly VertexHandle[],
  worldPoint: ScenePoint,
  options: VertexHitTestOptions,
): VertexHandleHit | null {
  if (!isFinitePoint(worldPoint) || handles.length === 0) return null;
  const { radiusPx, pxPerCell } = options;
  if (
    !Number.isFinite(radiusPx) ||
    radiusPx <= 0 ||
    !Number.isFinite(pxPerCell) ||
    pxPerCell <= 0
  ) {
    return null;
  }
  let best: VertexHandleHit | null = null;
  for (const handle of handles) {
    const distancePx =
      Math.hypot(handle.world.x - worldPoint.x, handle.world.y - worldPoint.y) *
      pxPerCell;
    if (distancePx > radiusPx + HIT_EPS) continue;
    if (
      !best ||
      distancePx < best.distancePx - HIT_EPS ||
      (Math.abs(distancePx - best.distancePx) <= HIT_EPS &&
        HANDLE_PRIORITY[handle.kind] < HANDLE_PRIORITY[best.handle.kind])
    ) {
      best = { handle, distancePx };
    }
  }
  return best;
}

/**
 * Что под указателем у выделенного примитива: сначала ручки (приоритет над
 * телом), затем тело фигуры (`primitiveContainsPoint`, с учётом `matrix`).
 * Мимо или неизвестный id — `null`.
 */
export function hitTestVertexTarget(
  scene: SceneRecord,
  primitiveId: string,
  worldPoint: ScenePoint,
  options: VertexHitTestOptions,
): VertexEditTarget | null {
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive || !isFinitePoint(worldPoint)) return null;
  const hit = hitTestVertexHandle(
    describeVertexHandles(primitive).handles,
    worldPoint,
    options,
  );
  if (hit) {
    return { kind: 'handle', handle: hit.handle, distancePx: hit.distancePx };
  }
  const tolerance =
    options.bodyTolerance === undefined || Number.isNaN(options.bodyTolerance)
      ? BODY_TOLERANCE
      : options.bodyTolerance;
  if (primitiveContainsPoint(primitive, worldPoint, tolerance)) {
    return { kind: 'body', primitive };
  }
  return null;
}

function replacePrimitive(
  scene: SceneRecord,
  primitiveId: string,
  primitive: ScenePrimitive,
): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.map((item) =>
      item.id === primitiveId
        ? primitive.kind === 'label'
          ? primitive
          : normalizeWallMode(primitive)
        : item,
    ),
  };
}

/**
 * Перенос ручки к мировой точке указателя. Единая точка входа для drag:
 * `handleId` из `describeVertexHandles`; координаты переводятся в локальные
 * обратной матрицей. Возвращает новый `SceneRecord` или исходный `scene`,
 * если ручка не найдена, движение ничего не изменило или результат не
 * проходит strict-валидацию.
 */
export function moveVertexHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
  worldPoint: ScenePoint,
): SceneRecord {
  if (!isFinitePoint(worldPoint)) return scene;
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) return scene;
  const handle = describeVertexHandles(primitive).handles.find(
    (item) => item.id === handleId,
  );
  if (!handle) return scene;
  const local = vertexWorldToLocal(primitive, worldPoint);
  if (!local) return scene;
  let candidate: ScenePrimitive | null = null;
  if (primitive.kind === 'polygon' || primitive.kind === 'polyline') {
    if (handle.kind !== 'vertex') return scene;
    candidate = movePolygonVertex(primitive, handle, local, scene.grid);
  } else if (primitive.kind === 'path') {
    if (handle.kind === 'anchor') {
      candidate = movePathAnchor(primitive, handle, local, scene.grid);
    } else if (handle.kind === 'control') {
      candidate = movePathControl(primitive, handle, local, scene.grid);
    }
  } else if (primitive.kind === 'arc') {
    candidate = moveArcHandle(primitive, handle, local, scene.grid);
  }
  if (!candidate || !fitsWorldCanvas(candidate, scene.grid)) return scene;
  return replacePrimitive(scene, primitiveId, candidate);
}

/**
 * Шаг ручки клавиатурой: `dx`/`dy` — в локальных клетках (для polygon/
 * polyline шаг 0.5 даёт ровно половину клетки авторской сетки, даже под
 * повёрнутой матрицей). Для дуги/`path` смещение переводится в мировую
 * точку и проходит обычный `moveVertexHandle`.
 */
export function nudgeVertexHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
  dx: number,
  dy: number,
): SceneRecord {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return scene;
  if (dx === 0 && dy === 0) return scene;
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) return scene;
  const handle = describeVertexHandles(primitive).handles.find(
    (item) => item.id === handleId,
  );
  if (!handle) return scene;
  const world = vertexLocalToWorld(primitive, {
    x: handle.local.x + dx,
    y: handle.local.y + dy,
  });
  return moveVertexHandle(scene, primitiveId, handleId, world);
}

/**
 * Добавление вершины/якоря по мировой точке: polygon/polyline — на ближайшее
 * ребро (snap 0.5), `path` — разбиение ближайшего сегмента (`L` — проекция,
 * `C` — де Кастело, `A` — по углу). У `arc`/rect/ellipse/label — no-op.
 * Сцена не выходит за бюджет точек 600; `path` — за лимиты 32/256.
 */
export function addVertexAt(
  scene: SceneRecord,
  primitiveId: string,
  worldPoint: ScenePoint,
  options: VertexAddOptions = {},
): SceneRecord {
  if (!isFinitePoint(worldPoint)) return scene;
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) return scene;
  const local = vertexWorldToLocal(primitive, worldPoint);
  if (!local) return scene;
  let candidate: ScenePrimitive | null = null;
  if (primitive.kind === 'polygon' || primitive.kind === 'polyline') {
    candidate = addPolygonVertex(primitive, local, scene.grid, options);
  } else if (primitive.kind === 'path') {
    candidate = addPathAnchor(primitive, local, scene.grid, options);
  } else {
    return scene;
  }
  if (!candidate || !fitsWorldCanvas(candidate, scene.grid)) return scene;
  const next = replacePrimitive(scene, primitiveId, candidate);
  if (countScenePoints(next.primitives) > SCENE_LIMITS.totalPointsPerScene) {
    return scene;
  }
  return next;
}

/**
 * Удаление ручки: polygon/polyline — вершина (полигон и дырки ≥ 3, линия
 * ≥ 2); `path` — якорь (соседи соединяются `L`, минимумы контура) или
 * контрольная точка `C` (убирается пара `c1/c2`, сегмент становится `L`).
 * У `arc` удалять нечего — no-op.
 */
export function deleteVertexHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) return scene;
  const handle = describeVertexHandles(primitive).handles.find(
    (item) => item.id === handleId,
  );
  if (!handle) return scene;
  let candidate: ScenePrimitive | null = null;
  if (primitive.kind === 'polygon' || primitive.kind === 'polyline') {
    if (handle.kind !== 'vertex') return scene;
    candidate = deletePolygonVertex(primitive, handle);
  } else if (primitive.kind === 'path') {
    if (handle.kind === 'anchor') {
      candidate = deletePathAnchor(primitive, handle, scene.grid);
    } else if (handle.kind === 'control') {
      candidate = deletePathControlPair(primitive, handle, scene.grid);
    }
  } else {
    return scene;
  }
  if (!candidate || !fitsWorldCanvas(candidate, scene.grid)) return scene;
  return replacePrimitive(scene, primitiveId, candidate);
}

/**
 * Переключатель `largeArc`/`sweep` у `A`-сегмента `path` (концы и якоря не
 * меняются). Если новая дуга не проходит strict-валидацию (полный эллипс
 * вышел из сетки) или флаги не изменились — возвращается исходный `scene`.
 */
export function setPathArcFlags(
  scene: SceneRecord,
  primitiveId: string,
  contourIndex: number,
  segmentIndex: number,
  flags: VertexPathArcFlags,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive || primitive.kind !== 'path') return scene;
  const candidate = applyPathArcFlags(
    primitive,
    contourIndex,
    segmentIndex,
    flags,
    scene.grid,
  );
  if (!candidate || !fitsWorldCanvas(candidate, scene.grid)) return scene;
  return replacePrimitive(scene, primitiveId, candidate);
}

export {
  normalizeVertexArcAngles,
  VERTEX_ARC_MIN_RADIUS,
  VERTEX_ARC_MIN_SWEEP_DEGREES,
};
