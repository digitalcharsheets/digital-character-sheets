import { SCENE_LIMITS } from '@/lib/scene';

/**
 * ─── LANDMARK: LOCATION CANVAS ─────────────────────────────────────────────
 * Фиксированный холст локации: `cols`/`rows` в клетках. Сцена целиком обязана
 * помещаться в холст (`x + cols <= location.cols`, `y + rows <= location.rows`),
 * поэтому размеры есть и у локации, а не только у сцены. Модуль чистый: его
 * читают модель раскладки, сервис, перенос, `data:upgrade` (своя копия правил
 * в автономном скрипте) и UI.
 *
 * UI ограничивает сторону нового/увеличенного холста 150 клетками, а
 * технический предел 480 остаётся для старых записей, импорта и API: иначе
 * легаси-локации перестали бы открываться и сохраняться.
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

/**
 * Предел стороны холста в UI: ГМ задаёт свой размер до 150×150. Технический
 * `LOCATION_CANVAS_MAX` (480) выше намеренно: старые локации, импорт и API
 * продолжают принимать и отдавать до 480, не теряя существующие данные.
 */
export const LOCATION_CANVAS_CUSTOM_MAX = 150;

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

/**
 * Предел одной стороны в UI: 150 для обычной локации и текущая сторона для
 * легаси-холста больше 150 — такую сторону можно уменьшать, но не увеличивать.
 * Выше технического максимума предел не поднимается.
 */
export function canvasSideLimit(initialSide?: number): number {
  const legacy =
    typeof initialSide === 'number' && Number.isFinite(initialSide)
      ? initialSide
      : 0;
  return Math.min(
    LOCATION_CANVAS_MAX,
    Math.max(LOCATION_CANVAS_CUSTOM_MAX, legacy),
  );
}

/**
 * Допустимая сторона холста из UI: целое 8…`canvasSideLimit(initialSide)`.
 * `initialSide` — сторона редактируемой локации; при создании не передаётся.
 */
export function isCustomCanvasSideValid(
  value: unknown,
  initialSide?: number,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= LOCATION_CANVAS_MIN &&
    value <= canvasSideLimit(initialSide)
  );
}

/** Итог проверки пары сторон холста из формы. */
export type LocationCanvasInputCheck = 'ok' | 'invalid';

/**
 * Проверить пару сторон: создание — 8…150; редактирование — 8…предел стороны,
 * где легаси-сторона больше 150 сохраняется, а новая/увеличенная — ≤150.
 */
export function validateLocationCanvasInput(
  cols: unknown,
  rows: unknown,
  initial?: PartyLocationCanvas | null,
): LocationCanvasInputCheck {
  return isCustomCanvasSideValid(cols, initial?.cols) &&
    isCustomCanvasSideValid(rows, initial?.rows)
    ? 'ok'
    : 'invalid';
}

/** Разобрать текст поля стороны: только целое без знака и дроби; пустое — null. */
export function parseCanvasSideText(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Разобрать пару текстовых полей в числа без проверки диапазона: её делает
 * `validateLocationCanvasInput`. Нужна, чтобы «1», «12.5» и пустое поле не
 * превращались в 0/NaN ещё до проверки.
 */
export function parseLocationCanvasInput(
  colsText: string,
  rowsText: string,
): PartyLocationCanvas | null {
  const cols = parseCanvasSideText(colsText);
  const rows = parseCanvasSideText(rowsText);
  return cols === null || rows === null ? null : { cols, rows };
}

/** Валидная пара сторон совпадает с одним из пресетов 48×32 / 72×48. */
export function isPresetLocationCanvas(cols: number, rows: number): boolean {
  return LOCATION_CANVAS_PRESETS.some(
    (preset) => preset.cols === cols && preset.rows === rows,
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
