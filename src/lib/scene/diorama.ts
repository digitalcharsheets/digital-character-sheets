import { dioramaCurveContours } from './diorama-curves';
import type { ScenePoint, ScenePrimitive, SceneShapePrimitive } from './model';
import {
  declutterLabels,
  type LabelCandidate,
  type OcclusionFrame,
} from './occlusion-labels';
import { primitiveBounds } from './ops/edit';
import { SCENE_CELL_PX, SCENE_PALETTE } from './palette';
import {
  estimateLabelWidth,
  type SceneRenderModel,
  type SceneRenderToken,
} from './render-model';

/**
 * ─── LANDMARK: DIORAMA PROJECTION ─────────────────────────────────────────
 * Чистая изометрическая проекция сцены для ТВ-диорамы: фиксированная камера
 * 30°, одна высота стен (константа v1; экструдируются все wall-фигуры),
 * координаты — в пикселях viewBox.
 * Вход — только `SceneRenderModel` (allowlist-вид), без чтения `SceneRecord`
 * и без состояния; рендер `DioramaSvg` только раскладывает готовые точки по
 * слоям. Детерминизм: порядок примитивов сохраняется, сортировка — по
 * глубине x+y и id, точки округляются при выводе в SVG.
 */
export const DIORAMA_CELL_PX = SCENE_CELL_PX;
/** Маржа вокруг проекции, чтобы подписи и пол не упирались в край кадра. */
const VIEW_MARGIN = DIORAMA_CELL_PX * 0.35;
/** Запас под подпись объекта: текст может выходить за его проекцию. */
const LABEL_MARGIN = DIORAMA_CELL_PX * 0.9;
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
const TOKEN_LABEL_FONT = DIORAMA_CELL_PX * 0.42;
const LABEL_FONT = DIORAMA_CELL_PX * 0.3;
const ZONE_LABEL_FONT = DIORAMA_CELL_PX * 0.26;
const LABEL_LETTER_SPACING = DIORAMA_CELL_PX * 0.04;
/** Запас на обводку/сглаживание вокруг оценённой ширины текста. */
const LABEL_TEXT_PAD = DIORAMA_CELL_PX * 0.1;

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

function projectCell(point: ScenePoint, z = 0): DioramaPoint {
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

/** Мировые точки фигуры в порядке обхода; у `label` их нет. */
function shapeContour(primitive: SceneShapePrimitive): ScenePoint[] {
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
      // Кривые v7 идут по сэмплам ядра: изометрия линейна, но экструзия
      // строит призмы по рёбрам контура, а не по контрольным точкам.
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
  return shapeContour(primitive).map((point) => projectCell(point));
}

/** Контур диорамы в экранных координатах: точки и замкнутость. */
export interface DioramaContour {
  points: DioramaPoint[];
  closed: boolean;
}

/**
 * Контуры фигуры в проекции: замкнутые — заливка/дырки (evenodd) или стены,
 * открытые — линии. Старые фигуры: rect/ellipse — кольцо, polygon — кольцо и
 * дырки, polyline — ломаная; для рендера пола и стен.
 */
export function dioramaPrimitiveContours(
  primitive: ScenePrimitive,
): DioramaContour[] {
  if (primitive.kind === 'label') return [];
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
      points: shapeContour(primitive).map((point) => projectCell(point)),
      closed: primitive.kind !== 'polyline',
    },
  ];
}

/** Сетка пола в изометрии: все линии от края до края, один path. */
export function dioramaGridPath(cols: number, rows: number): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const segment = (a: DioramaPoint, b: DioramaPoint) =>
    `M ${round(a.x)} ${round(a.y)} L ${round(b.x)} ${round(b.y)}`;
  const parts: string[] = [];
  for (let x = 0; x <= cols; x += 1) {
    parts.push(segment(isoProject(x, 0), isoProject(x, rows)));
  }
  for (let y = 0; y <= rows; y += 1) {
    parts.push(segment(isoProject(0, y), isoProject(cols, y)));
  }
  return parts.join(' ');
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

export interface DioramaRing {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  strokeWidth: number;
}

/** Геометрия стендика: эллиптическая база, кольца, карточка, подписи. */
export interface DioramaTokenGeometry {
  base: DioramaRing;
  hp: DioramaRing;
  turn: DioramaRing;
  card: {
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
  };
  initials: { x: number; y: number; fontSize: number };
  label: { x: number; y: number; fontSize: number };
}

export interface DioramaTokenObject {
  kind: 'token';
  id: string;
  depth: number;
  token: SceneRenderToken;
  geometry: DioramaTokenGeometry;
}

export type DioramaObject = DioramaWallObject | DioramaTokenObject;

function tokenRadius(size: number): number {
  if (size >= 3) return DIORAMA_CELL_PX * 1.15;
  if (size === 2) return DIORAMA_CELL_PX * 0.8;
  return DIORAMA_CELL_PX * 0.4;
}

