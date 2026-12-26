import { wallObstacleGeometry } from '../diorama-world';
import { pointInPolygon } from '../geometry';
import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
} from '../model';
import { snapTokenCell, TOKEN_SNAP } from './grid';

/**
 * ─── LANDMARK: SCENE WALL OBSTACLES ───────────────────────────────────────
 * Стена — препятствие для токенов: токен не может пересечь полосу стены и
 * держит зазор `TOKEN_WALL_CLEARANCE` сверх её полуширины. На сетке 0.25 это
 * позволяет встать вплотную к стене без нахлёста (для стены 0.24: край токена
 * на 0.25 от оси), а на полуклетке — уже нет.
 *
 * Геометрия стен — те же мировые контуры диорамы (`wallObstacleGeometry`:
 * матрица, кривые, эллипсы, дырки), толщина — `wallWidthCells`; обход строится
 * как капсулы вокруг рёбер контура. Поэтому запрет одинаков для прямых,
 * диагональных и изогнутых стен, а не только для осевых клеток.
 *
 * Только `role: 'wall'`: двери и опасные зоны токены не блокируют (в диораме
 * стенами тоже считаются только `role: 'wall'`). Существующие токены на стене
 * читаются и рисуются как раньше; ограничение применяется при перемещении,
 * изменении размера, создании и дублировании токена.
 */

export const TOKEN_WALL_CLEARANCE = 0.12;

const EPS = 1e-6;

interface WallSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Полуширина стены + зазор до токена. */
  radius: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface WallRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface WallArea {
  contours: Array<{ points: ScenePoint[]; closed: boolean }>;
}

interface WallObstacles {
  segments: WallSegment[];
  areas: WallArea[];
}

const obstacleCache = new WeakMap<readonly ScenePrimitive[], WallObstacles>();

function wallObstacles(scene: SceneRecord): WallObstacles {
  const cached = obstacleCache.get(scene.primitives);
  if (cached) return cached;
  const segments: WallSegment[] = [];
  const areas: WallArea[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label' || primitive.role !== 'wall') continue;
    const geometry = wallObstacleGeometry(primitive);
    const radius =
      geometry.mode === 'area'
        ? TOKEN_WALL_CLEARANCE
        : geometry.width / 2 + TOKEN_WALL_CLEARANCE;
    if (geometry.mode === 'area') {
      areas.push({
        contours: geometry.contours.map((contour) => ({
          points: contour.points,
          closed: contour.closed,
        })),
      });
    }
    for (const contour of geometry.contours) {
      const points = contour.points;
      const edgeCount = contour.closed ? points.length : points.length - 1;
      for (let index = 0; index < edgeCount; index += 1) {
        const a = points[index];
        const b = points[(index + 1) % points.length];
        if (!a || !b) continue;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < EPS) continue;
        segments.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          radius,
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxY: Math.max(a.y, b.y),
        });
      }
    }
  }
  const obstacles = { segments, areas };
  obstacleCache.set(scene.primitives, obstacles);
  return obstacles;
}

function pointInArea(point: ScenePoint, area: WallArea): boolean {
  let inside = false;
  for (const contour of area.contours) {
    if (contour.closed && pointInPolygon(point, contour.points)) {
      inside = !inside;
    }
  }
  return inside;
}

