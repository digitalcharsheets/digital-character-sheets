import type { SceneGrid } from '@/lib/scene';

import type {
  LayoutScene,
  LocationScenePlacement,
  PartyLocationRecord,
} from './layout';
import {
  isNonNegativeInteger,
  isPositiveInteger,
  rectsOverlap,
  type GridRect,
} from './layout-geometry';
import { canvasSideLimit, isValidLocationCanvasSize } from './location-canvas';

/**
 * ─── LANDMARK: SCENE RESIZE AUTO-FIT ───────────────────────────────────────
 * Чистая геометрия авто-подгонки PATCH сцены в локации: сцена меняет
 * `grid.cols/rows`, и вместо `409 layout_conflict` сервис расширяет холст и
 * расталкивает соседей. Модуль не читает диск и не знает про `scenesRev`:
 * решение принимает `updatePartyScene`, а сюда приходит уже согласованная
 * раскладка (её проверил `getPartyLayout`).
 *
 * Предел роста — по стороне через `canvasSideLimit`: обычная локация растёт до
 * 150×150, легаси-сторона больше 150 не увеличивается (технический максимум
 * 480). Позиции и размеры — целые клетки; сцены не удаляются и не меняют
 * порядок в `location.scenes`: двигаются только изменяемая сцена (если не
 * влезает в предел) и соседи, на которые она налезла.
 *
 * Поиск свободного места — исчерпывающий по целочисленной сетке: минимум
 * `dx² + dy²` от исходной позиции, при равенстве — меньшие `x`, затем `y`.
 * Холст на 150×150 и максимум 20 сцен по 24×24 дают ~16 тыс. кандидатов на
 * сцену, поэтому перебор предсказуемо быстрый; эвристики здесь не нужны.
 */

/** Размер сцены в клетках: новой сетке изменяемой сцены достаточно `cols/rows`. */
export type ResizeFitGrid = Pick<SceneGrid, 'cols' | 'rows'>;

export interface SceneResizeFitInput {
  /** Текущий холст локации; расстановка приходит отдельно. */
  location: Pick<PartyLocationRecord, 'cols' | 'rows'>;
  /** Текущая расстановка в порядке `location.scenes`. */
  placements: readonly LocationScenePlacement[];
  /**
   * Все сцены локации с текущими сетками: у изменяемой сцены здесь ещё старый
   * размер, новый приходит в `nextGrid`. Неразмещённые сцены игнорируются.
   */
  scenes: readonly LayoutScene[];
  resizedSceneId: string;
  nextGrid: ResizeFitGrid;
}

export interface SceneResizeFitLocation {
  cols: number;
  rows: number;
  /** Полный список в исходном порядке; изменены только сдвинутые сцены. */
  placements: LocationScenePlacement[];
}

export interface SceneResizeFit {
  location: SceneResizeFitLocation;
  /**
   * Изменились ли холст или хотя бы одна позиция. Смена `grid` самой сцены
   * изменением раскладки не считается: если она влезла на своё место и никого
   * не задела, `changed: false` и `party.json` переписывать не нужно.
   */
  changed: boolean;
  /** id сцен, чья позиция изменилась, в порядке `location.scenes`. */
  movedSceneIds: string[];
}

/**
 * `null` — авто-фит не применим (сцены нет в локации, нет в списке сцен,
 * размер не изменился или вход противоречив). `{ fit: null, reason }` —
 * фит применим, но после расширения до предела места не нашлось.
 */
export type AutoFitSceneResizeResult =
  | { fit: SceneResizeFit; reason?: undefined }
  | { fit: null; reason: 'resize_no_space' };

interface SceneRect extends GridRect {
  sceneId: string;
}

interface Point {
  x: number;
  y: number;
}

interface Candidate {
  point: Point;
  distance: number;
}

