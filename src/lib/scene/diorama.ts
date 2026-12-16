import type { ScenePoint, ScenePrimitive } from './model';
import { primitiveBounds } from './ops/edit';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderModel, SceneRenderToken } from './render-model';

/**
 * ─── LANDMARK: DIORAMA PROJECTION ─────────────────────────────────────────
 * Чистая изометрическая проекция сцены для ТВ-диорамы: фиксированная камера
 * 30°, одна высота стен (константа v1), координаты — в пикселях viewBox.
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
const ELLIPSE_STEPS = 48;
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
/** Высота стен в v1 — одна клетка (D15). */
const WALL_HEIGHT = 1;
const TOKEN_LABEL_FONT = DIORAMA_CELL_PX * 0.42;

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

/** Точки пола/зоны в порядке обхода; для `label` — пусто. */
export function dioramaPrimitivePoints(
  primitive: ScenePrimitive,
): DioramaPoint[] {
  switch (primitive.kind) {
    case 'rect':
      return [
        isoProject(primitive.x, primitive.y),
        isoProject(primitive.x + primitive.w, primitive.y),
        isoProject(primitive.x + primitive.w, primitive.y + primitive.h),
        isoProject(primitive.x, primitive.y + primitive.h),
      ];
    case 'ellipse': {
      const points: DioramaPoint[] = [];
      for (let index = 0; index < ELLIPSE_STEPS; index += 1) {
        const angle = (Math.PI * 2 * index) / ELLIPSE_STEPS;
        points.push(
          isoProject(
            primitive.cx + primitive.rx * Math.cos(angle),
            primitive.cy + primitive.ry * Math.sin(angle),
          ),
        );
      }
      return points;
    }
    case 'polygon':
    case 'polyline':
      return primitive.points.map((point) => projectCell(point));
    case 'label':
      return [];
  }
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

/**
 * Коробки стен: по призме на отрезок ломаной плюс куб в каждой вершине.
 * Кубы закрывают стыки/торцы (в т.ч. на углах) и дают детерминированные
 * объекты для сортировки; высота одна — `WALL_HEIGHT`.
 */
function wallBoxes(scene: SceneRenderModel): WallBox[] {
  const boxes: WallBox[] = [];
  const cubes = new Map<string, WallCube>();
  for (const primitive of scene.primitives) {
    if (primitive.kind !== 'polyline') continue;
    if (primitive.role !== 'wall') continue;
    const width = primitive.width ?? 0.24;
    const opacity = primitive.opacity ?? 1;
    for (const point of primitive.points) {
      addWallCube(cubes, point.x, point.y, width, opacity);
    }
    for (let index = 0; index < primitive.points.length - 1; index += 1) {
      const a = primitive.points[index];
      const b = primitive.points[index + 1];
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
        id: `${primitive.id}:s${index}`,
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
 * Объекты диорамы в порядке отрисовки: стены (призмы+кубы) и видимые токены,
 * отсортированные по глубине x+y, при равенстве — по id (детерминизм без
 * зависимости от порядка вставки). Скрытые токены не попадают в объекты и
 * не влияют даже на кадр: allowlist-контракт не должен раскрывать их число.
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

function addLabelBox(bounds: Bounds, point: DioramaPoint): void {
  // Именно две угловые точки: изменять общий bounds на ±margin на каждой
  // подписи нельзя — поля складывались бы и кадр распухал от числа меток.
  addPoint(bounds, { x: point.x - LABEL_MARGIN, y: point.y - LABEL_MARGIN });
  addPoint(bounds, { x: point.x + LABEL_MARGIN, y: point.y + LABEL_MARGIN });
}

function addPrimitiveBounds(bounds: Bounds, primitive: ScenePrimitive): void {
  if (primitive.kind === 'label') {
    addLabelBox(bounds, projectCell(primitive));
    return;
  }
  // Полилиния-стена экструдируется: её верх и торцы добавят объекты.
  if (primitive.role === 'wall' && primitive.kind === 'polyline') return;
  if (primitive.role === 'wall' || primitive.role === 'door') {
    for (const point of dioramaPrimitivePoints(primitive)) {
      addPoint(bounds, point);
    }
    if (primitive.kind === 'polygon' && primitive.holes) {
      for (const hole of primitive.holes) {
        for (const point of hole) addPoint(bounds, projectCell(point));
      }
    }
    return;
  }
  for (const point of dioramaPrimitivePoints(primitive))
    addPoint(bounds, point);
  if (primitive.kind === 'polygon' && primitive.holes) {
    for (const hole of primitive.holes) {
      for (const point of hole) addPoint(bounds, projectCell(point));
    }
  }
  if (primitive.label) {
    const box = primitiveBounds(primitive);
    addLabelBox(bounds, isoProject(box.x + box.w / 2, box.y + box.h / 2));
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
  addLabelBox(bounds, { x: label.x, y: label.y });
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

/** Подпись-«билборд» всегда поверх геометрии (D14). */
export function dioramaLabelAnchor(
  primitive: ScenePrimitive,
): DioramaPoint | null {
  if (primitive.kind === 'label') return projectCell(primitive);
  if (!primitive.label) return null;
  if (primitive.role === 'wall' || primitive.role === 'door') return null;
  const box = primitiveBounds(primitive);
  return isoProject(box.x + box.w / 2, box.y + box.h / 2);
}
