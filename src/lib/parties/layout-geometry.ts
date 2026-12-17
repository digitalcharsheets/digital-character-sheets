import { DEFAULT_GRID, type SceneGrid } from '@/lib/scene';

import type {
  LayoutScene,
  PartyLocationRecord,
  PlacementPoint,
} from './layout';

/**
 * ─── LANDMARK: LAYOUT GEOMETRY ─────────────────────────────────────────────
 * Целочисленные проверки, пересечение прямоугольников и подбор свободной
 * позиции для сцены в локации. Вынесено из `layout.ts`, чтобы модель
 * раскладки оставалась в бюджете строк; снаружи доступно через реэкспорт
 * `@/lib/parties/layout` (`@/lib/parties`).
 */

export function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export interface GridRect {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

/**
 * Пересечение прямоугольников в клетках. Сцены, стоящие вплотную (край к
 * краю), не пересекаются: `x + cols` — первый столбец за сценой.
 */
export function rectsOverlap(a: GridRect, b: GridRect): boolean {
  return (
    a.x < b.x + b.cols &&
    b.x < a.x + a.cols &&
    a.y < b.y + b.rows &&
    b.y < a.y + a.rows
  );
}

/**
 * Подобрать свободную позицию для новой сцены в локации. Позиция — левый
 * верхний угол в целых клетках; занятые прямоугольники берутся из
 * `location.scenes`, а их размеры — из `scenes` по `sceneId`.
 *
 * Поиск идёт построчно (сначала меньший `y`, затем меньший `x`), поэтому
 * результат детерминирован и прижат к началу координат. `size` — размер
 * новой сцены (по умолчанию 24×16, как у новой сцены); `area` ограничивает
 * область, в которую сцена должна целиком поместиться, — для локации это её
 * холст `{ cols: location.cols, rows: location.rows }`. Без `area` поиск не
 * ограничен сверху и находит место всегда, пока размер корректен.
 *
 * `null` — места нет (не помещается в `area` или все клетки области заняты)
 * либо расстановка противоречива: ссылка на сцену вне `scenes`, дубль,
 * нецелая позиция или невалидная сетка. Подбирать место поверх повреждённой
 * раскладки нельзя: лучше fail closed, чем предложить пересечение.
 */
export function findFreePlacement(
  location: Pick<PartyLocationRecord, 'scenes'>,
  scenes: readonly LayoutScene[],
  size: Pick<SceneGrid, 'cols' | 'rows'> = DEFAULT_GRID,
  area?: Pick<SceneGrid, 'cols' | 'rows'>,
): PlacementPoint | null {
  if (!isPositiveInteger(size.cols) || !isPositiveInteger(size.rows)) {
    return null;
  }
  if (
    area !== undefined &&
    (!isPositiveInteger(area.cols) || !isPositiveInteger(area.rows))
  ) {
    return null;
  }
  if (area !== undefined && (size.cols > area.cols || size.rows > area.rows)) {
    return null;
  }

  // Дубль id сцены делает геометрию неоднозначной: не угадываем, какая
  // запись имелась в виду.
  const sceneById = new Map<string, LayoutScene>();
  for (const scene of scenes) {
    if (sceneById.has(scene.id)) return null;
    sceneById.set(scene.id, scene);
  }

  const placedSceneIds = new Set<string>();
  const rects: GridRect[] = [];
  for (const placement of location.scenes) {
    if (
      !isNonNegativeInteger(placement.x) ||
      !isNonNegativeInteger(placement.y) ||
      placedSceneIds.has(placement.sceneId)
    ) {
      return null;
    }
    const scene = sceneById.get(placement.sceneId);
    if (!scene) return null;
    if (
      !isPositiveInteger(scene.grid.cols) ||
      !isPositiveInteger(scene.grid.rows)
    ) {
      return null;
    }
    placedSceneIds.add(placement.sceneId);
    rects.push({
      x: placement.x,
      y: placement.y,
      cols: scene.grid.cols,
      rows: scene.grid.rows,
    });
  }

  // Без явной области достаточно рассмотреть строки до нижнего края
  // занятых сцен и столбцы до правого: за ними гарантированно пусто.
  let maxRight = 0;
  let maxBottom = 0;
  for (const rect of rects) {
    maxRight = Math.max(maxRight, rect.x + rect.cols);
    maxBottom = Math.max(maxBottom, rect.y + rect.rows);
  }
  const maxX = area ? area.cols - size.cols : maxRight;
  const maxY = area ? area.rows - size.rows : maxBottom;

  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      const candidate: GridRect = {
        x,
        y,
        cols: size.cols,
        rows: size.rows,
      };
      if (rects.every((rect) => !rectsOverlap(candidate, rect))) {
        return { x, y };
      }
    }
  }
  return null;
}