/**
 * Стендик токена. База и кольца лежат на полу (z=0), карточка приподнята на
 * 0.05 клетки и всегда экранно-вертикальна; подпись — отдельный билборд под
 * базой. Размеры повторяют макет, но считаются от `DIORAMA_CELL_PX`, а не от
 * константы прототипа.
 */
function dioramaTokenGeometry(token: SceneRenderToken): DioramaTokenGeometry {
  const radius = tokenRadius(token.size);
  const baseRadius = radius + DIORAMA_CELL_PX * 0.12;
  const center = isoProject(token.x + token.size / 2, token.y + token.size / 2);
  const ring = (radiusPx: number, strokeWidth: number): DioramaRing => ({
    cx: center.x,
    cy: center.y,
    rx: radiusPx * Math.SQRT2 * COS30,
    ry: radiusPx * Math.SQRT2 * SIN30,
    strokeWidth,
  });
  const cardWidth = radius * 2;
  const cardHeight = radius * 2 * 1.25;
  const cardBottom = center.y - DIORAMA_CELL_PX * 0.05;
  return {
    base: ring(baseRadius, DIORAMA_CELL_PX * 0.03),
    hp: ring(baseRadius + DIORAMA_CELL_PX * 0.08, DIORAMA_CELL_PX * 0.12),
    turn: ring(baseRadius + DIORAMA_CELL_PX * 0.03, DIORAMA_CELL_PX * 0.08),
    card: {
      x: center.x - cardWidth / 2,
      y: cardBottom - cardHeight,
      width: cardWidth,
      height: cardHeight,
      radius: DIORAMA_CELL_PX * 0.1,
    },
    initials: {
      x: center.x,
      y: cardBottom - cardHeight / 2,
      fontSize: Math.min(radius * 1.05, DIORAMA_CELL_PX * 0.8),
    },
    label: {
      x: center.x,
      y: center.y + baseRadius * Math.SQRT2 * SIN30 + DIORAMA_CELL_PX * 0.38,
      fontSize: TOKEN_LABEL_FONT,
    },
  };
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

/**
 * Контуры стены. У `polyline` и открытых контуров `arc`/`path` — открытая
 * ломаная; у `rect`/`ellipse`/`polygon`/замкнутых контуров — замкнутый обход
 * по рёбрам. Дырки полигона и дополнительные контуры `path` тоже обходятся:
 * стена идёт по всем границам фигуры, а не только по внешней, иначе
 * «Вычесть» оставлял бы внутреннюю границу без стены.
 */
function wallContours(primitive: SceneShapePrimitive): WallContour[] {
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
    { points: shapeContour(primitive), closed: true, segmentPrefix: 's' },
  ];
}

/**
 * Коробки стен: по призме на ребро контура плюс куб в каждой вершине.
 * Кубы закрывают стыки/торцы (в том числе на углах замкнутого контура) и
 * дают детерминированные объекты для сортировки. Высота одна —
 * `WALL_HEIGHT`, толщина — `width` полилинии/`arc`/`path` или
 * `DEFAULT_WALL_WIDTH` у фигур, которым схема `width` не даёт. Пунктир
 * здесь не участвует: у объёмной стены нет обводки, по которой его можно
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
 * Объекты диорамы в порядке отрисовки: стены (призмы рёбер и кубы вершин) и
 * видимые токены, отсортированные по глубине x+y, при равенстве — по id
 * (детерминизм без зависимости от порядка вставки). Скрытые токены не
 * попадают в объекты и не влияют даже на кадр: allowlist-контракт не должен
 * раскрывать их число.
 */
