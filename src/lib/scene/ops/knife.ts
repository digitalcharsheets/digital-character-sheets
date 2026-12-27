import { newScenePrimitiveId } from '@/lib/storage/shared';

import { polygonArea } from '../geometry';
import type {
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
} from '../model';
import { normalizeWallMode, resolveWallMode } from '../wall-mode';
import { activeSceneMatrix } from '../world-geometry';
import { pruneSingletonGroups } from './group-membership';
import {
  fillCrossedBySegment,
  splitFillPrimitive,
  windowFillPrimitive,
  windowWorldFillPrimitive,
} from './knife-fills';
import {
  isWallPrimitive,
  splitCurveWallPrimitive,
  splitWallPrimitive,
  wallCrossedBySegment,
  windowCurveWallPrimitive,
  windowWallPrimitive,
} from './knife-walls';
import {
  closedPrimitiveIdsCrossedBySegment,
  outerPoints,
  validKnifeSegment,
  worldKnifeOperand,
  worldKnifeResultValid,
  type KnifeMode,
  type KnifeOptions,
  type SplitClosedPrimitivesResult,
} from './knife-world';
import {
  clipping,
  isClosedPrimitive,
  primitivePolygon,
  RING_POINT_LIMIT,
  ringToPoints,
  simplify,
  type Polygon,
} from './polygon-geometry';

/**
 * ─── LANDMARK: SCENE KNIFE ────────────────────────────────────────────────
 * Нож режет выбранные примитивы по проведённой линии и заменяет оригинал
 * частями на его месте в z-order.
 *
 * Режим `split` (по умолчанию) — бесконечная прямая через a–b:
 *  - старые замкнутые не-стены (rect/polygon) считаются `polygon-clipping`
 *    как пересечение с двумя полуплоскостями: дырки сохраняются, вершины
 *    привязаны к сетке 0.5;
 *  - заполненный эллипс делится на две закрытые `arc` (дуга + хорда) с
 *    точными углами; закрытые `arc`/`path` — на замкнутые `path` (дырки и
 *    части сохраняются, `C` — de Casteljau, `A` — по углу);
 *  - стена (`role: 'wall'`) любой формы режется на ОТКРЫТЫЕ части:
 *    эллипс — на открытые `arc`, rect/polygon — на `polyline` без крышек и
 *    замыкания, `arc`/`path` — на открытые `arc`/`path`. Стена не
 *    превращается в polygon-блок: это контур, а не заливка.
 *
 * Режим `window` — конечный отрезок a–b:
 *  - в стене в каждом пересечении вырезается участок длиной `windowSize`
 *    клеток по длине контура (перекрытия объединяются); у кривых стен концы
 *    точные (off-grid), у старых — привязка к 0.5;
 *  - из заливки вычитается полоса (щель) ширины `windowSize` вдоль a–b с
 *    квадратными торцами: rect/polygon — `polygon-clipping` (off-grid
 *    вершины → `path` L), L/A-кривые — ядро (строгие дуги), `path` с `C` —
 *    временное уплотнение до `path` L (до точного CSG).
 *
 * `null` — ничего не разрезано (промах, касание, прямая вдоль ребра/хорды).
 * Геометрический сбой ядра или вырожденный случай — отмена ВСЕЙ операции:
 * сцена возвращается нетронутой, в результате `failure: 'geometry'`, чтобы
 * UI показал отдельный тост, а не «ничего не пересечено».
 */

const AREA_EPSILON = 1e-9;
const WINDOW_SIZE_MIN = 0.5;
const WINDOW_SIZE_MAX = 5;
const WINDOW_SIZE_DEFAULT = 1;

// Публичные типы и таргетинг замкнутых живут в `knife-world` (мировой слой),
// чтобы ими пользовались и диспетчер, и мир; здесь — реэкспорт контракта.
export type { KnifeMode, KnifeOptions, SplitClosedPrimitivesResult };
export { closedPrimitiveIdsCrossedBySegment };

interface CutPart {
  points: ScenePoint[];
  holes: ScenePoint[][];
  area: number;
}

function resolveMode(options: KnifeOptions | undefined): KnifeMode {
  return options?.mode === 'window' ? 'window' : 'split';
}

function resolveWindowSize(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return WINDOW_SIZE_DEFAULT;
  }
  return Math.min(WINDOW_SIZE_MAX, Math.max(WINDOW_SIZE_MIN, value));
}

/** Кривая форма: геометрия считается ядром L/A/C, а не полигонами. */
function isCurvePrimitive(primitive: SceneShapePrimitive): boolean {
  return (
    primitive.kind === 'ellipse' ||
    primitive.kind === 'arc' ||
    primitive.kind === 'path'
  );
}

