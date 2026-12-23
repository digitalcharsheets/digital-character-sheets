import type {
  SceneGrid,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from '../model';
import {
  movePrimitivesInGrid,
  primitiveBounds,
  primitiveMoveBounds,
  translatePrimitive,
} from './edit';
import { SCENE_SNAP, snapShiftIntoRange, TOKEN_SNAP } from './grid';
import { findTokenSelectionShift } from './walls';

/**
 * ─── LANDMARK: SCENE SELECTION ────────────────────────────────────────────
 * Выделение в редакторе: одна фигура, один токен, несколько фигур или
 * смешанный набор фигур и токенов. Модель не хранится в сцене — только в
 * состоянии редактора; все операции с ней чистые.
 *
 * `primitive` и `token` оставлены отдельными видами, потому что одиночный
 * выбор — частый случай панели свойств и ручек размера. `mixed` появляется,
 * когда рамка или Shift-клик захватили и фигуры, и токены.
 */
export type SceneSelection =
  | { kind: 'token'; id: string }
  | { kind: 'primitive'; ids: string[] }
  | { kind: 'mixed'; primitiveIds: string[]; tokenIds: string[] }
  | null;

export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function primitiveIdsOf(selection: SceneSelection): string[] {
  if (!selection) return [];
  if (selection.kind === 'primitive') return selection.ids;
  if (selection.kind === 'mixed') return selection.primitiveIds;
  return [];
}

export function tokenIdsOf(selection: SceneSelection): string[] {
  if (!selection) return [];
  if (selection.kind === 'token') return [selection.id];
  if (selection.kind === 'mixed') return selection.tokenIds;
  return [];
}

export function selectionCount(selection: SceneSelection): number {
  return primitiveIdsOf(selection).length + tokenIdsOf(selection).length;
}

export function tokenRect(token: SceneToken): SelectionRect {
  return { x: token.x, y: token.y, w: token.size, h: token.size };
}

function intersects(left: SelectionRect, right: SelectionRect): boolean {
  return (
    left.x < right.x + right.w &&
    left.x + left.w > right.x &&
    left.y < right.y + right.h &&
    left.y + left.h > right.y
  );
}

/** Объединить рамки участников выделения в общий AABB; пусто — `null`. */
function unionSelectionRects(rects: SelectionRect[]): SelectionRect | null {
  if (rects.length === 0) return null;
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.w);
    bottom = Math.max(bottom, rect.y + rect.h);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Рамки выбранных примитивов (через `boundsOf`) и токенов. */
function selectionRects(
  scene: SceneRecord,
  selection: SceneSelection,
  boundsOf: (primitive: ScenePrimitive) => SelectionRect,
): SelectionRect[] {
  const rects: SelectionRect[] = [];
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  for (const primitive of scene.primitives) {
    if (primitiveIds.has(primitive.id)) rects.push(boundsOf(primitive));
  }
  for (const token of scene.tokens) {
    if (tokenIds.has(token.id)) rects.push(tokenRect(token));
  }
  return rects;
}

/**
 * Габариты выделения в клетках; `null` — пусто. Для примитивов с `matrix`
 * `primitiveBounds` отдаёт мировой AABB, поэтому и группа, и множественное
 * выделение получают объединение мировых рамок участников.
 */
export function selectionBounds(
  scene: SceneRecord,
  selection: SceneSelection,
): SelectionRect | null {
  return unionSelectionRects(selectionRects(scene, selection, primitiveBounds));
}

/** Рамка (в клетках) → смешанное выделение всех пересечённых объектов. */
export function marqueeSelection(
  scene: SceneRecord,
  rect: SelectionRect,
): SceneSelection {
  const primitiveIds = scene.primitives
    .filter((primitive) => intersects(primitiveBounds(primitive), rect))
    .map((primitive) => primitive.id);
  const tokenIds = scene.tokens
    .filter((token) => intersects(tokenRect(token), rect))
    .map((token) => token.id);
  if (primitiveIds.length === 0 && tokenIds.length === 0) return null;
  if (tokenIds.length === 0 && primitiveIds.length === 1) {
    return { kind: 'primitive', ids: primitiveIds };
  }
  if (primitiveIds.length === 0 && tokenIds.length === 1) {
    return { kind: 'token', id: tokenIds[0] };
  }
  return { kind: 'mixed', primitiveIds, tokenIds };
}

/**
 * Собрать выделение из наборов id, сохраняя одиночные виды: одна фигура —
 * `primitive`, один токен — `token`, оба вида или несколько токенов — `mixed`.
 */
export function selectionFromIds(
  primitiveIds: readonly string[],
  tokenIds: readonly string[],
): SceneSelection {
  if (primitiveIds.length === 0 && tokenIds.length === 0) return null;
  if (tokenIds.length === 0) {
    return { kind: 'primitive', ids: [...primitiveIds] };
  }
  if (primitiveIds.length === 0 && tokenIds.length === 1) {
    return { kind: 'token', id: tokenIds[0] };
  }
  return {
    kind: 'mixed',
    primitiveIds: [...primitiveIds],
    tokenIds: [...tokenIds],
  };
}

/** Все примитивы и все токены сцены одним выделением. */
export function selectAllSelection(scene: SceneRecord): SceneSelection {
  return selectionFromIds(
    scene.primitives.map((primitive) => primitive.id),
    scene.tokens.map((token) => token.id),
  );
}

/** Обратить выделение относительно всех объектов сцены. */
export function invertSceneSelection(
  scene: SceneRecord,
  selection: SceneSelection,
): SceneSelection {
  const selectedPrimitives = new Set(primitiveIdsOf(selection));
  const selectedTokens = new Set(tokenIdsOf(selection));
  return selectionFromIds(
    scene.primitives
      .filter((primitive) => !selectedPrimitives.has(primitive.id))
      .map((primitive) => primitive.id),
    scene.tokens
      .filter((token) => !selectedTokens.has(token.id))
      .map((token) => token.id),
  );
}

/**
 * Shift-рамка: добавить попавшее к текущему выделению. Пустая прибавка
 * возвращает текущее выделение как есть, не меняя его вид.
 */
export function unionSelection(
  current: SceneSelection,
  addend: SceneSelection,
): SceneSelection {
  if (!addend) return current;
  return selectionFromIds(
    [...new Set([...primitiveIdsOf(current), ...primitiveIdsOf(addend)])],
    [...new Set([...tokenIdsOf(current), ...tokenIdsOf(addend)])],
  );
}

/**
 * Alt-рамка: вычесть попавшее из текущего выделения. Пустое вычитание
 * сохраняет текущее выделение; вид результата пересчитывается по остатку.
 */
export function subtractSelection(
  current: SceneSelection,
  removed: SceneSelection,
): SceneSelection {
  if (!current) return null;
  if (!removed) return current;
  const removePrimitives = new Set(primitiveIdsOf(removed));
  const removeTokens = new Set(tokenIdsOf(removed));
  return selectionFromIds(
    primitiveIdsOf(current).filter((id) => !removePrimitives.has(id)),
    tokenIdsOf(current).filter((id) => !removeTokens.has(id)),
  );
}

/** Shift-клик по фигуре: добавить/убрать её из текущего набора. */
export function togglePrimitiveInSelection(
  selection: SceneSelection,
  primitiveId: string,
): SceneSelection {
  const current = primitiveIdsOf(selection);
  const next = current.includes(primitiveId)
    ? current.filter((id) => id !== primitiveId)
    : [...current, primitiveId];
  return selectionFromIds(next, tokenIdsOf(selection));
}

/** Shift-клик по токену: добавить/убрать его из текущего набора. */
export function toggleTokenInSelection(
  selection: SceneSelection,
  tokenId: string,
): SceneSelection {
  const current = tokenIdsOf(selection);
  const next = current.includes(tokenId)
    ? current.filter((id) => id !== tokenId)
    : [...current, tokenId];
  return selectionFromIds(primitiveIdsOf(selection), next);
}

/**
 * Допустимый сдвиг выделения по каждой оси: пересечение допустимых сдвигов
 * всех участников. Для примитивов это `primitiveMoveBounds` (у метки — только
 * точка, у матричных фигур — мировые границы), для токенов — их клетки.
 * Сдвиг один на всех, поэтому пересечение гарантирует, что ни один участник
 * не упрётся в край раньше остальных и формация не «сплющится»: при
 * невозможном сдвиге диапазон пуст и сцена не меняется.
 */
function allowedShift(
  scene: SceneRecord,
  selection: SceneSelection,
): { dx: [number, number]; dy: [number, number] } | null {
  let any = false;
  let minDx = Number.NEGATIVE_INFINITY;
  let maxDx = Number.POSITIVE_INFINITY;
  let minDy = Number.NEGATIVE_INFINITY;
  let maxDy = Number.POSITIVE_INFINITY;
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  for (const primitive of scene.primitives) {
    if (!primitiveIds.has(primitive.id)) continue;
    const bounds = primitiveMoveBounds(primitive);
    any = true;
    minDx = Math.max(minDx, -bounds.x);
    maxDx = Math.min(maxDx, scene.grid.cols - (bounds.x + bounds.w));
    minDy = Math.max(minDy, -bounds.y);
    maxDy = Math.min(maxDy, scene.grid.rows - (bounds.y + bounds.h));
  }
  for (const token of scene.tokens) {
    if (!tokenIds.has(token.id)) continue;
    any = true;
    minDx = Math.max(minDx, -token.x);
    maxDx = Math.min(maxDx, scene.grid.cols - (token.x + token.size));
    minDy = Math.max(minDy, -token.y);
    maxDy = Math.min(maxDy, scene.grid.rows - (token.y + token.size));
  }
  return any ? { dx: [minDx, maxDx], dy: [minDy, maxDy] } : null;
}

/**
 * Сдвинуть всё выделение одним шагом: токены — 0.25, смешанный набор и
 * фигуры — 0.5 (токены на полуклетке остаются на четверть-сетке). Общий
 * клэмп — пересечение допустимых сдвигов всех участников (см. `allowedShift`),
 * затем обход стен: группа/смешанный набор двигаются целиком, без деформации;
 * при препятствии сдвиг скользит по оси или укорачивается вдоль направления.
 */
export function translateSelectionInGrid(
  scene: SceneRecord,
  selection: SceneSelection,
  dx: number,
  dy: number,
): SceneRecord {
  if (tokenIdsOf(selection).length === 0) {
    return movePrimitivesInGrid(scene, primitiveIdsOf(selection), dx, dy);
  }
  const shift = allowedShift(scene, selection);
  if (!shift) return scene;
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  const step = primitiveIds.size > 0 ? SCENE_SNAP : TOKEN_SNAP;
  const limitedDx = snapShiftIntoRange(dx, shift.dx[0], shift.dx[1], step);
  const limitedDy = snapShiftIntoRange(dy, shift.dy[0], shift.dy[1], step);
  if (limitedDx === 0 && limitedDy === 0) return scene;
  const selectedTokens = scene.tokens
    .filter((token) => tokenIds.has(token.id))
    .map((token) => ({
      id: token.id,
      x: token.x,
      y: token.y,
      size: token.size,
    }));
  const { dx: appliedDx, dy: appliedDy } = findTokenSelectionShift(
    scene,
    selectedTokens,
    limitedDx,
    limitedDy,
    step,
  );
  if (appliedDx === 0 && appliedDy === 0) return scene;
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitiveIds.has(primitive.id)
        ? translatePrimitive(primitive, appliedDx, appliedDy)
        : primitive,
    ),
    tokens: scene.tokens.map((token) =>
      tokenIds.has(token.id)
        ? { ...token, x: token.x + appliedDx, y: token.y + appliedDy }
        : token,
    ),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Нормализовать рамку drag: старт и текущая точка в любом порядке. */
export function marqueeRect(
  start: { x: number; y: number },
  current: { x: number; y: number },
  grid: SceneGrid,
): SelectionRect {
  const x = Math.min(start.x, current.x);
  const y = Math.min(start.y, current.y);
  return {
    x,
    y,
    w: Math.min(grid.cols - x, Math.abs(current.x - start.x)),
    h: Math.min(grid.rows - y, Math.abs(current.y - start.y)),
  };
}

/**
 * Точка рамки: только границы карты, без привязки к 0.5. Рамка выделения
 * идёт от курсора, поэтому и старт, и текущая точка — сырые координаты в
 * клетках; со снапом рамка прыгала бы на полклетки и не совпадала с курсором.
 */
export function clampMarqueePoint(
  point: ScenePoint,
  grid: SceneGrid,
): ScenePoint {
  return {
    x: clamp(point.x, 0, grid.cols),
    y: clamp(point.y, 0, grid.rows),
  };
}

export interface MarqueeModifiers {
  shiftKey?: boolean;
  altKey?: boolean;
}

/**
 * Итог рамки: без модификаторов — заменить выделение, Shift — добавить
 * попавшее к текущему, Alt — вычесть попавшее из текущего. Границы карты
 * применяются и здесь, чтобы вызывающий код не зависел от того, клэмпил ли
 * он точки до сохранения в drag.
 */
export function resolveMarqueeSelection(
  scene: SceneRecord,
  current: SceneSelection,
  drag: { start: ScenePoint; current: ScenePoint },
  modifiers?: MarqueeModifiers | null,
): SceneSelection {
  const picked = marqueeSelection(
    scene,
    marqueeRect(
      clampMarqueePoint(drag.start, scene.grid),
      clampMarqueePoint(drag.current, scene.grid),
      scene.grid,
    ),
  );
  if (modifiers?.shiftKey) return unionSelection(current, picked);
  if (modifiers?.altKey) return subtractSelection(current, picked);
  return picked;
}
