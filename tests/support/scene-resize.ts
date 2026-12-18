import type { SceneBackground, SceneGrid } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE RESIZE FIXTURE ───────────────────────────────────────
 * Сценарий A (SCENE_WORKFLOW §5.2): локация «Edge hall» 130×130, сцена A
 * «Edge room» 4×4 у правого края холста в (126, 0), сосед B «Neighbour» 4×4
 * вплотную под ней в (126, 4). Рост A до 24×8 выходит за холст вправо,
 * поэтому серверный авто-фит расширяет холст до 150×130 и переселяет B на
 * ближайшее свободное место.
 *
 * B уезжает в (122, 4): кандидаты (122, 4) и (126, 8) равноудалены от (126, 4)
 * (по 16 клеток), а тай-брейк в `autoFitSceneResize` — меньший `x`. Здесь
 * фиксируется именно этот исход: смена эвристики авто-фита должна быть
 * осознанной и обновить сценарий и эталон.
 *
 * Из `src/` импортируются только типы: модуль тянется и в vitest, и в
 * Playwright без рантайм-алиасов.
 */

export const RESIZE_LOCATION_NAME = 'Edge hall';
export const RESIZE_SCENE_A_NAME = 'Edge room';
export const RESIZE_SCENE_B_NAME = 'Neighbour';

export const RESIZE_BACKGROUND: SceneBackground = 'stone-dark';
export const RESIZE_CELL: Pick<SceneGrid, 'unit' | 'size'> = {
  unit: 'ft',
  size: 5,
};

/** Холст локации до и после авто-фита: 130×130 → 150×130. */
export const RESIZE_CANVAS_BEFORE = { cols: 130, rows: 130 } as const;
export const RESIZE_CANVAS_AFTER = { cols: 150, rows: 130 } as const;

/** A растёт 4×4 → 24×8; сосед B остаётся 4×4. */
export const RESIZE_GRID_A_BEFORE: Pick<SceneGrid, 'cols' | 'rows'> = {
  cols: 4,
  rows: 4,
};
export const RESIZE_GRID_A_AFTER: Pick<SceneGrid, 'cols' | 'rows'> = {
  cols: 24,
  rows: 8,
};
export const RESIZE_GRID_B: Pick<SceneGrid, 'cols' | 'rows'> = {
  cols: 4,
  rows: 4,
};

/**
 * Расстановка до ресайза: A и B вплотную друг под другом у правого края
 * (126 + 4 = 130), нахлёста нет. B стоит в (126, 4), чтобы рост A в высоту
 * до 8 клеток гарантированно пересёк его.
 */
export const RESIZE_PLACEMENT_BEFORE = {
  a: { x: 126, y: 0 },
  b: { x: 126, y: 4 },
} as const;

/** Расстановка после авто-фита: A остаётся на месте, B сдвинут без нахлёста. */
export const RESIZE_PLACEMENT_AFTER = {
  a: { x: 126, y: 0 },
  b: { x: 122, y: 4 },
} as const;

export interface SceneRectCells {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

/** Ожидаемые прямоугольники сцен в клетках после ресайза A до 24×8. */
export function resizeRectsAfter(): { a: SceneRectCells; b: SceneRectCells } {
  return {
    a: { ...RESIZE_PLACEMENT_AFTER.a, ...RESIZE_GRID_A_AFTER },
    b: { ...RESIZE_PLACEMENT_AFTER.b, ...RESIZE_GRID_B },
  };
}

/** Пересечение прямоугольников в клетках: касание стороной — не нахлёст. */
export function rectsOverlapCells(
  left: SceneRectCells,
  right: SceneRectCells,
): boolean {
  return (
    left.x < right.x + right.cols &&
    right.x < left.x + left.cols &&
    left.y < right.y + right.rows &&
    right.y < left.y + left.rows
  );
}

/** Прямоугольник сцены целиком лежит в холсте локации. */
export function rectInsideCanvas(
  rect: SceneRectCells,
  canvas: { cols: number; rows: number },
): boolean {
  return (
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.x + rect.cols <= canvas.cols &&
    rect.y + rect.rows <= canvas.rows
  );
}