/**
 * Замкнутая фигура: rect, эллипс, polygon (≥3 точек), closed `arc` или
 * `path` с хотя бы одним замкнутым контуром. Полилиния и открытая кривая —
 * не фигура (они режутся только как стена).
 */
function isClosedFigure(primitive: SceneShapePrimitive): boolean {
  if (primitive.kind === 'rect' || primitive.kind === 'ellipse') return true;
  if (primitive.kind === 'polygon') return primitive.points.length >= 3;
  if (primitive.kind === 'arc') return primitive.closed;
  if (primitive.kind === 'path') {
    return primitive.contours.some(
      (contour) => contour.closed && contour.segments.length > 0,
    );
  }
  return false;
}

/** Замкнутая area-стена: нож обрабатывает её как заливку, а не контур. */
function isAreaWall(primitive: SceneShapePrimitive): boolean {
  return resolveWallMode(primitive) === 'area';
}

/**
 * Заливка для «Окна»: замкнутая фигура с ролью не `wall`/`door`. Стены и
 * двери в этом режиме обрабатываются как контуры, а не как области.
 */
function isWindowFill(primitive: SceneShapePrimitive): boolean {
  if (primitive.role === 'wall' || primitive.role === 'door') return false;
  return isClosedFigure(primitive);
}

// ─── Старые заливки (rect/polygon): привязка к 0.5 ──────────────────────────

function polygonToPart(
  polygon: Polygon,
  cols: number,
  rows: number,
): CutPart | null {
  const outer = polygon[0];
  if (!outer) return null;
  const points = simplify(ringToPoints(outer, cols, rows), RING_POINT_LIMIT);
  if (points.length < 3) return null;
  const holes = polygon
    .slice(1)
    .map((ring) => simplify(ringToPoints(ring, cols, rows), RING_POINT_LIMIT))
    .filter((ring) => ring.length >= 3);
  const area = polygonArea(points);
  if (area <= AREA_EPSILON) return null;
  return { points, holes, area };
}

/**
 * Полуплоскость по одну сторону прямой a→b: `side: 1` — положительная
 * (куда смотрит нормаль (−dy, dx)), `side: -1` — отрицательная.
 */
function halfPlane(
  a: ScenePoint,
  b: ScenePoint,
  side: 1 | -1,
  reach: number,
): Polygon {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy * side;
  const ny = ux * side;
  const start = { x: a.x - ux * reach, y: a.y - uy * reach };
  const end = { x: a.x + ux * reach, y: a.y + uy * reach };
  return [
    [
      [start.x + nx * reach, start.y + ny * reach],
      [end.x + nx * reach, end.y + ny * reach],
      [end.x, end.y],
      [start.x, start.y],
    ],
  ];
}

function lineCrossesOuter(
  ring: ScenePoint[],
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let positive = false;
  let negative = false;
  for (const point of ring) {
    const side = dx * (point.y - a.y) - dy * (point.x - a.x);
    if (side > 1e-9) positive = true;
    else if (side < -1e-9) negative = true;
    if (positive && negative) return true;
  }
  return false;
}

/**
 * Старая замкнутая заливка (rect/polygon) на две полуплоскости
 * `polygon-clipping`. Прямая, не задевающая фигуру (касание/вдоль ребра),
 * разрезом не считается.
 */
function cutClosedPrimitive(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
  cols: number,
  rows: number,
): CutPart[] | null {
  const polygon = primitivePolygon(primitive);
  if (!polygon) return null;
  const outer = outerPoints(polygon);
  if (outer.length < 3) return null;
  if (!lineCrossesOuter(outer, a, b)) return null;
  const reach =
    Math.max(
      cols,
      rows,
      Math.abs(a.x),
      Math.abs(a.y),
      Math.abs(b.x),
      Math.abs(b.y),
    ) *
      4 +
    100;
  const positive = clipping.intersection(polygon, halfPlane(a, b, 1, reach));
  const negative = clipping.intersection(polygon, halfPlane(a, b, -1, reach));
  const parts: CutPart[] = [];
  for (const piece of [...positive, ...negative]) {
    const part = polygonToPart(piece, cols, rows);
    if (part) parts.push(part);
  }
  return parts.length === 0 ? null : parts;
}