function rectClearsAreas(rect: WallRect, areas: readonly WallArea[]): boolean {
  const points: ScenePoint[] = [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
    { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 },
  ];
  for (const area of areas) {
    if (points.some((point) => pointInArea(point, area))) return false;
  }
  return true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Снап токена к шагу 0.25 и границы сетки с учётом размера. */
export function clampTokenLocation(
  grid: SceneGrid,
  size: number,
  x: number,
  y: number,
): ScenePoint {
  const maxX = Math.max(0, grid.cols - size);
  const maxY = Math.max(0, grid.rows - size);
  return {
    x: clamp(snapTokenCell(Number.isFinite(x) ? x : 0), 0, maxX),
    y: clamp(snapTokenCell(Number.isFinite(y) ? y : 0), 0, maxY),
  };
}

function pointInRect(point: ScenePoint, rect: WallRect): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

/** Пересечение отрезка с прямоугольником (Liang–Barsky). */
function segmentIntersectsRect(
  a: ScenePoint,
  b: ScenePoint,
  rect: WallRect,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks: Array<[number, number]> = [
    [-dx, a.x - rect.left],
    [dx, rect.right - a.x],
    [-dy, a.y - rect.top],
    [dy, rect.bottom - a.y],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t0 <= t1;
}

function distancePointToSegment(
  point: ScenePoint,
  a: ScenePoint,
  b: ScenePoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < EPS) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = clamp(
    ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq,
    0,
    1,
  );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pointRectDistance(point: ScenePoint, rect: WallRect): number {
  if (pointInRect(point, rect)) return 0;
  const corners: ScenePoint[] = [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < corners.length; index += 1) {
    best = Math.min(
      best,
      distancePointToSegment(point, corners[index], corners[(index + 1) % 4]),
    );
  }
  return best;
}

/**
 * Минимальное расстояние между отрезком (осью стены) и прямоугольником
 * токена. Для непересекающихся выпуклых фигур минимум достигается на вершине
 * одной из них — перебираем углы прямоугольника к отрезку и концы отрезка к
 * сторонам прямоугольника.
 */
function segmentRectDistance(
  a: ScenePoint,
  b: ScenePoint,
  rect: WallRect,
): number {
  if (pointInRect(a, rect) || pointInRect(b, rect)) return 0;
  if (segmentIntersectsRect(a, b, rect)) return 0;
  let best = Math.min(pointRectDistance(a, rect), pointRectDistance(b, rect));
  const corners: ScenePoint[] = [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
  for (const corner of corners) {
    best = Math.min(best, distancePointToSegment(corner, a, b));
  }
  return best;
}

/** Прямоугольник токена не задевает ни одну стену (с зазором). */
export function tokenFootprintClearsWalls(
  scene: SceneRecord,
  x: number,
  y: number,
  size: number,
): boolean {
  const { segments, areas } = wallObstacles(scene);
  if (segments.length === 0 && areas.length === 0) return true;
  const rect: WallRect = {
    left: x,
    top: y,
    right: x + size,
    bottom: y + size,
  };
  if (!rectClearsAreas(rect, areas)) return false;
  for (const segment of segments) {
    if (
      segment.maxX < rect.left - segment.radius ||
      segment.minX > rect.right + segment.radius ||
      segment.maxY < rect.top - segment.radius ||
      segment.minY > rect.bottom + segment.radius
    ) {
      continue;
    }
    const distance = segmentRectDistance(
      { x: segment.ax, y: segment.ay },
      { x: segment.bx, y: segment.by },
      rect,
    );
    if (distance < segment.radius - EPS) return false;
  }
  return true;
}

function overlapsToken(
  scene: SceneRecord,
  x: number,
  y: number,
  size: number,
  ignore: ReadonlySet<string>,
): boolean {
  return scene.tokens.some(
    (token) =>
      !ignore.has(token.id) &&
      x < token.x + token.size &&
      x + size > token.x &&
      y < token.y + token.size &&
      y + size > token.y,
  );
}

export interface TokenPlacementOptions {
  /** Учитывать занятость другими токенами (для нового/свободного места). */
  respectTokens?: boolean;
  /** Токены, которые не считаются занятыми (сам перемещаемый/копии). */
  ignoreTokenIds?: readonly string[];
}

/** Можно ли поставить токен в точку (границы, стены, при необходимости — токены). */
export function tokenPlacementAvailable(
  scene: SceneRecord,
  size: number,
  x: number,
  y: number,
  options: TokenPlacementOptions = {},
): boolean {
  if (x < -EPS || y < -EPS) return false;
  if (x + size > scene.grid.cols + EPS || y + size > scene.grid.rows + EPS) {
    return false;
  }
  if (!tokenFootprintClearsWalls(scene, x, y, size)) return false;
  if (options.respectTokens) {
    const ignore = new Set(options.ignoreTokenIds ?? []);
    const snappedX = snapTokenCell(x);
    const snappedY = snapTokenCell(y);
    if (overlapsToken(scene, snappedX, snappedY, size, ignore)) return false;
  }
  return true;
}

/**
 * Ближайшая допустимая позиция токена к желаемой: снап 0.25, затем спираль по
 * кольцам четверть-клетки. Возвращает `null`, если на сетке вообще нет
 * свободного от стен места (например, вся сцена заложена стеной).
 */
export function findNearestTokenPlacement(
  scene: SceneRecord,
  size: number,
  desired: ScenePoint,
  options: TokenPlacementOptions = {},
): ScenePoint | null {
  const start = clampTokenLocation(scene.grid, size, desired.x, desired.y);
  const available = (x: number, y: number) =>
    tokenPlacementAvailable(scene, size, x, y, options);
  if (available(start.x, start.y)) return start;

  const maxX = Math.max(0, scene.grid.cols - size);
  const maxY = Math.max(0, scene.grid.rows - size);
  const maxRadius =
    Math.max(scene.grid.cols, scene.grid.rows, size) + TOKEN_SNAP * 2;
  let best: ScenePoint | null = null;
  let bestDistanceSq = Number.POSITIVE_INFINITY;

  for (let radius = TOKEN_SNAP; radius <= maxRadius; radius += TOKEN_SNAP) {
    const candidates: ScenePoint[] = [];
    const left = start.x - radius;
    const right = start.x + radius;
    const top = start.y - radius;
    const bottom = start.y + radius;
    for (
      let x = Math.max(0, Math.ceil(left / TOKEN_SNAP) * TOKEN_SNAP);
      x <= Math.min(maxX, right) + EPS;
      x += TOKEN_SNAP
    ) {
      for (const y of [top, bottom]) {
        if (y >= -EPS && y <= maxY + EPS) candidates.push({ x, y });
      }
    }
    for (
      let y = Math.max(0, Math.ceil(top / TOKEN_SNAP) * TOKEN_SNAP);
      y <= Math.min(maxY, bottom) + EPS;
      y += TOKEN_SNAP
    ) {
      for (const x of [left, right]) {
        if (x >= -EPS && x <= maxX + EPS) candidates.push({ x, y });
      }
    }
    const seen = new Set<string>();
    let bestAtRadius: { x: number; y: number; distanceSq: number } | null =
      null;
    for (const candidate of candidates) {
      const x = Math.round(candidate.x / TOKEN_SNAP) * TOKEN_SNAP;
      const y = Math.round(candidate.y / TOKEN_SNAP) * TOKEN_SNAP;
      if (x < -EPS || y < -EPS || x > maxX + EPS || y > maxY + EPS) continue;
      const key = `${x}:${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const distanceSq = (x - start.x) ** 2 + (y - start.y) ** 2;
      if (distanceSq > bestDistanceSq + EPS) continue;
      if (!available(x, y)) continue;
      if (
        !bestAtRadius ||
        distanceSq < bestAtRadius.distanceSq - EPS ||
        (Math.abs(distanceSq - bestAtRadius.distanceSq) <= EPS &&
          (y < bestAtRadius.y || (y === bestAtRadius.y && x < bestAtRadius.x)))
      ) {
        bestAtRadius = { x, y, distanceSq };
      }
    }
    if (bestAtRadius) {
      if (
        !best ||
        bestAtRadius.distanceSq < bestDistanceSq - EPS ||
        (Math.abs(bestAtRadius.distanceSq - bestDistanceSq) <= EPS &&
          (bestAtRadius.y < best.y ||
            (bestAtRadius.y === best.y && bestAtRadius.x < best.x)))
      ) {
        best = { x: bestAtRadius.x, y: bestAtRadius.y };
        bestDistanceSq = bestAtRadius.distanceSq;
      }
    }
    // Следующее кольцо начинается с радиуса radius + TOKEN_SNAP: если оно
    // уже дальше найденного, более близкой точки там быть не может.
    if (best && radius + TOKEN_SNAP > Math.sqrt(bestDistanceSq) + EPS) break;
  }
  return best;
}

/**
 * Сдвиг выделения токенов с обходом стен: сначала полный сдвиг, затем
 * скольжение по одной оси, затем уменьшение сдвига вдоль направления. Так
 * группа/одиночный токен не «протыкает» стену и не деформируется: все
 * участники получают один и тот же допустимый сдвиг.
 */
export function findTokenSelectionShift(
  scene: SceneRecord,
  tokens: ReadonlyArray<{ id: string; x: number; y: number; size: number }>,
  dx: number,
  dy: number,
  step: number,
): { dx: number; dy: number } {
  const snap = (value: number) => Math.round(value / step) * step;
  const snappedDx = snap(dx);
  const snappedDy = snap(dy);
  if (snappedDx === 0 && snappedDy === 0) return { dx: 0, dy: 0 };
  const fits = (candidateDx: number, candidateDy: number) =>
    tokens.every((token) =>
      tokenFootprintClearsWalls(
        scene,
        token.x + candidateDx,
        token.y + candidateDy,
        token.size,
      ),
    );
  const attempts: Array<{ dx: number; dy: number }> = [];
  const push = (candidateDx: number, candidateDy: number) => {
    if (
      attempts.some(
        (item) => item.dx === candidateDx && item.dy === candidateDy,
      )
    ) {
      return;
    }
    attempts.push({ dx: candidateDx, dy: candidateDy });
  };
  push(snappedDx, snappedDy);
  if (snappedDx !== 0 && snappedDy !== 0) {
    // Скольжение вдоль стены: сначала более длинная ось.
    const axes =
      Math.abs(snappedDx) >= Math.abs(snappedDy)
        ? [
            { dx: snappedDx, dy: 0 },
            { dx: 0, dy: snappedDy },
          ]
        : [
            { dx: 0, dy: snappedDy },
            { dx: snappedDx, dy: 0 },
          ];
    for (const axis of axes) push(axis.dx, axis.dy);
  }
  const magnitude = Math.max(Math.abs(snappedDx), Math.abs(snappedDy));
  const count = Math.round(magnitude / step);
  for (let index = count - 1; index >= 1; index -= 1) {
    push(snap((snappedDx * index) / count), snap((snappedDy * index) / count));
  }
  for (const attempt of attempts) {
    if (fits(attempt.dx, attempt.dy)) return attempt;
  }
  return { dx: 0, dy: 0 };
}
