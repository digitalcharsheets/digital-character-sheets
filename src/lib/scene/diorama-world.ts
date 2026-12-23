import { dioramaCurveContours, dioramaWorldContours } from './diorama-curves';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from './model';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderModel } from './render-model';
import {
  countWallEllipses,
  DIORAMA_LOD,
  ellipseStepsForProfile,
  wallEllipseStepCap,
} from './scene-lod';
import { wallDashArray, wallWidthCells } from './surface-style';

/**
 * ─── LANDMARK: DIORAMA WORLD ──────────────────────────────────────────────
 * Мировой слой диорамы: контуры и сэмплы фигур в мировых клетках, изометрия
 * и экструзия стен. Матрица примитива входит в контур до сэмплирования,
 * поэтому стены, пол и сэмплы дуг строятся по одному мировому образу;
 * изометрия линейна, и проекция применяется уже к мировым точкам.
 *
 * Толщина стены (`width` или 0.24, см. `wallWidthCells`) и `WALL_HEIGHT` — в
 * мировых клетках и матрицей не масштабируются: растянутая фигура остаётся
 * стеной той же толщины и высоты. `dash: true` даёт пунктир по видимым
 * кромкам граней (`DioramaWallDash`), шаг — тот же, что у плоской стены;
 * без `dash` объекты стен и их разметка прежние. Старые фигуры без матрицы
 * сохраняют прежние обходы (точки `polygon`/`polyline`), но число сегментов
 * эллипса теперь адаптивное: `ellipseStepsForProfile` считает его от
 * экранного радиуса и допуска силуэта 0.35 px (`scene-lod.ts`). Пол и стена
 * делят одну оценку, у стены свой потолок (каждый шаг — призма и куб) и
 * общий потолок на сцену (`wallEllipseStepCap`).
 */
export const DIORAMA_CELL_PX = SCENE_CELL_PX;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
/** Высота стен в v1 — одна клетка (D15). */
const WALL_HEIGHT = 1;
/**
 * Толщина штриха пунктирной стены в пикселях viewBox. Кромка тоньше призмы
 * (0.24 клетки = 9.6 px): широкая обводка съела бы верхнюю грань; шаг
 * пунктира при этом считается от толщины стены, как у плоской обводки.
 */
export const DIORAMA_WALL_DASH_STROKE = DIORAMA_CELL_PX * 0.1;

export interface DioramaPoint {
  x: number;
  y: number;
}

/**
 * Мировая клетка → экран диорамы. Ось X уходит вправо-вниз, Y — влево-вниз;
 * `z` поднимает точку вверх. Начало координат — угол (0,0) сетки, поэтому
 * bounds считаются по спроецированным углам, а не по размеру сетки.
 */
export function isoProject(x: number, y: number, z = 0): DioramaPoint {
  return {
    x: (x - y) * COS30 * DIORAMA_CELL_PX,
    y: (x + y) * SIN30 * DIORAMA_CELL_PX - z * DIORAMA_CELL_PX,
  };
}

export function projectCell(point: ScenePoint, z = 0): DioramaPoint {
  return isoProject(point.x, point.y, z);
}

function ellipseContour(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps: number,
): ScenePoint[] {
  const points: ScenePoint[] = [];
  for (let index = 0; index < steps; index += 1) {
    const angle = (Math.PI * 2 * index) / steps;
    points.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
  }
  return points;
}

/**
 * Мировые точки фигуры без матрицы в порядке обхода; у `label` их нет.
 * Кривые v7 идут по сэмплам ядра: изометрия линейна, но экструзия строит
 * призмы по рёбрам контура, а не по контрольным точкам.
 */