function partToPolygon(
  part: CutPart,
  source: SceneShapePrimitive,
  label: string | undefined,
): SceneShapePrimitive {
  return {
    id: newScenePrimitiveId(),
    kind: 'polygon',
    role: source.role,
    opacity: source.opacity,
    ...(label === undefined ? {} : { label }),
    ...(source.dash === undefined ? {} : { dash: source.dash }),
    ...(source.dashSpacing === undefined
      ? {}
      : { dashSpacing: source.dashSpacing }),
    ...(source.groupId === undefined ? {} : { groupId: source.groupId }),
    points: part.points,
    ...(part.holes.length === 0 ? {} : { holes: part.holes }),
  };
}

/** Ошибка геометрии старой фигуры не должна ронять весь разрез. */
function safeCut(cut: () => ScenePrimitive[] | null): ScenePrimitive[] | null {
  try {
    return cut();
  } catch {
    return null;
  }
}

/**
 * Можно ли резать примитив этим режимом ножа.
 * `split` — любая замкнутая фигура (включая closed `arc`/`path`) или любая
 * стена (замкнутая/открытая); `window` — любая стена или заливка
 * (замкнутая фигура с ролью не `wall`/`door`). Метки и открытые не-стены не
 * режутся.
 */
export function isKnifeEligible(
  primitive: ScenePrimitive,
  mode: KnifeMode = 'split',
): boolean {
  if (primitive.kind === 'label') return false;
  if (mode === 'window') {
    return isWallPrimitive(primitive) || isWindowFill(primitive);
  }
  return isWallPrimitive(primitive) || isClosedFigure(primitive);
}

// ─── Диспетчер: один примитив → части или null ──────────────────────────────

function cutPrimitive(
  primitive: SceneShapePrimitive,
  mode: KnifeMode,
  a: ScenePoint,
  b: ScenePoint,
  windowSize: number,
  scene: SceneRecord,
): ScenePrimitive[] | null {
  // Матричный операнд режется как его мировой identity `path`; без матрицы
  // `source` — тот же объект, и ветки v7 работают по локальным полям как
  // раньше.
  const source = worldKnifeOperand(primitive);
  const transformed = source !== primitive;
  const wall = source.role === 'wall';
  const areaWall = wall && resolveWallMode(source) === 'area';
  if (mode === 'window') {
    if (wall && !areaWall) {
      if (isCurvePrimitive(source)) {
        return windowCurveWallPrimitive(source, a, b, windowSize, scene.grid);
      }
      return safeCut(() =>
        windowWallPrimitive(source, a, b, windowSize, scene.grid),
      );
    }
    if (!areaWall && !isWindowFill(source)) return null;
    // Мировая заливка (в том числе с C) вычитается точным ядром: мир уже
    // identity-`path`, поэтому C/A сохраняются, а не уплотняются как у v7.
    if (transformed) {
      return windowWorldFillPrimitive(source, a, b, windowSize, scene.grid);
    }
    return windowFillPrimitive(source, a, b, windowSize, scene.grid);
  }
  if (wall && !areaWall) {
    if (isCurvePrimitive(source)) {
      return splitCurveWallPrimitive(source, a, b, scene.grid);
    }
    return safeCut(() => splitWallPrimitive(source, a, b, scene.grid));
  }
  if (isCurvePrimitive(source)) {
    if (source.kind === 'arc' && !source.closed) return null;
    if (source.kind === 'path' && !isClosedFigure(source)) return null;
    return splitFillPrimitive(source, a, b, scene.grid);
  }
  if (!isClosedPrimitive(source)) return null;
  let parts: CutPart[] | null = null;
  try {
    parts = cutClosedPrimitive(source, a, b, scene.grid.cols, scene.grid.rows);
  } catch {
    parts = null;
  }
  if (!parts || parts.length === 0) return null;
  // Подпись — только у большей части; при равной площади — у первой.
  let labelIndex = 0;
  for (let index = 1; index < parts.length; index += 1) {
    if (parts[index].area > parts[labelIndex].area) labelIndex = index;
  }
  return parts.map((part, index) =>
    partToPolygon(
      part,
      source,
      index === labelIndex ? source.label : undefined,
    ),
  );
}

function geometryFailure(scene: SceneRecord): SplitClosedPrimitivesResult {
  return { scene, createdIds: [], cutIds: [], failure: 'geometry' };
}

/**
 * Разрезать выбранные примитивы по линии `a`–`b`.
 *
 * Двухфазно: сначала считаются все части; если геометрия любой кривой
 * фигуры дала сбой, возвращается `failure: 'geometry'` и сцена не меняется
 * (никаких частичных разрезов). Части встают на место оригинала; стиль и
 * группа наследуются, подпись — у большей/самой длинной части. `null` —
 * ничего не разрезано (в том числе вырожденный отрезок/пустые ids).
 */
