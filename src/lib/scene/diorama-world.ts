import { dioramaCurveContours, dioramaWorldContours } from './diorama-curves';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from './model';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderModel } from './render-model';

/**
 * ─── LANDMARK: DIORAMA WORLD ──────────────────────────────────────────────
 * Мировой слой диорамы: контуры и сэмплы фигур в мировых клетках, изометрия
 * и экструзия стен. Матрица примитива входит в контур до сэмплирования,
 * поэтому стены, пол и сэмплы дуг строятся по одному мировому образу;
 * изометрия линейна, и проекция применяется уже к мировым точкам.
 *
 * Толщина стены (`width`/`DEFAULT_WALL_WIDTH`) и `WALL_HEIGHT` — в мировых
 * клетках и матрицей не масштабируются: растянутая фигура остаётся стеной
 * той же толщины и высоты. Старые фигуры без матрицы сохраняют прежние
 * обходы (`ELLIPSE_STEPS = 48`, точки `polygon`/`polyline`): identity-сцена
 * обязана остаться пиксельно прежней.
 */
export const DIORAMA_CELL_PX = SCENE_CELL_PX;
/** Сегментов эллипса: одна аппроксимация для пола и объёмной стены. */
const ELLIPSE_STEPS = 48;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
/** Высота стен в v1 — одна клетка (D15). */
const WALL_HEIGHT = 1;
/**
 * Толщина стены по умолчанию в клетках. В схеме `width` есть у `polyline`,
 * `arc` (только open) и `path` v7, поэтому `wall`-rect/ellipse/polygon
 * получают ту же толщину, что и линия без явного `width`.
 */
const DEFAULT_WALL_WIDTH = 0.24;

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
function localShapeContour(primitive: SceneShapePrimitive): ScenePoint[] {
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
        ELLIPSE_STEPS,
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

export interface DioramaWallObject {
  kind: 'wall';
  id: string;
  depth: number;
  opacity: number;
  faces: DioramaWallFace[];
}

interface WallBox {
  id: string;
  corners: ScenePoint[];
  depth: number;
  opacity: number;
}

interface WallCube {
  x: number;
  y: number;
  width: number;
  opacity: number;
}

function addWallCube(
  cubes: Map<string, WallCube>,
  x: number,
  y: number,
  width: number,
  opacity: number,
): void {
  const key = `${Math.round(x * 1000)}:${Math.round(y * 1000)}`;
  const existing = cubes.get(key);
  if (existing) {
    existing.opacity = Math.max(existing.opacity, opacity);
    return;
  }
  cubes.set(key, { x, y, width, opacity });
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
function wallContours(primitive: SceneShapePrimitive): WallContour[] {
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
    { points: localShapeContour(primitive), closed: true, segmentPrefix: 's' },
  ];
}

/**
 * Коробки стен: по призме на ребро контура плюс куб в каждой вершине.
 * Кубы закрывают стыки/торцы (в том числе на углах замкнутого контура) и
 * дают детерминированные объекты для сортировки. Высота одна —
 * `WALL_HEIGHT`, толщина — `width` полилинии/`arc`/`path` или
 * `DEFAULT_WALL_WIDTH` у фигур, которым схема `width` не даёт. Пунктир
 * здесь не участвует: у объёмной стены нет обводки, по которой её можно
 * провести.
 */
function wallBoxes(scene: SceneRenderModel): WallBox[] {
  const boxes: WallBox[] = [];
  const cubes = new Map<string, WallCube>();
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label' || primitive.role !== 'wall') continue;
    const width =
      primitive.kind === 'polyline' ||
      primitive.kind === 'arc' ||
      primitive.kind === 'path'
        ? (primitive.width ?? DEFAULT_WALL_WIDTH)
        : DEFAULT_WALL_WIDTH;
    const opacity = primitive.opacity ?? 1;
    for (const contour of wallContours(primitive)) {
      const { points, closed, segmentPrefix } = contour;
      for (const point of points) {
        addWallCube(cubes, point.x, point.y, width, opacity);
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
        const halfWidth = width / 2;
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

/**
 * Стены диорамы в порядке обхода сцены: призмы рёбер и кубы вершин.
 * `dioramaObjects` добавляет к ним токены и сортирует по глубине.
 * Трансформированные `wall`-фигуры дают грани по мировым рёбрам, поэтому
 * перекрытия и аура считаются по тем же видимым граням без отдельной ветки.
 */
export function dioramaWallObjects(
  scene: SceneRenderModel,
): DioramaWallObject[] {
  const objects: DioramaWallObject[] = [];
  for (const box of wallBoxes(scene)) {
    objects.push({
      kind: 'wall',
      id: box.id,
      depth: box.depth,
      opacity: box.opacity,
      faces: wallFaces(box.corners),
    });
  }
  return objects;
}