function localShapeContour(
  primitive: SceneShapePrimitive,
  ellipseMaxSteps?: number,
): ScenePoint[] {
  switch (primitive.kind) {
    case 'rect':
      return [
        { x: primitive.x, y: primitive.y },
        { x: primitive.x + primitive.w, y: primitive.y },
        { x: primitive.x + primitive.w, y: primitive.y + primitive.h },
        { x: primitive.x, y: primitive.y + primitive.h },
      ];
    case 'ellipse':
      return ellipseContour(
        primitive.cx,
        primitive.cy,
        primitive.rx,
        primitive.ry,
        ellipseStepsForProfile(primitive.rx, primitive.ry, {
          profile: DIORAMA_LOD,
          wall: primitive.role === 'wall',
          ...(ellipseMaxSteps === undefined
            ? {}
            : { maxSteps: ellipseMaxSteps }),
        }),
      );
    case 'polygon':
    case 'polyline':
      return primitive.points;
    case 'arc':
    case 'path':
      return (dioramaCurveContours(primitive) ?? []).flatMap(
        (contour) => contour.points,
      );
  }
}

/** Точки пола/зоны в порядке обхода; для `label` — пусто. */
export function dioramaPrimitivePoints(
  primitive: ScenePrimitive,
): DioramaPoint[] {
  if (primitive.kind === 'label') return [];
  const world = dioramaWorldContours(primitive);
  if (world) {
    return world.flatMap((contour) =>
      contour.points.map((point) => projectCell(point)),
    );
  }
  return localShapeContour(primitive).map((point) => projectCell(point));
}

/** Контур диорамы в экранных координатах: точки и замкнутость. */
export interface DioramaContour {
  points: DioramaPoint[];
  closed: boolean;
}

/**
 * Контуры фигуры в проекции: замкнутые — заливка/дырки (evenodd) или стены,
 * открытые — линии. При матрице сэмплы берутся из мировых контуров
 * (`toWorldContours` + уплотнение), без матрицы — прежние обходы: rect/
 * ellipse — кольцо, polygon — кольцо и дырки, polyline — ломаная.
 */
export function dioramaPrimitiveContours(
  primitive: ScenePrimitive,
): DioramaContour[] {
  if (primitive.kind === 'label') return [];
  const world = dioramaWorldContours(primitive);
  if (world) {
    return world.map((contour) => ({
      points: contour.points.map((point) => projectCell(point)),
      closed: contour.closed,
    }));
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return (dioramaCurveContours(primitive) ?? []).map((contour) => ({
      points: contour.points.map((point) => projectCell(point)),
      closed: contour.closed,
    }));
  }
  if (primitive.kind === 'polygon') {
    const rings = [primitive.points, ...(primitive.holes ?? [])];
    return rings.map((points) => ({
      points: points.map((point) => projectCell(point)),
      closed: true,
    }));
  }
  return [
    {
      points: localShapeContour(primitive).map((point) => projectCell(point)),
      closed: primitive.kind !== 'polyline',
    },
  ];
}

/** Видимая грань стены: верх и две обращённые к камере боковины. */
export type DioramaWallFaceKind = 'top' | 'side-x' | 'side-y';

export interface DioramaWallFace {
  kind: DioramaWallFaceKind;
  points: DioramaPoint[];
}

/** Видимая кромка стены в экранных координатах: отрезок для пунктира. */
export interface DioramaWallDashEdge {
  from: DioramaPoint;
  to: DioramaPoint;
}

/**
 * Пунктир стены. `edges` — только рёбра обращённых к камере граней без
 * повторов общих кромок top/боковин; `dashArray` — шаг в единицах viewBox,
 * посчитанный от толщины стены (`width`) и `dashSpacing`.
 */
export interface DioramaWallDash {
  edges: DioramaWallDashEdge[];
  strokeWidth: number;
  dashArray: string;
}

/** Мировые координаты и нормаль стены для порядка «перед/за токеном». */
export interface DioramaWallOccluder {
  x: number;
  y: number;
  /** Нормаль, обращённая к камере (+x/+y); у кубов/стыков не задана. */
  nx?: number;
  ny?: number;
  /** Полуширина стены в клетках (для токенов, стоящих на стене). */
  halfWidth: number;
}

export interface DioramaWallObject {
  kind: 'wall';
  id: string;
  depth: number;
  opacity: number;
  faces: DioramaWallFace[];
  /** Только у стены с `dash: true`; без `dash` поле отсутствует. */
  dash?: DioramaWallDash;
  /** Мировой центр/нормаль стены — для корректного порядка с токенами. */
  occluder: DioramaWallOccluder;
}

