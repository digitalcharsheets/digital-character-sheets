import { pointInPolygon } from './geometry';
import type {
  DioramaOcclusionObject,
  DioramaOcclusionToken,
  DioramaOcclusionWall,
} from './occlusion';
import {
  boundsOfPoints,
  boundsOfRect,
  boundsOverlap,
  type OcclusionBounds,
} from './occlusion-geometry';

/**
 * ─── LANDMARK: DIORAMA OCCLUSION ORDER ────────────────────────────────────
 * Порядок отрисовки диорамы для cinematic (рентген выключен): стена обязана
 * перекрывать токен, который стоит за ней или на ней, даже если длинный
 * сегмент стены по центру глубже токена. Модуль вынесен из `occlusion.ts`,
 * чтобы тот оставался в бюджете строк; типы берутся только как type-import
 * (цикла во время выполнения нет).
 */

function tokenVisualBounds(token: DioramaOcclusionToken): OcclusionBounds {
  const bounds = boundsOfRect(token.geometry.card);
  for (const ring of [token.geometry.base, token.geometry.hp]) {
    if (!ring) continue;
    bounds.minX = Math.min(
      bounds.minX,
      ring.cx - ring.rx - ring.strokeWidth / 2,
    );
    bounds.maxX = Math.max(
      bounds.maxX,
      ring.cx + ring.rx + ring.strokeWidth / 2,
    );
    bounds.minY = Math.min(
      bounds.minY,
      ring.cy - ring.ry - ring.strokeWidth / 2,
    );
    bounds.maxY = Math.max(
      bounds.maxY,
      ring.cy + ring.ry + ring.strokeWidth / 2,
    );
  }
  return bounds;
}

function wallVisualBounds(wall: DioramaOcclusionWall): OcclusionBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const face of wall.faces) {
    const bounds = boundsOfPoints(face.points);
    minX = Math.min(minX, bounds.minX);
    minY = Math.min(minY, bounds.minY);
    maxX = Math.max(maxX, bounds.maxX);
    maxY = Math.max(maxY, bounds.maxY);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Стена нарисована «перед» токеном? В мире камера смотрит на +x/+y: если
 * токен лежит по ту сторону оси стены от камеры, стена ближе к зрителю.
 * Токен перед стеной (центр с положительной стороны нормали) остаётся перед
 * ней; за стеной и на её линии — под стеной. На стенах стоять нельзя, поэтому
 * положительное смещение — всегда перед, а габарит клетки не должен затягивать
 * в стену соседний токен. Для кубов/стыков и синтетических объектов без мировых
 * координат — по depth.
 */
function wallCoversToken(
  wall: DioramaOcclusionWall,
  token: DioramaOcclusionToken,
): boolean {
  const t = token.token;
  const occluder = wall.occluder;
  if (occluder?.area?.length) {
    const size = t.size ?? 1;
    const center = { x: (t.x ?? 0) + size / 2, y: (t.y ?? 0) + size / 2 };
    let inside = false;
    for (const ring of occluder.area) {
      if (ring.closed) inside = pointInPolygon(center, ring.points) !== inside;
    }
    if (inside) return true;
  }
  if (
    occluder &&
    occluder.nx !== undefined &&
    occluder.ny !== undefined &&
    typeof t.x === 'number' &&
    typeof t.y === 'number'
  ) {
    const size = t.size ?? 1;
    const tx = t.x + size / 2;
    const ty = t.y + size / 2;
    const dx = tx - occluder.x;
    const dy = ty - occluder.y;
    const dot = dx * occluder.nx + dy * occluder.ny;
    return dot <= 1e-6;
  }
  return token.depth <= wall.depth + 1e-6;
}

/**
 * Порядок отрисовки диорамы для cinematic (рентген выключен): стена обязана
 * перекрывать токен, который стоит за ней или на ней, даже если длинный
 * сегмент стены по центру глубже токена. Для пересекающихся в проекции пар
 * «токен–стена» добавляем ограничение порядка (токен→стена или стена→токен),
 * остальные объекты идут в исходном порядке глубины (приоритет — базовый
 * индекс). Циклы (экзотические пересечения стен) разрешаются базовым порядком.
 */
export function orderDioramaObjects(
  objects: readonly DioramaOcclusionObject[],
): DioramaOcclusionObject[] {
  const count = objects.length;
  if (count < 2) return [...objects];
  const tokenIndices: number[] = [];
  const wallIndices: number[] = [];
  const tokenBounds = new Map<number, OcclusionBounds>();
  const wallBounds = new Map<number, OcclusionBounds>();
  for (let index = 0; index < count; index += 1) {
    const object = objects[index];
    if (object.kind === 'token') {
      tokenIndices.push(index);
      tokenBounds.set(index, tokenVisualBounds(object));
    } else {
      wallIndices.push(index);
      wallBounds.set(index, wallVisualBounds(object));
    }
  }
  const adjacency: number[][] = Array.from({ length: count }, () => []);
  const indegree = new Array<number>(count).fill(0);
  const addEdge = (from: number, to: number) => {
    adjacency[from].push(to);
    indegree[to] += 1;
  };
  for (const tokenIndex of tokenIndices) {
    const token = objects[tokenIndex] as DioramaOcclusionToken;
    const tBounds = tokenBounds.get(tokenIndex)!;
    for (const wallIndex of wallIndices) {
      const wall = objects[wallIndex] as DioramaOcclusionWall;
      if (!boundsOverlap(tBounds, wallBounds.get(wallIndex)!)) continue;
      if (wallCoversToken(wall, token)) addEdge(tokenIndex, wallIndex);
      else addEdge(wallIndex, tokenIndex);
    }
  }
  const available: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (indegree[index] === 0) available.push(index);
  }
  const ordered: number[] = [];
  const processed = new Array<boolean>(count).fill(false);
  while (available.length > 0) {
    available.sort((a, b) => a - b);
    const index = available.shift()!;
    processed[index] = true;
    ordered.push(index);
    for (const next of adjacency[index]) {
      indegree[next] -= 1;
      if (indegree[next] === 0) available.push(next);
    }
  }
  // Цикл: оставшиеся узлы добавляем в базовом порядке, чтобы порядок был
  // детерминированным и не терял объекты.
  if (ordered.length < count) {
    for (let index = 0; index < count; index += 1) {
      if (!processed[index]) ordered.push(index);
    }
  }
  return ordered.map((index) => objects[index]);
}
