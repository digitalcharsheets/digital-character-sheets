/**
 * Проверка геометрии по сетке 0.5 и контекст допуска старых значений.
 * Вынесено из `validation/index.ts`, чтобы основной разбор сцены не перевалил
 * бюджет строк; здесь только арифметика сетки и сбор допуска.
 */
import type { SceneRecord } from '../model';

/** Поля геометрии, для которых допускается совпадение с сохранённым значением. */
export type GeometryField = 'x' | 'y' | 'w' | 'h' | 'cx' | 'cy' | 'rx' | 'ry';

export type GeometryAllowance = Record<GeometryField, ReadonlySet<number>>;

export interface GeometryContext {
  /**
   * Чтение с диска: файлы сцены, записанные без точной проверки шага, могут
   * содержать координаты вне сетки 0.5. Их нельзя отправлять в карантин:
   * сцена остаётся читаемой, пока её не пересохранят.
   */
  lenient: boolean;
  /**
   * Значения уже сохранённой сцены: неизменённая legacy-геометрия переживает
   * PATCH (в том числе tokens-only), а новые координаты вне сетки отклоняются.
   */
  allowance: GeometryAllowance | null;
}

export interface SceneParseOptions {
  /** Только для чтения с диска (`normalizeSceneRecord`), не для записи. */
  lenientGeometry?: boolean;
  /** Текущая запись сцены, относительно которой проверяется PATCH. */
  legacy?: SceneRecord;
}

function emptyAllowance(): Record<GeometryField, Set<number>> {
  return {
    x: new Set(),
    y: new Set(),
    w: new Set(),
    h: new Set(),
    cx: new Set(),
    cy: new Set(),
    rx: new Set(),
    ry: new Set(),
  };
}

function remember(
  allowance: Record<GeometryField, Set<number>>,
  field: GeometryField,
  value: number,
): void {
  allowance[field].add(value);
}

function rememberPoint(
  allowance: Record<GeometryField, Set<number>>,
  point: { x: number; y: number },
): void {
  remember(allowance, 'x', point.x);
  remember(allowance, 'y', point.y);
}

/** Собрать значения геометрии уже сохранённой сцены для допуска при PATCH. */
export function buildGeometryAllowance(
  scene: SceneRecord | undefined,
): GeometryAllowance | null {
  if (!scene) return null;
  const allowance = emptyAllowance();
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      rememberPoint(allowance, primitive);
      continue;
    }
    if (primitive.kind === 'rect') {
      remember(allowance, 'x', primitive.x);
      remember(allowance, 'y', primitive.y);
      remember(allowance, 'w', primitive.w);
      remember(allowance, 'h', primitive.h);
      continue;
    }
    if (primitive.kind === 'ellipse') {
      remember(allowance, 'cx', primitive.cx);
      remember(allowance, 'cy', primitive.cy);
      remember(allowance, 'rx', primitive.rx);
      remember(allowance, 'ry', primitive.ry);
      continue;
    }
    // Точная геометрия v7 (`arc`/`path`) вне шага 0.5 законна всегда, поэтому
    // допуск legacy-значений ей не нужен.
    if (primitive.kind === 'arc' || primitive.kind === 'path') continue;
    for (const point of primitive.points) rememberPoint(allowance, point);
    if (primitive.kind === 'polygon' && primitive.holes) {
      for (const ring of primitive.holes) {
        for (const point of ring) rememberPoint(allowance, point);
      }
    }
  }
  for (const token of scene.tokens) rememberPoint(allowance, token);
  return allowance;
}

export function geometryContext(
  options: SceneParseOptions | undefined,
): GeometryContext {
  return {
    lenient: options?.lenientGeometry === true,
    allowance: buildGeometryAllowance(options?.legacy),
  };
}

/** Значение кратно половине клетки; нечисловое сюда не проходит. */
export function isHalfStep(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value * 2);
}

/** Токены ставятся с шагом 0.25 клетки (сцена и стены — 0.5). */
export function isQuarterStep(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value * 4);
}

/** Поле принимается, если оно на сетке, прочитано с диска или не менялось. */
export function acceptsField(
  value: unknown,
  field: GeometryField,
  ctx: GeometryContext,
): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (ctx.lenient || isHalfStep(value)) return true;
  return ctx.allowance?.[field].has(value) === true;
}

/** Координата в пределах `0…max`, с шагом 0.5 (или legacy-допуском). */
export function coordinateInRange(
  value: unknown,
  max: number,
  field: GeometryField,
  ctx: GeometryContext,
): value is number {
  return (
    typeof value === 'number' &&
    value >= 0 &&
    value <= max &&
    acceptsField(value, field, ctx)
  );
}

/**
 * Координата токена: шаг 0.25, но старые значения (0.5, legacy вне сетки)
 * принимаются как есть — сохранённые сцены не ломаются. Для PATCH неизменённое
 * legacy-значение проходит через тот же allowance, что и у фигур.
 */
export function tokenCoordinateInRange(
  value: unknown,
  max: number,
  field: GeometryField,
  ctx: GeometryContext,
): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < 0 || value > max) return false;
  if (ctx.lenient || isQuarterStep(value)) return true;
  return ctx.allowance?.[field].has(value) === true;
}

/** Число в диапазоне `min…max` без требования сетки (координаты эллипса). */
export function numberInRange(
  value: unknown,
  min: number,
  max: number,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

/** Размер 0.5…max с шагом 0.5; для прямоугольников. */
export function snappedExtent(
  value: unknown,
  max: number,
  field: GeometryField,
  ctx: GeometryContext,
): value is number {
  return (
    typeof value === 'number' &&
    value >= 0.5 &&
    value <= max &&
    acceptsField(value, field, ctx)
  );
}

/**
 * Положительный размер эллипса: диапазон 0.5…max проверяется здесь, а шаг —
 * по габаритной рамке (`ellipseOnGrid`). Так эллипс, вписанный в протяжку с
 * углами на сетке 0.5, имеет законные четвертные `rx`/`ry`/`cx`/`cy`.
 */
export function extentInRange(value: unknown, max: number): value is number {
  return numberInRange(value, 0.5, max);
}

/**
 * Эллипс лежит на сетке, если на ней лежат углы его габаритной рамки
 * (`cx ± rx`, `cy ± ry`), либо если каждое поле совпало с сохранённым
 * legacy-значением. Второй путь нужен, чтобы PATCH существующей сцены с
 * координатами вне сетки не ломался, пока мастер не исправит геометрию.
 */
export function ellipseOnGrid(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  ctx: GeometryContext,
): boolean {
  const cornersSnapped =
    isHalfStep(cx - rx) &&
    isHalfStep(cx + rx) &&
    isHalfStep(cy - ry) &&
    isHalfStep(cy + ry);
  if (cornersSnapped) return true;
  return (
    acceptsField(cx, 'cx', ctx) &&
    acceptsField(cy, 'cy', ctx) &&
    acceptsField(rx, 'rx', ctx) &&
    acceptsField(ry, 'ry', ctx)
  );
}