export function dioramaObjects(scene: SceneRenderModel): DioramaObject[] {
  const objects: DioramaObject[] = [];
  for (const box of wallBoxes(scene)) {
    objects.push({
      kind: 'wall',
      id: box.id,
      depth: box.depth,
      opacity: box.opacity,
      faces: wallFaces(box.corners),
    });
  }
  for (const token of scene.tokens) {
    if (!token.visible) continue;
    objects.push({
      kind: 'token',
      id: token.id,
      depth: token.x + token.size / 2 + token.y + token.size / 2,
      token,
      geometry: dioramaTokenGeometry(token),
    });
  }
  objects.sort((left, right) => {
    if (left.depth !== right.depth) return left.depth - right.depth;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return objects;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function addPoint(bounds: Bounds, point: DioramaPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

function addTextBox(
  bounds: Bounds,
  anchor: DioramaPoint,
  textWidth: number,
): void {
  // По вертикали остаётся прежний запас LABEL_MARGIN (кегль до 36 px в него
  // помещается), по горизонтали он расширяется до половины оценённой ширины
  // текста: длинная подпись у края иначе обрезается viewBox'ом. Именно две
  // угловые точки: изменять общий bounds на ±margin на каждой подписи нельзя
  // — поля складывались бы и кадр распухал от числа меток.
  const halfWidth = Math.max(LABEL_MARGIN, textWidth / 2 + LABEL_TEXT_PAD);
  addPoint(bounds, {
    x: anchor.x - halfWidth,
    y: anchor.y - LABEL_MARGIN,
  });
  addPoint(bounds, {
    x: anchor.x + halfWidth,
    y: anchor.y + LABEL_MARGIN,
  });
}

function addPrimitiveBounds(bounds: Bounds, primitive: ScenePrimitive): void {
  // Подписи (метки и зоны) добавляет `dioramaLabels`: им нужна ширина текста,
  // а не фиксированный квадрат. Здесь только геометрия.
  if (primitive.kind === 'label') return;
  // Все wall-фигуры экструдируются: их верх и торцы добавят объекты, а на
  // полу стен нет, поэтому плоские точки контура в кадр не идут.
  if (primitive.role === 'wall') return;
  for (const point of dioramaPrimitivePoints(primitive))
    addPoint(bounds, point);
  if (primitive.kind === 'polygon' && primitive.holes) {
    for (const hole of primitive.holes) {
      for (const point of hole) addPoint(bounds, projectCell(point));
    }
  }
}

function addObjectBounds(bounds: Bounds, object: DioramaObject): void {
  if (object.kind === 'wall') {
    for (const face of object.faces) {
      for (const point of face.points) addPoint(bounds, point);
    }
    return;
  }
  const { base, hp, turn, card, label } = object.geometry;
  for (const ring of [base, hp, turn]) {
    addPoint(bounds, { x: ring.cx - ring.rx, y: ring.cy - ring.ry });
    addPoint(bounds, { x: ring.cx + ring.rx, y: ring.cy + ring.ry });
  }
  addPoint(bounds, { x: card.x, y: card.y });
  addPoint(bounds, { x: card.x + card.width, y: card.y + card.height });
  addTextBox(
    bounds,
    { x: label.x, y: label.y },
    estimateLabelWidth(object.token.label, label.fontSize),
  );
}

/**
 * `viewBox` диорамы: сетка, содержимое пола, стены и видимые стендики с
 * подписями плюс маржа. Скрытые токены не влияют на кадр — иначе их наличие
 * угадывалось бы по пустому полю.
 */
export function dioramaViewBox(scene: SceneRenderModel): string {
  const bounds: Bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
  const { cols, rows } = scene.grid;
  for (const [x, y] of [
    [0, 0],
    [cols, 0],
    [cols, rows],
    [0, rows],
  ] as const) {
    addPoint(bounds, isoProject(x, y));
  }
  for (const primitive of scene.primitives) {
    addPrimitiveBounds(bounds, primitive);
  }
  for (const object of dioramaObjects(scene)) {
    addObjectBounds(bounds, object);
  }
  for (const label of dioramaLabels(scene)) {
    addTextBox(
      bounds,
      { x: label.x, y: label.y },
      estimateLabelWidth(label.text, label.fontSize, label.letterSpacing ?? 0),
    );
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  const x = round(bounds.minX - VIEW_MARGIN);
  const y = round(bounds.minY - VIEW_MARGIN);
  const width = round(bounds.maxX - bounds.minX + VIEW_MARGIN * 2);
  const height = round(bounds.maxY - bounds.minY + VIEW_MARGIN * 2);
  return `${x} ${y} ${width} ${height}`;
}

/**
 * Дуга HP для кольца стендика: начинается сверху и идёт по часовой стрелке
 * на долю `ratio`. Раньше прогресс рисовался `strokeDasharray` + `pathLength`
 * на `<ellipse>`; браузеры по-разному трактуют `pathLength` у эллипса, из-за
 * чего дуга выходила короче и «рогами» вместо кольца. Явный path в экранных
 * координатах даёт одинаковую дугу во всех браузерах; полный круг рисует
 * вызывающий код обычным `<ellipse>`.
 */
export function dioramaHpArcPath(ring: DioramaRing, ratio: number): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const round = (value: number) => Math.round(value * 100) / 100;
  const steps = Math.max(8, Math.ceil(48 * clamped));
  const commands: string[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = -Math.PI / 2 + Math.PI * 2 * clamped * (index / steps);
    const x = ring.cx + ring.rx * Math.cos(angle);
    const y = ring.cy + ring.ry * Math.sin(angle);
    commands.push(`${index === 0 ? 'M' : 'L'} ${round(x)} ${round(y)}`);
  }
  return commands.join(' ');
}

/**
 * Подпись-«билборд» всегда поверх геометрии (D14). Якорь — центр bounds
 * фигуры в проекции, как у плоской карты; это касается и стен с дверями:
 * flat-рендер рисует подпись у любой фигуры, и диорама не должна её терять.
 */
export function dioramaLabelAnchor(
  primitive: ScenePrimitive,
): DioramaPoint | null {
  if (primitive.kind === 'label') return projectCell(primitive);
  if (!primitive.label) return null;
  const box = primitiveBounds(primitive);
  return isoProject(box.x + box.w / 2, box.y + box.h / 2);
}

export interface DioramaLabel {
  key: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: number;
  letterSpacing?: number;
  fill: string;
  /** У подписи токена наследует `token.opacity`; у зон/меток — всегда число. */
  opacity: number | undefined;
  kind: 'label' | 'zone' | 'token';
}

export interface DioramaLabelLeader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Подпись после разводки: сдвиг по вертикали и выноска к исходному якорю. */
export interface DioramaPlacedLabel extends DioramaLabel {
  tokenId?: string;
  moved: boolean;
  from: DioramaPoint;
  leader: DioramaLabelLeader | null;
}

/**
 * Подписи верхнего слоя: текстовые метки и подписи зон (включая стены и
 * двери). Один список для `DioramaSvg` и `dioramaViewBox`, чтобы кадр и
 * разметка не разошлись в том, какие подписи существуют.
 */
export function dioramaLabels(scene: SceneRenderModel): DioramaLabel[] {
  const labels: DioramaLabel[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      const anchor = dioramaLabelAnchor(primitive);
      if (!anchor) continue;
      labels.push({
        key: `label-${primitive.id}`,
        text: primitive.text,
        x: anchor.x,
        y: anchor.y,
        fontSize: LABEL_FONT * (primitive.size ?? 1),
        fontWeight: 700,
        letterSpacing: LABEL_LETTER_SPACING * (primitive.size ?? 1),
        fill: SCENE_PALETTE.markerLabel,
        opacity: primitive.opacity,
        kind: 'label',
      });
      continue;
    }
    if (!primitive.label) continue;
    const anchor = dioramaLabelAnchor(primitive);
    if (!anchor) continue;
    labels.push({
      key: `zone-${primitive.id}`,
      text: primitive.label,
      x: anchor.x,
      y: anchor.y,
      fontSize: ZONE_LABEL_FONT,
      fontWeight: 600,
      fill: SCENE_PALETTE.zoneLabel,
      opacity: 1,
      kind: 'zone',
    });
  }
  return labels;
}

/**
 * Подписи диорамы после разводки: подписи зон/меток и подписи видимых
 * токенов одним списком. Приоритет — focused-токены, затем остальные токены,
 * затем зоны; если подпись сдвинута, к её исходному якорю рисуется выноска.
 * Кадр (`frame`) — границы `viewBox`: сдвиг не выводит подпись за кадр, а
 * `dioramaViewBox` считает кадр по исходным позициям, поэтому разводка его
 * не меняет.
 */
export function dioramaLabelLayout(
  scene: SceneRenderModel,
  objects: readonly DioramaObject[],
  options: {
    focusedTokenIds?: readonly string[] | null;
    frame?: OcclusionFrame | null;
  } = {},
): DioramaPlacedLabel[] {
  const focused = new Set(options.focusedTokenIds ?? []);
  const sources: Array<{
    base: DioramaLabel;
    tokenId?: string;
    priority: number;
  }> = [];
  for (const label of dioramaLabels(scene)) {
    sources.push({ base: label, priority: 2 });
  }
  for (const object of objects) {
    if (object.kind !== 'token') continue;
    sources.push({
      base: {
        key: `token-label-${object.id}`,
        text: object.token.label,
        x: object.geometry.label.x,
        y: object.geometry.label.y,
        fontSize: object.geometry.label.fontSize,
        fontWeight: 600,
        fill: SCENE_PALETTE.tokenLabel,
        opacity: object.token.opacity,
        kind: 'token',
      },
      tokenId: object.id,
      priority: focused.has(object.id) ? 0 : 1,
    });
  }
  const candidates: LabelCandidate[] = sources.map((source) => ({
    key: source.base.key,
    text: source.base.text,
    x: source.base.x,
    y: source.base.y,
    fontSize: source.base.fontSize,
    ...(source.base.letterSpacing === undefined
      ? {}
      : { letterSpacing: source.base.letterSpacing }),
    priority: source.priority,
    baseline: 'middle',
  }));
  const placements = declutterLabels(candidates, options.frame ?? null);
  return sources.map((source, index) => {
    const placement = placements[index];
    return {
      ...source.base,
      x: placement.x,
      y: placement.y,
      ...(source.tokenId === undefined ? {} : { tokenId: source.tokenId }),
      moved: placement.moved,
      from: placement.from,
      leader: placement.leader,
    };
  });
}
