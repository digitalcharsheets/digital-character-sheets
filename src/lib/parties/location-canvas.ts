import { SCENE_LIMITS } from '@/lib/scene';

/**
 * ─── LANDMARK: LOCATION CANVAS ─────────────────────────────────────────────
 * Фиксированный холст локации: `cols`/`rows` в клетках. Сцена целиком обязана
 * помещаться в холст (`x + cols <= location.cols`, `y + rows <= location.rows`),
 * поэтому размеры теперь есть и у локации, а не только у сцены. Модуль чистый:
 * его читают модель раскладки, сервис, перенос, `data:upgrade` (своя копия
 * правил в автономном скрипте) и UI-пресеты.
 */

export interface PartyLocationCanvas {
  /** Ширина холста в клетках. */
  cols: number;
  /** Высота холста в клетках. */
  rows: number;
}

/** Короткий алиас для кода сцен/переноса; форма та же. */
export type LocationCanvas = PartyLocationCanvas;

/** Пресет холста для UI: форма без подписи, текст берётся из i18n. */
export type LocationCanvasPreset = PartyLocationCanvas;

/** Дефолтный холст новой локации и легаси-входов без `cols`/`rows`. */
export const DEFAULT_LOCATION_CANVAS: PartyLocationCanvas = {
  cols: 48,
  rows: 32,
};

/** Пресеты холста: 48×32 (дефолт) и 72×48. */
export const LOCATION_CANVAS_PRESETS: readonly LocationCanvasPreset[] = [
  DEFAULT_LOCATION_CANVAS,
  { cols: 72, rows: 48 },
];

export const LOCATION_CANVAS_MIN = SCENE_LIMITS.locationCanvasMin;
export const LOCATION_CANVAS_MAX = SCENE_LIMITS.locationCanvasMax;

/** Одна сторона холста: целое 8…480. */
export function isValidLocationCanvasSize(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= LOCATION_CANVAS_MIN &&
    value <= LOCATION_CANVAS_MAX
  );
}

export function isValidLocationCanvas(
  value: unknown,
): value is PartyLocationCanvas {
  return (
    typeof value === 'object' &&
    value !== null &&
    isValidLocationCanvasSize((value as PartyLocationCanvas).cols) &&
    isValidLocationCanvasSize((value as PartyLocationCanvas).rows)
  );
}

/** Прямоугольник размещённой сцены в клетках холста: позиция плюс размер сцены. */
export interface CanvasSceneRect {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

/**
 * Холст для легаси-записей без `cols`/`rows` (party v3 и экспорт 5.0–5.2):
 * `max(48, bboxCols)` × `max(32, bboxRows)` по размещённым сценам, пустая
 * локация — 48×32. `null` — прямоугольники битые или bbox не влезает в предел
 * 480: клампить нельзя, иначе сцена окажется за холстом или поверх соседа.
 */
export function legacyLocationCanvas(
  rects: readonly CanvasSceneRect[],
): PartyLocationCanvas | null {
  let cols = DEFAULT_LOCATION_CANVAS.cols;
  let rows = DEFAULT_LOCATION_CANVAS.rows;
  for (const rect of rects) {
    if (
      !Number.isInteger(rect.x) ||
      rect.x < 0 ||
      !Number.isInteger(rect.y) ||
      rect.y < 0 ||
      !Number.isInteger(rect.cols) ||
      rect.cols < 1 ||
      !Number.isInteger(rect.rows) ||
      rect.rows < 1
    ) {
      return null;
    }
    cols = Math.max(cols, rect.x + rect.cols);
    rows = Math.max(rows, rect.y + rect.rows);
  }
  if (!isValidLocationCanvasSize(cols) || !isValidLocationCanvasSize(rows)) {
    return null;
  }
  return { cols, rows };
}
