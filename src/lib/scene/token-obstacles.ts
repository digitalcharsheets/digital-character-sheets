import { OCCLUSION } from './occlusion';

/**
 * ─── LANDMARK: LABEL × TOKEN OBSTACLES ────────────────────────────────────
 * Чистая геометрия обхода токенов подписями зон/меток: рамки с зазором,
 * выход за кадр, наложение на габарит токена с допуском и минимальный сдвиг
 * подписи от препятствия. Вынесено из `label-layout`, чтобы модуль раскладки
 * оставался в бюджете строк; публичные `labelBoxesCollide`/`labelBoxesOverlap`
 * реэкспортирует `label-layout`.
 *
 * Габарит токена задаёт рендерер (клетка/карточка + кольца): у flat —
 * `tokenObstacleBox` (`scene-token-layer`), у диорамы — `dioramaTokenObstacle`
 * (`diorama`). Подписи самих токенов препятствия игнорируют: они привязаны к
 * своему токену и раскладываются первыми (приоритет 0/1).
 */

export interface BoxBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface FrameBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Размеры подготовленной подписи относительно её координаты. */
export interface LabelBoxMetrics {
  width: number;
  top: number;
  bottom: number;
}

export type ClearanceDirection = 'up' | 'down' | 'right' | 'left';

const FRAME_EPSILON = 0.01;

/**
 * Порог наложения подписи на габарит токена, единицы viewBox: касание в
 * пределах 1 ед. (меньше пикселя на ТВ) не повод двигать подпись и рисовать
 * выноску — иначе «THE GLASS CANYON» на Bridge сдвигалась на 0.25 ед. и
 * получала выноску через собственный текст.
 */
const OBSTACLE_OVERLAP_EPSILON = 1;

/** Рамка подписи по координате её якоря и метрикам строки. */
export function labelBoxAt(
  metrics: LabelBoxMetrics,
  x: number,
  y: number,
): BoxBounds {
  return {
    left: x - metrics.width / 2,
    right: x + metrics.width / 2,
    top: y - metrics.top,
    bottom: y + metrics.bottom,
  };
}

/** Рамка целиком внутри кадра (без кадра — всегда да). */
export function labelBoxInFrame(
  box: BoxBounds,
  frame: FrameBounds | null,
): boolean {
  if (!frame) return true;
  if (
    !Number.isFinite(frame.minX) ||
    !Number.isFinite(frame.minY) ||
    !Number.isFinite(frame.maxX) ||
    !Number.isFinite(frame.maxY)
  ) {
    return true;
  }
  return (
    box.left >= frame.minX - FRAME_EPSILON &&
    box.right <= frame.maxX + FRAME_EPSILON &&
    box.top >= frame.minY - FRAME_EPSILON &&
    box.bottom <= frame.maxY + FRAME_EPSILON
  );
}

/** Пересечение рамок подписей с зазором `gap` (по умолчанию 4 px). */
export function labelBoxesCollide(
  first: BoxBounds,
  second: BoxBounds,
  gap: number = OCCLUSION.labelGap,
): boolean {
  return (
    first.left < second.right + gap &&
    second.left < first.right + gap &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

/** Пересечение рамок без зазора (для проверки «наложений нет» в тестах). */
export function labelBoxesOverlap(
  first: BoxBounds,
  second: BoxBounds,
): boolean {
  return labelBoxesCollide(first, second, 0);
}

/** Подпись реально наложена на габарит токена (пересечение в обеих осях > 1 ед.). */
export function labelHitsObstacle(
  obstacle: BoxBounds,
  box: BoxBounds,
): boolean {
  const overlapX =
    Math.min(obstacle.right, box.right) - Math.max(obstacle.left, box.left);
  const overlapY =
    Math.min(obstacle.bottom, box.bottom) - Math.max(obstacle.top, box.top);
  return (
    overlapX > OBSTACLE_OVERLAP_EPSILON && overlapY > OBSTACLE_OVERLAP_EPSILON
  );
}

/**
 * Минимальный сдвиг подписи в одном направлении, пока она не освободится от
 * препятствий (рамок уже разведённых подписей и габаритов токенов). Нужен,
 * когда якорь зоны/метки попал на токен: шаги разводки (высота строки,
 * ширина подписи) перепрыгивают узкие зазоры и уводят подпись далеко, а
 * clearance ставит её сразу за ближайшим препятствием. `null` — сдвига нет
 * (подпись у якоря уже свободна или выйти из-под препятствий не вышло).
 */
export function clearanceShift(
  metrics: LabelBoxMetrics,
  anchor: { x: number; y: number },
  blockers: readonly BoxBounds[],
  gap: number,
  direction: ClearanceDirection,
): { x: number; y: number } | null {
  const halfWidth = metrics.width / 2;
  let x = anchor.x;
  let y = anchor.y;
  for (let step = 0; step <= blockers.length; step += 1) {
    const box = labelBoxAt(metrics, x, y);
    const hits = blockers.filter((blocker) =>
      labelBoxesCollide(blocker, box, gap),
    );
    if (hits.length === 0) break;
    // Зазор `gap` нужен и по вертикали: подпись, поставленная вплотную, при
    // округлении координат/кегля в разметке даёт касание-наложение.
    if (direction === 'up') {
      y = Math.min(
        ...hits.map((blocker) => blocker.top - metrics.bottom - gap),
      );
    } else if (direction === 'down') {
      y = Math.max(
        ...hits.map((blocker) => blocker.bottom + metrics.top + gap),
      );
    } else if (direction === 'right') {
      x = Math.max(...hits.map((blocker) => blocker.right + gap + halfWidth));
    } else {
      x = Math.min(...hits.map((blocker) => blocker.left - gap - halfWidth));
    }
  }
  if (x === anchor.x && y === anchor.y) return null;
  const finalBox = labelBoxAt(metrics, x, y);
  if (blockers.some((blocker) => labelBoxesCollide(blocker, finalBox, gap))) {
    return null;
  }
  return { x, y };
}
