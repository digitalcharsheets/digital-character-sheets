import type { SceneGrid, SceneRecord, SceneToken } from '../model';
import {
  movePrimitivesInGrid,
  primitiveBounds,
  primitiveMoveBounds,
  translatePrimitive,
} from './edit';
import { snapShiftIntoRange } from './grid';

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

/** Габариты выделения в клетках; `null` — пусто. */
export function selectionBounds(
  scene: SceneRecord,
  selection: SceneSelection,
): SelectionRect | null {
  const rects: SelectionRect[] = [];
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  for (const primitive of scene.primitives) {
    if (primitiveIds.has(primitive.id)) rects.push(primitiveBounds(primitive));
  }
  for (const token of scene.tokens) {
    if (tokenIds.has(token.id)) rects.push(tokenRect(token));
  }
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x, y, w: right - x, h: bottom - y };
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

function combine(primitiveIds: string[], tokenIds: string[]): SceneSelection {
  if (primitiveIds.length === 0 && tokenIds.length === 0) return null;
  if (tokenIds.length === 0) {
    return primitiveIds.length === 1
      ? { kind: 'primitive', ids: primitiveIds }
      : { kind: 'primitive', ids: primitiveIds };
  }
  if (primitiveIds.length === 0 && tokenIds.length === 1) {
    return { kind: 'token', id: tokenIds[0] };
  }
  return { kind: 'mixed', primitiveIds, tokenIds };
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
  return combine(next, tokenIdsOf(selection));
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
  return combine(primitiveIdsOf(selection), next);
}

/**
 * Габариты для сдвига: у меток ограничиваем только точку, как и в
 * `movePrimitivesInGrid`; текст метки может выходить за карту.
 */
function movementBounds(
  scene: SceneRecord,
  selection: SceneSelection,
): SelectionRect | null {
  const rects: SelectionRect[] = [];
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  for (const primitive of scene.primitives) {
    if (primitiveIds.has(primitive.id)) {
      rects.push(primitiveMoveBounds(primitive));
    }
  }
  for (const token of scene.tokens) {
    if (tokenIds.has(token.id)) rects.push(tokenRect(token));
  }
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.w));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x, y, w: right - x, h: bottom - y };
}

/**
 * Сдвинуть всё выделение на сетку. Общий клэмп по габаритам группы: ни одна
 * фигура/токен не уезжает за границу сцены.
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
  const bounds = movementBounds(scene, selection);
  if (!bounds) return scene;
  const limitedDx = snapShiftIntoRange(
    dx,
    -bounds.x,
    scene.grid.cols - (bounds.x + bounds.w),
  );
  const limitedDy = snapShiftIntoRange(
    dy,
    -bounds.y,
    scene.grid.rows - (bounds.y + bounds.h),
  );
  if (limitedDx === 0 && limitedDy === 0) return scene;
  const primitiveIds = new Set(primitiveIdsOf(selection));
  const tokenIds = new Set(tokenIdsOf(selection));
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitiveIds.has(primitive.id)
        ? translatePrimitive(primitive, limitedDx, limitedDy)
        : primitive,
    ),
    tokens: scene.tokens.map((token) =>
      tokenIds.has(token.id)
        ? {
            ...token,
            x: clamp(token.x + limitedDx, 0, scene.grid.cols - token.size),
            y: clamp(token.y + limitedDy, 0, scene.grid.rows - token.size),
          }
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