/**
 * Ближайшая свободная позиция для прямоугольника `size` в области
 * `maxCols×maxRows`. Обход идёт по `x`, затем по `y`; при равном расстоянии
 * раньше встречается меньший `x` (затем меньший `y`), поэтому заменяем
 * кандидата только на строго более близкого. Позиции — целые клетки.
 */
function nearestFreePosition(
  size: ResizeFitGrid,
  origin: Point,
  obstacles: readonly GridRect[],
  maxCols: number,
  maxRows: number,
): Point | null {
  if (size.cols > maxCols || size.rows > maxRows) return null;
  let best: Candidate | null = null;
  for (let x = 0; x <= maxCols - size.cols; x += 1) {
    for (let y = 0; y <= maxRows - size.rows; y += 1) {
      const distance = (x - origin.x) ** 2 + (y - origin.y) ** 2;
      if (best && distance >= best.distance) continue;
      const candidate: GridRect = {
        x,
        y,
        cols: size.cols,
        rows: size.rows,
      };
      if (obstacles.some((other) => rectsOverlap(candidate, other))) continue;
      best = { point: { x, y }, distance };
    }
  }
  return best?.point ?? null;
}

export function autoFitSceneResize(
  input: SceneResizeFitInput,
): AutoFitSceneResizeResult | null {
  const { location, placements, scenes, resizedSceneId, nextGrid } = input;
  if (
    !isValidLocationCanvasSize(location.cols) ||
    !isValidLocationCanvasSize(location.rows)
  ) {
    return null;
  }
  if (!isPositiveInteger(nextGrid.cols) || !isPositiveInteger(nextGrid.rows)) {
    return null;
  }

  const gridByScene = new Map<string, ResizeFitGrid>();
  for (const scene of scenes) {
    if (gridByScene.has(scene.id)) return null;
    if (
      !isPositiveInteger(scene.grid.cols) ||
      !isPositiveInteger(scene.grid.rows)
    ) {
      return null;
    }
    gridByScene.set(scene.id, {
      cols: scene.grid.cols,
      rows: scene.grid.rows,
    });
  }
  const oldGrid = gridByScene.get(resizedSceneId);
  if (!oldGrid) return null;
  if (oldGrid.cols === nextGrid.cols && oldGrid.rows === nextGrid.rows) {
    return null;
  }

  // Геометрия всех размещённых сцен: у изменяемой сразу новый размер, чтобы
  // нахлёст с ней считался по новой сетке. Дубли и висячие ссылки — признак
  // противоречивого входа: не угадываем, какая запись имелась в виду.
  const currentRects = new Map<string, SceneRect>();
  for (const placement of placements) {
    if (
      !isNonNegativeInteger(placement.x) ||
      !isNonNegativeInteger(placement.y)
    ) {
      return null;
    }
    if (currentRects.has(placement.sceneId)) return null;
    const grid = gridByScene.get(placement.sceneId);
    if (!grid) return null;
    currentRects.set(placement.sceneId, {
      sceneId: placement.sceneId,
      x: placement.x,
      y: placement.y,
      cols: placement.sceneId === resizedSceneId ? nextGrid.cols : grid.cols,
      rows: placement.sceneId === resizedSceneId ? nextGrid.rows : grid.rows,
    });
  }
  const resizedPlacement = placements.find(
    (placement) => placement.sceneId === resizedSceneId,
  );
  if (!resizedPlacement) return null;

  const maxCols = canvasSideLimit(location.cols);
  const maxRows = canvasSideLimit(location.rows);
  if (nextGrid.cols > maxCols || nextGrid.rows > maxRows) {
    return { fit: null, reason: 'resize_no_space' };
  }

  // Соседи на текущих местах: препятствия при переселении изменяемой сцены и
  // при поиске для ещё не сдвинутых сцен (сдвинутые берутся из `finalRects`).
  const otherRects: SceneRect[] = [];
  for (const rect of currentRects.values()) {
    if (rect.sceneId !== resizedSceneId) otherRects.push(rect);
  }

  const finalRects = new Map<string, SceneRect>();
  let canvasCols = location.cols;
  let canvasRows = location.rows;

  const resizedSize: ResizeFitGrid = {
    cols: nextGrid.cols,
    rows: nextGrid.rows,
  };
  let resizedRect: SceneRect;
  if (
    resizedPlacement.x + resizedSize.cols <= maxCols &&
    resizedPlacement.y + resizedSize.rows <= maxRows
  ) {
    // Позиция изменяемой сцены сохраняется: холст дорастает только до её
    // нового края, даже если сцена вышла за текущий холст.
    resizedRect = {
      sceneId: resizedSceneId,
      x: resizedPlacement.x,
      y: resizedPlacement.y,
      ...resizedSize,
    };
  } else {
    // У предела сцена не помещается на своём месте: переселяем к ближайшему
    // свободному месту, не трогая соседей (сдвиг — только при нахлёсте).
    const spot = nearestFreePosition(
      resizedSize,
      resizedPlacement,
      otherRects,
      maxCols,
      maxRows,
    );
    if (!spot) return { fit: null, reason: 'resize_no_space' };
    resizedRect = {
      sceneId: resizedSceneId,
      x: spot.x,
      y: spot.y,
      ...resizedSize,
    };
  }
  finalRects.set(resizedSceneId, resizedRect);
  canvasCols = Math.max(canvasCols, resizedRect.x + resizedRect.cols);
  canvasRows = Math.max(canvasRows, resizedRect.y + resizedRect.rows);

  // Нахлёст возможен только с изменяемой сценой: до неё раскладка была
  // согласована, а переселение выше выбирает место, свободное от соседей.
  // Сдвинутые сцены сразу становятся препятствиями для следующих, поэтому
  // итог не зависит от порядка, кроме приоритета в выборе мест.
  for (const placement of placements) {
    if (placement.sceneId === resizedSceneId) continue;
    const current = currentRects.get(placement.sceneId);
    if (!current || !rectsOverlap(current, resizedRect)) continue;

    const obstacles: GridRect[] = [];
    for (const other of placements) {
      if (other.sceneId === placement.sceneId) continue;
      const fallback = currentRects.get(other.sceneId);
      const rect = finalRects.get(other.sceneId) ?? fallback;
      if (!rect) return null;
      obstacles.push(rect);
    }
    // Сначала пробуем уместиться в текущий холст: расширение — крайняя мера.
    const size = { cols: current.cols, rows: current.rows };
    let spot = nearestFreePosition(
      size,
      current,
      obstacles,
      canvasCols,
      canvasRows,
    );
    if (!spot) {
      spot = nearestFreePosition(size, current, obstacles, maxCols, maxRows);
    }
    if (!spot) return { fit: null, reason: 'resize_no_space' };
    const movedRect: SceneRect = {
      sceneId: current.sceneId,
      x: spot.x,
      y: spot.y,
      cols: current.cols,
      rows: current.rows,
    };
    finalRects.set(current.sceneId, movedRect);
    canvasCols = Math.max(canvasCols, movedRect.x + movedRect.cols);
    canvasRows = Math.max(canvasRows, movedRect.y + movedRect.rows);
  }

  const movedSceneIds: string[] = [];
  const nextPlacements = placements.map((placement) => {
    const rect = finalRects.get(placement.sceneId);
    if (!rect || (rect.x === placement.x && rect.y === placement.y)) {
      return placement;
    }
    movedSceneIds.push(placement.sceneId);
    return { sceneId: placement.sceneId, x: rect.x, y: rect.y };
  });

  const changed =
    canvasCols !== location.cols ||
    canvasRows !== location.rows ||
    movedSceneIds.length > 0;
  return {
    fit: {
      location: {
        cols: canvasCols,
        rows: canvasRows,
        placements: nextPlacements,
      },
      changed,
      movedSceneIds,
    },
  };
}