export function splitClosedPrimitivesByLine(
  scene: SceneRecord,
  ids: string[],
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): SplitClosedPrimitivesResult | null {
  if (ids.length === 0) return null;
  if (!validKnifeSegment(a, b)) return null;
  const mode = resolveMode(options);
  const windowSize = resolveWindowSize(options.windowSize);
  const wanted = new Set(ids);
  const replacements = new Map<string, ScenePrimitive[]>();
  let cutMatrix = false;
  for (const primitive of scene.primitives) {
    if (!wanted.has(primitive.id) || primitive.kind === 'label') continue;
    let created: ScenePrimitive[] | null = null;
    try {
      created = cutPrimitive(primitive, mode, a, b, windowSize, scene);
    } catch {
      // Сбой ядра/вырожденный случай: отменяем операцию целиком.
      return geometryFailure(scene);
    }
    if (created && created.length > 0) {
      if (resolveWallMode(primitive) === 'area') {
        created = created.map((item) =>
          item.kind === 'label'
            ? item
            : normalizeWallMode({ ...item, wallMode: 'area' as const }),
        );
      }
      replacements.set(primitive.id, created);
      if (activeSceneMatrix(primitive)) cutMatrix = true;
    }
  }
  if (replacements.size === 0) return null;
  const cutIds: string[] = [];
  const createdIds: string[] = [];
  const primitives: ScenePrimitive[] = [];
  for (const primitive of scene.primitives) {
    const created = replacements.get(primitive.id);
    if (!created) {
      primitives.push(primitive);
      continue;
    }
    cutIds.push(primitive.id);
    createdIds.push(...created.map((item) => item.id));
    primitives.push(...created);
  }
  const nextScene = pruneSingletonGroups({ ...scene, primitives });
  // Мировой результат обязан проходить strict v8 и мировые границы: если
  // часть (например, полный эллипс A или контроль C) не влезает в сетку,
  // отменяем операцию целиком, а не оставляем полурезультат.
  if (cutMatrix && !worldKnifeResultValid(scene, nextScene)) {
    return geometryFailure(scene);
  }
  return {
    scene: nextScene,
    createdIds,
    cutIds,
  };
}

function wallCrossedSafely(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  try {
    return wallCrossedBySegment(worldKnifeOperand(primitive), a, b);
  } catch {
    return false;
  }
}

function fillCrossedSafely(
  primitive: SceneShapePrimitive,
  a: ScenePoint,
  b: ScenePoint,
): boolean {
  try {
    return fillCrossedBySegment(worldKnifeOperand(primitive), a, b);
  } catch {
    return false;
  }
}

/**
 * Примитивы, которые нож заденет отрезком `a`–`b`, если ничего не выделено.
 * `split`: замкнутые фигуры (старые — по внешнему контуру, `arc`/`path` —
 * по контурам ядра) плюс стены; открытые стены — по пересечению контура.
 * `window`: стены по пересечению контура и заливки (замкнутые фигуры с
 * ролью не `wall`/`door`) — если отрезок пересекает область/контур или
 * лежит внутри. Порядок — как в сцене, без дублей.
 */
export function knifePrimitiveIdsCrossedBySegment(
  scene: SceneRecord,
  a: ScenePoint,
  b: ScenePoint,
  options: KnifeOptions = {},
): string[] {
  if (!validKnifeSegment(a, b)) return [];
  const mode = resolveMode(options);
  const ids: string[] = [];
  if (mode === 'window') {
    for (const primitive of scene.primitives) {
      if (primitive.kind === 'label') continue;
      if (isWallPrimitive(primitive)) {
        if (resolveWallMode(primitive) === 'area') {
          if (fillCrossedSafely(primitive, a, b)) ids.push(primitive.id);
        } else if (wallCrossedSafely(primitive, a, b)) {
          ids.push(primitive.id);
        }
        continue;
      }
      if (isWindowFill(primitive) && fillCrossedSafely(primitive, a, b)) {
        ids.push(primitive.id);
      }
    }
    return ids;
  }
  // Замкнутые (включая замкнутые стены) ищутся правилом замкнутых фигур:
  // конец отрезка внутри контура тоже повод разрезать бесконечной прямой.
  const closedCrossed = new Set(
    closedPrimitiveIdsCrossedBySegment(scene, a, b),
  );
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') continue;
    if (closedCrossed.has(primitive.id)) {
      ids.push(primitive.id);
      continue;
    }
    if (!isWallPrimitive(primitive)) continue;
    if (wallCrossedSafely(primitive, a, b)) ids.push(primitive.id);
  }
  return ids;
}