interface WallBox {
  id: string;
  corners: ScenePoint[];
  depth: number;
  opacity: number;
  /** Толщина стены в клетках: от неё считается шаг пунктира. */
  width: number;
  dash: boolean;
  dashSpacing?: number;
}

interface WallCube {
  x: number;
  y: number;
  width: number;
  opacity: number;
  dash: boolean;
  dashSpacing?: number;
}

function addWallCube(
  cubes: Map<string, WallCube>,
  x: number,
  y: number,
  width: number,
  opacity: number,
  dash: boolean,
  dashSpacing: number | undefined,
): void {
  const key = `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;
  const existing = cubes.get(key);
  if (existing) {
    existing.opacity = Math.max(existing.opacity, opacity);
    existing.width = Math.max(existing.width, width);
    if (dash && !existing.dash) {
      existing.dash = true;
      existing.dashSpacing = dashSpacing;
    }
    return;
  }
  cubes.set(key, {
    x,
    y,
    width,
    opacity,
    dash,
    ...(dashSpacing === undefined ? {} : { dashSpacing }),
  });
}

/**
 * Предельный поворот между соседними рёбрами кривой, при котором вершина
 * получает miter-стык. Круче (≥60°: стык дуги с хордой, острый угол `path`,
 * многоугольник) — резкий угол, там остаётся прежний куб.
 */
const CURVE_JOIN_MAX_TURN = Math.PI / 3;

interface WallJoin {
  key: string;
  corners: ScenePoint[];
  x: number;
  y: number;
  width: number;
  opacity: number;
  dash: boolean;
  dashSpacing?: number;
}

/**
 * Кривая ли стена: эллипс и дуга сэмплируются всегда, `path` — если в
 * контурах есть `C`/`A`. Прямые контуры (`rect`, `polygon`, `polyline`,
 * `path` из одних `L`, CSG из многоугольников) сохраняют прежние осевые кубы
 * в вершинах, поэтому их разметка и эталоны не меняются.
 */
function isCurvedWall(primitive: SceneShapePrimitive): boolean {
  if (primitive.kind === 'ellipse' || primitive.kind === 'arc') return true;
  if (primitive.kind !== 'path') return false;
  return primitive.contours.some((contour) =>
    contour.segments.some((segment) => segment.type !== 'L'),
  );
}

/**
 * Заполнение внешнего клина в вершине кривой (miter join). Прямоугольники
 * соседних рёбер на выпуклой стороне поворота не сходятся: между их торцами
 * остаётся клин, который осевой куб `width×width` закрывал только на прямых
 * углах, а на кривой его выступы давали «пилу» по контуру. Miter повторяет
 * смещение контура на половину толщины: `M = V + (h/cos(θ/2))·b_out`, где
 * `b_out` — биссектриса внешней стороны поворота.
 *
 * `null` — прямой участок, резкий угол (≥60°) или вырожденные рёбра: там
 * остаётся прежний куб.
 */
function wallJoinPolygon(
  prev: ScenePoint,
  vertex: ScenePoint,
  next: ScenePoint,
  halfWidth: number,
): ScenePoint[] | null {
  const ax = vertex.x - prev.x;
  const ay = vertex.y - prev.y;
  const bx = next.x - vertex.x;
  const by = next.y - vertex.y;
  const al = Math.hypot(ax, ay);
  const bl = Math.hypot(bx, by);
  if (al === 0 || bl === 0) return null;
  const u1x = ax / al;
  const u1y = ay / al;
  const u2x = bx / bl;
  const u2y = by / bl;
  const cross = u1x * u2y - u1y * u2x;
  const dot = u1x * u2x + u1y * u2y;
  const turn = Math.atan2(Math.abs(cross), dot);
  if (turn < 1e-4 || turn >= CURVE_JOIN_MAX_TURN) return null;
  // Внешняя сторона поворота противоположна внутренней: при левом повороте
  // (cross > 0) это правые нормали рёбер, при правом — левые.
  const side = cross > 0 ? -1 : 1;
  const n1x = side * -u1y;
  const n1y = side * u1x;
  const n2x = side * -u2y;
  const n2y = side * u2x;
  const aOut = { x: vertex.x + halfWidth * n1x, y: vertex.y + halfWidth * n1y };
  const bOut = { x: vertex.x + halfWidth * n2x, y: vertex.y + halfWidth * n2y };
  const bisectorX = n1x + n2x;
  const bisectorY = n1y + n2y;
  const bisectorLength = Math.hypot(bisectorX, bisectorY);
  if (bisectorLength === 0) return null;
  const cosHalf = Math.sqrt((1 + dot) / 2);
  if (cosHalf <= 0) return null;
  const miter = halfWidth / cosHalf;
  const miterPoint = {
    x: vertex.x + (miter * bisectorX) / bisectorLength,
    y: vertex.y + (miter * bisectorY) / bisectorLength,
  };
  return [vertex, aOut, miterPoint, bOut];
}

function addWallJoin(
  joins: WallJoin[],
  vertex: ScenePoint,
  corners: ScenePoint[],
  width: number,
  opacity: number,
  dash: boolean,
  dashSpacing: number | undefined,
): void {
  joins.push({
    key: `${Math.round(vertex.x * 1000)}:${Math.round(vertex.y * 1000)}`,
    corners,
    x: vertex.x,
    y: vertex.y,
    width,
    opacity,
    dash,
    ...(dashSpacing === undefined ? {} : { dashSpacing }),
  });
}

interface WallContour {
  points: ScenePoint[];
  /** Замкнутый контур: последнее ребро возвращается в первую точку. */
  closed: boolean;
  /** Префикс id рёбер: `s` у первого контура, `h<N>s` у дырки полигона, `c<N>s` у прочих контуров `path`. */
  segmentPrefix: string;
}

/** Префикс рёбер мирового контура: тот же, что у локального обхода. */
function wallSegmentPrefix(
  primitive: SceneShapePrimitive,
  index: number,
): string {
  if (index === 0) return 's';
  if (primitive.kind === 'polygon') return `h${index - 1}s`;
  return `c${index}s`;
}

/**
 * Контуры стены. У `polyline` и открытых контуров `arc`/`path` — открытая
 * ломаная; у `rect`/`ellipse`/`polygon`/замкнутых контуров — замкнутый обход
 * по рёбрам. Дырки полигона и дополнительные контуры `path` тоже обходятся:
 * стена идёт по всем границам фигуры, а не только по внешней, иначе
 * «Вычесть» оставлял бы внутреннюю границу без стены. При матрице контуры
 * мировые: призма строится по образу ребра, толщина остаётся прежней.
 */
function wallContours(
  primitive: SceneShapePrimitive,
  options: { ellipseMaxSteps?: number } = {},
): WallContour[] {
  const world = dioramaWorldContours(primitive);
  if (world) {
    return world.map((contour, index) => ({
      points: contour.points,
      closed: contour.closed,
      segmentPrefix: wallSegmentPrefix(primitive, index),
    }));
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    // `s` у первого контура — как у остальных фигур; дальше `c<N>s`, чтобы
    // id рёбер дырок/частей/открытых ломаных не сталкивались.
    return (dioramaCurveContours(primitive) ?? []).map((contour, index) => ({
      points: contour.points,
      closed: contour.closed,
      segmentPrefix: index === 0 ? 's' : `c${index}s`,
    }));
  }
  if (primitive.kind === 'polyline') {
    return [{ points: primitive.points, closed: false, segmentPrefix: 's' }];
  }
  if (primitive.kind === 'polygon') {
    return [
      { points: primitive.points, closed: true, segmentPrefix: 's' },
      ...(primitive.holes ?? []).map((hole, index) => ({
        points: hole,
        closed: true,
        segmentPrefix: `h${index}s`,
      })),
    ];
  }
  return [
    {
      points: localShapeContour(primitive, options.ellipseMaxSteps),
      closed: true,
      segmentPrefix: 's',
    },
  ];
}

/** Контуры стены в мировых клетках и её толщина — для обхода токенами. */
export interface WallObstacleGeometry {
  width: number;
  contours: Array<{ points: ScenePoint[]; closed: boolean }>;
}

/**
 * Геометрия стены для расстановки токенов: те же мировые контуры, что у
 * диорамы (матрица, кривые, эллипсы, дырки), и толщина `wallWidthCells`.
 * Число шагов эллипса ограничено: для зазора достаточно грубой аппроксимации,
 * а точные призмы рисует `wallBoxes`.
 */
export function wallObstacleGeometry(
  primitive: SceneShapePrimitive,
  options: { ellipseMaxSteps?: number } = {},
): WallObstacleGeometry {
  return {
    width: wallWidthCells(primitive),
    contours: wallContours(primitive, {
      ellipseMaxSteps: options.ellipseMaxSteps ?? 32,
    }).map((contour) => ({
      points: contour.points,
      closed: contour.closed,
    })),
  };
}

/**
 * Коробки стен: по призме на ребро контура плюс вершинная призма. У прямых
 * контуров это прежний осевой куб `width×width` (стыки, торцы и углы);
 * у гладких вершин кривых (эллипс, дуга, `path` с `C`/`A`) — miter-клинья
 * `wallJoinPolygon`: куб на кривой не попадает в стык и выступает по
 * диагоналям, давая «пилу» по контуру при большой толщине. Резкие углы
 * (стык дуги с хордой) и концы открытых контуров остаются кубами. Высота
 * одна — `WALL_HEIGHT`; толщина — `width` любой фигуры v11 (rect, ellipse,
 * polygon, polyline, открытая и замкнутая arc, path) или 0.24
 * (`wallWidthCells`). `dash: true` переносится на призмы и вершинные
 * объекты: пунктир строится по их видимым кромкам в `dioramaWallObjects`.
 */
function wallBoxes(scene: SceneRenderModel): WallBox[] {
  const boxes: WallBox[] = [];
  const cubes = new Map<string, WallCube>();
  const joins: WallJoin[] = [];
  // Общий потолок шагов стен-эллипсов на сцену: от числа таких фигур, а не от
  // порядка вызовов, поэтому `dioramaObjects` и bounds считают одинаково.
  const ellipseMaxSteps = wallEllipseStepCap(
    countWallEllipses(scene.primitives),
  );
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label' || primitive.role !== 'wall') continue;
    const width = wallWidthCells(primitive);
    const opacity = primitive.opacity ?? 1;
    // `dashSpacing` действует только вместе с `dash`; иначе стена сплошная.
    const dash = primitive.dash === true;
    const dashSpacing = dash ? primitive.dashSpacing : undefined;
    const curved = isCurvedWall(primitive);
    const halfWidth = width / 2;
    for (const contour of wallContours(primitive, { ellipseMaxSteps })) {
      const { points, closed, segmentPrefix } = contour;
      for (let index = 0; index < points.length; index += 1) {
        const point = points[index];
        // У открытого контура крайние вершины без соседа — торец, он остаётся
        // кубом; у замкнутого соседи замыкаются по кругу.
        const prev = closed
          ? points[(index - 1 + points.length) % points.length]
          : points[index - 1];
        const next = closed
          ? points[(index + 1) % points.length]
          : points[index + 1];
        const join =
          curved && prev !== undefined && next !== undefined
            ? wallJoinPolygon(prev, point, next, halfWidth)
            : null;
        if (join) {
          addWallJoin(joins, point, join, width, opacity, dash, dashSpacing);
        } else {
          addWallCube(
            cubes,
            point.x,
            point.y,
            width,
            opacity,
            dash,
            dashSpacing,
          );
        }
      }
      const edges = closed ? points.length : points.length - 1;
      for (let index = 0; index < edges; index += 1) {
        const a = points[index];
        const b = points[(index + 1) % points.length];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const ux = dx / length;
        const uy = dy / length;
        const vx = -uy;
        const vy = ux;
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const halfLength = length / 2;
        boxes.push({
          id: `${primitive.id}:${segmentPrefix}${index}`,
          corners: [
            {
              x: cx - ux * halfLength - vx * halfWidth,
              y: cy - uy * halfLength - vy * halfWidth,
            },
            {
              x: cx + ux * halfLength - vx * halfWidth,
              y: cy + uy * halfLength - vy * halfWidth,
            },
            {
              x: cx + ux * halfLength + vx * halfWidth,
              y: cy + uy * halfLength + vy * halfWidth,
            },
            {
              x: cx - ux * halfLength + vx * halfWidth,
              y: cy - uy * halfLength + vy * halfWidth,
            },
          ],
          depth: cx + cy,
          opacity,
          width,
          dash,
          ...(dashSpacing === undefined ? {} : { dashSpacing }),
        });
      }
    }
  }
  for (const [key, cube] of cubes) {
    const half = cube.width / 2;
    boxes.push({
      id: `cube:${key}`,
      corners: [
        { x: cube.x - half, y: cube.y - half },
        { x: cube.x + half, y: cube.y - half },
        { x: cube.x + half, y: cube.y + half },
        { x: cube.x - half, y: cube.y + half },
      ],
      depth: cube.x + cube.y,
      opacity: cube.opacity,
      width: cube.width,
      dash: cube.dash,
      ...(cube.dashSpacing === undefined
        ? {}
        : { dashSpacing: cube.dashSpacing }),
    });
  }
  // Miter-клинья кривых: отдельный префикс `join:<вершина>`, чтобы в
  // разметке и тестах их не путать с осевыми кубами прямых стен.
  const usedIds = new Set(boxes.map((box) => box.id));
  for (const join of joins) {
    let id = `join:${join.key}`;
    for (let suffix = 1; usedIds.has(id); suffix += 1) {
      id = `join:${join.key}:j${suffix}`;
    }
    usedIds.add(id);
    boxes.push({
      id,
      corners: join.corners,
      depth: join.x + join.y,
      opacity: join.opacity,
      width: join.width,
      dash: join.dash,
      ...(join.dashSpacing === undefined
        ? {}
        : { dashSpacing: join.dashSpacing }),
    });
  }
  return boxes;
}

function wallFaces(corners: ScenePoint[]): DioramaWallFace[] {
  const center = {
    x: corners.reduce((sum, corner) => sum + corner.x, 0) / corners.length,
    y: corners.reduce((sum, corner) => sum + corner.y, 0) / corners.length,
  };
  const faces: DioramaWallFace[] = [];
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index];
    const b = corners[(index + 1) % corners.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const length = Math.hypot(ex, ey) || 1;
    let nx = -ey / length;
    let ny = ex / length;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    if (nx * (mx - center.x) + ny * (my - center.y) < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Камера смотрит на +x/+y: обращённые от неё грани не рисуем.
    if (nx + ny <= 0.0001) continue;
    faces.push({
      kind: nx > ny ? 'side-x' : 'side-y',
      points: [
        isoProject(a.x, a.y, 0),
        isoProject(b.x, b.y, 0),
        isoProject(b.x, b.y, WALL_HEIGHT),
        isoProject(a.x, a.y, WALL_HEIGHT),
      ],
    });
  }
  faces.push({
    kind: 'top',
    points: corners.map((corner) =>
      isoProject(corner.x, corner.y, WALL_HEIGHT),
    ),
  });
  return faces;
}

function roundPoint(point: DioramaPoint): DioramaPoint {
  return {
    x: Math.round(point.x * 100) / 100,
    y: Math.round(point.y * 100) / 100,
  };
}

/**
 * Кромка в каноническом направлении (сверху вниз, затем слева направо):
 * общее ребро top и боковины приходит из разных граней в разном порядке и
 * должно дать один ключ и одну фазу пунктира. `null` — вырожденное ребро.
 */
function normalizeEdge(
  a: DioramaPoint,
  b: DioramaPoint,
): { key: string; edge: DioramaWallDashEdge } | null {
  const first = roundPoint(a);
  const second = roundPoint(b);
  if (first.x === second.x && first.y === second.y) return null;
  const swap =
    first.y > second.y || (first.y === second.y && first.x > second.x);
  const from = swap ? second : first;
  const to = swap ? first : second;
  return {
    key: `${from.x}:${from.y}/${to.x}:${to.y}`,
    edge: { from, to },
  };
}

/**
 * Видимые кромки пунктирной стены: рёбра только обращённых к камере граней
 * (`wallFaces`) без повторов общих рёбер top/боковин. Так пунктир ложится на
 * верх, вертикали и нижние рёбра передних граней, а скрытые стороны в него
 * не попадают.
 */
function wallDashEdges(
  faces: readonly DioramaWallFace[],
): DioramaWallDashEdge[] {
  const edges: DioramaWallDashEdge[] = [];
  const seen = new Set<string>();
  for (const face of faces) {
    for (let index = 0; index < face.points.length; index += 1) {
      const normalized = normalizeEdge(
        face.points[index],
        face.points[(index + 1) % face.points.length],
      );
      if (normalized === null || seen.has(normalized.key)) continue;
      seen.add(normalized.key);
      edges.push(normalized.edge);
    }
  }
  return edges;
}

/**
 * Пунктир стены: шаг — `width` × `dashSpacing`, как у плоской обводки.
 * Объект без `dash` пунктира не получает, поэтому сплошные стены сохраняют
 * прежнюю разметку байт-в-байт.
 */
function wallDash(
  box: WallBox,
  faces: readonly DioramaWallFace[],
): DioramaWallDash {
  // Толщину округляем до сотых, как flat (`surfaceStyle`): иначе на дробных
  // `width` шаг пунктира разошёлся бы на округлении.
  const strokeWidth = Math.round(DIORAMA_CELL_PX * box.width * 100) / 100;
  return {
    edges: wallDashEdges(faces),
    strokeWidth: Math.round(DIORAMA_WALL_DASH_STROKE * 100) / 100,
    dashArray: wallDashArray(strokeWidth, box.dashSpacing),
  };
}

/**
 * Стены диорамы в порядке обхода сцены: призмы рёбер и кубы вершин.
 * `dioramaObjects` добавляет к ним токены и сортирует по глубине.
 * Трансформированные `wall`-фигуры дают грани по мировым рёбрам, поэтому
 * перекрытия и аура считаются по тем же видимым граням без отдельной ветки.
 * У стены с `dash: true` объект несёт `dash` — кромки тех же видимых граней.
 */
/**
 * Мировой центр и нормаль стены: у сегмента — перпендикуляр к его оси,
 * обращённый к камере (+x/+y); у кубов и стыков нормали нет, для них порядок
 * с токеном решается по глубине. Токен, стоящий на полосе стены (в пределах
 * её полуширины), считается «за стеной» — стена перекрывает его.
 */
function wallBoxOccluder(box: WallBox): DioramaWallOccluder {
  const count = box.corners.length;
  const x = box.corners.reduce((sum, corner) => sum + corner.x, 0) / count;
  const y = box.corners.reduce((sum, corner) => sum + corner.y, 0) / count;
  const halfWidth = box.width / 2;
  const isSegment = !box.id.startsWith('cube:') && !box.id.startsWith('join:');
  if (!isSegment || count < 2) return { x, y, halfWidth };
  const dx = box.corners[1].x - box.corners[0].x;
  const dy = box.corners[1].y - box.corners[0].y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return { x, y, halfWidth };
  let nx = -dy / length;
  let ny = dx / length;
  if (nx + ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x, y, nx, ny, halfWidth };
}

export function dioramaWallObjects(
  scene: SceneRenderModel,
): DioramaWallObject[] {
  const objects: DioramaWallObject[] = [];
  for (const box of wallBoxes(scene)) {
    const faces = wallFaces(box.corners);
    objects.push({
      kind: 'wall',
      id: box.id,
      depth: box.depth,
      opacity: box.opacity,
      faces,
      occluder: wallBoxOccluder(box),
      ...(box.dash ? { dash: wallDash(box, faces) } : {}),
    });
  }
  return objects;
}
