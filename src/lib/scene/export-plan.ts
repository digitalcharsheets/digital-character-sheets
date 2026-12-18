import type { SceneBackground } from './model';
import { SCENE_PALETTE } from './palette';
import type { SceneRenderModel } from './render-model';

/**
 * ─── LANDMARK: SCENE EXPORT PLAN ──────────────────────────────────────────
 * Чистая часть экспорта сцены (G5.2): что экспортируем, как называется файл,
 * какие токены скрыты, какой размер у PNG и на каком фоне его рисовать.
 * DOM/Canvas живут в `@/components/scene/scene-export`; здесь нет ни одного
 * браузерного API, поэтому план, имена и расчёт размеров тестируются в node.
 *
 * Экспортируется **текущий вид** (flat/skew/diorama) уже отрендеренного SVG:
 * фон, сетка, фактуры, подписи и стили приходят из рендера, а не собираются
 * заново — так экспорт не расходится с тем, что мастер видит на экране.
 * Скрытые GM-токены (`visible: false`) в файл не попадают; HP рисуется
 * рендером только при `showHp` (см. `scene-export.ts`).
 */

export const SCENE_EXPORT_VIEWS = ['flat', 'skew', 'diorama'] as const;
export type SceneExportView = (typeof SCENE_EXPORT_VIEWS)[number];

export const SCENE_EXPORT_FORMATS = ['svg', 'png'] as const;
export type SceneExportFormat = (typeof SCENE_EXPORT_FORMATS)[number];

/**
 * Семейство шрифтов standalone-SVG: Inter/Manrope, если установлены локально
 * (в приложении они подключены через next/font и в файл не встраиваются),
 * иначе системный sans-serif. В PNG-растеризации через `<img>` внешние
 * шрифты всё равно недоступны, поэтому фолбэк — то же семейство.
 */
export const SCENE_EXPORT_FONT_FAMILY =
  "'Inter', 'Manrope', system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Запасное имя, если после санитизации ничего не осталось. */
export const SCENE_EXPORT_FALLBACK_NAME = 'scene';
/** Максимальная длина части имени сцены в имени файла (без `-view.ext`). */
export const SCENE_EXPORT_NAME_MAX = 64;
/** Предел длины подписи/title (как имя сцены). */
export const SCENE_EXPORT_TITLE_MAX = 80;

/** Масштаб PNG по умолчанию: 2× от viewBox (960×640 → 1920×1280). */
export const SCENE_EXPORT_DEFAULT_PNG_SCALE = 2;
export const SCENE_EXPORT_MIN_PNG_SCALE = 0.25;
export const SCENE_EXPORT_MAX_PNG_SCALE = 8;
/** Потолок стороны PNG: выше 4096 px канвас/память браузера уже рискованны. */
export const SCENE_EXPORT_MAX_PNG_DIMENSION = 4096;
/** Потолок площади PNG (16 Мп) — страховка от «канвас пуст» на мобильных. */
export const SCENE_EXPORT_MAX_PNG_PIXELS = 16_000_000;

/** Значения опции фона PNG: цвет сцены, прозрачный или любой CSS-цвет. */
export const SCENE_EXPORT_BACKGROUND_SCENE = 'scene';
export const SCENE_EXPORT_BACKGROUND_TRANSPARENT = 'transparent';

export type SceneExportErrorCode =
  | 'invalid-input'
  | 'invalid-svg'
  | 'unsafe-svg'
  | 'dom-unavailable'
  | 'rasterize-failed'
  | 'canvas-unavailable'
  | 'encode-failed'
  | 'invalid-background'
  | 'invalid-scale'
  | 'aborted'
  | 'download-failed';

/** Ошибка экспорта с машинным кодом: UI показывает её по `reason`/i18n. */
export class SceneExportError extends Error {
  readonly code: SceneExportErrorCode;

  constructor(code: SceneExportErrorCode, message: string) {
    super(message);
    this.name = 'SceneExportError';
    this.code = code;
  }
}

/** Отмена экспорта (AbortSignal): UI не показывает ошибку и не качает файл. */
export function isSceneExportAbort(error: unknown): boolean {
  return error instanceof SceneExportError && error.code === 'aborted';
}

/** Разобранный `viewBox` SVG в пикселях viewBox. */
export interface SceneExportViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** План экспорта: вид, формат, имя файла и состав токенов. */
export interface SceneExportPlan {
  view: SceneExportView;
  format: SceneExportFormat;
  /** Подпись/title: имя сцены или явный `title` (≤80). */
  title: string;
  /** `{scene}-{view}.{svg|png}` после санитизации. */
  filename: string;
  /** Скрытые GM-токены: их элементы и подписи вырезаются из SVG. */
  hiddenTokenIds: string[];
  /** Видимые токены: только они остаются в экспорте. */
  visibleTokenIds: string[];
}

export interface SceneExportPlanInput {
  scene: Pick<SceneRenderModel, 'name' | 'tokens'>;
  view: SceneExportView;
  format: SceneExportFormat;
  /** Явный заголовок/имя файла вместо `scene.name`. */
  title?: string;
}

function isOneOf<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return (
    typeof value === 'string' && (values as readonly string[]).includes(value)
  );
}

/**
 * Санитизация части имени файла: убираем разделители путей, управляющие
 * символы и запрещённые в Windows символы, схлопываем пробелы в `_`,
 * обрезаем до 64 символов, снимаем точки/подчёркивания/дефисы по краям.
 * Кириллица сохраняется (современные ОС и браузеры её принимают); пустой
 * результат заменяется на `scene`; зарезервированные имена Windows
 * (`CON`, `NUL`, `COM1`…) получают суффикс `_`.
 */
export function sanitizeSceneExportName(value: string): string {
  const cleaned = String(value ?? '')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');
  let safe = cleaned.slice(0, SCENE_EXPORT_NAME_MAX).replace(/[._-]+$/g, '');
  if (safe === '') return SCENE_EXPORT_FALLBACK_NAME;
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe)) safe = `${safe}_`;
  return safe;
}

/**
 * Имя файла `{scene}-{view}.{svg|png}`. Вид и формат проверяются: опечатка
 * не должна давать файл с чужим расширением.
 */
export function sceneExportFileName(
  name: string,
  view: SceneExportView,
  format: SceneExportFormat,
): string {
  if (!isOneOf(SCENE_EXPORT_VIEWS, view)) {
    throw new SceneExportError(
      'invalid-input',
      `unknown export view: ${String(view)}`,
    );
  }
  if (!isOneOf(SCENE_EXPORT_FORMATS, format)) {
    throw new SceneExportError(
      'invalid-input',
      `unknown export format: ${String(format)}`,
    );
  }
  return `${sanitizeSceneExportName(name)}-${view}.${format}`;
}

/** Заголовок экспорта: явный `title` (если непустой), иначе имя сцены; ≤80. */
export function resolveSceneExportTitle(name: string, title?: string): string {
  const source =
    typeof title === 'string' && title.trim() !== '' ? title : name;
  const trimmed = String(source ?? '')
    .trim()
    .slice(0, SCENE_EXPORT_TITLE_MAX)
    .trimEnd();
  return trimmed === '' ? SCENE_EXPORT_FALLBACK_NAME : trimmed;
}

/** План экспорта: вид, формат, имя файла, скрытые и видимые токены. */
export function planSceneExport(input: SceneExportPlanInput): SceneExportPlan {
  if (!isOneOf(SCENE_EXPORT_VIEWS, input.view)) {
    throw new SceneExportError(
      'invalid-input',
      `unknown export view: ${String(input.view)}`,
    );
  }
  if (!isOneOf(SCENE_EXPORT_FORMATS, input.format)) {
    throw new SceneExportError(
      'invalid-input',
      `unknown export format: ${String(input.format)}`,
    );
  }
  const title = resolveSceneExportTitle(input.scene.name, input.title);
  const hiddenTokenIds: string[] = [];
  const visibleTokenIds: string[] = [];
  for (const token of input.scene.tokens) {
    if (token.visible === false) hiddenTokenIds.push(token.id);
    else visibleTokenIds.push(token.id);
  }
  return {
    view: input.view,
    format: input.format,
    title,
    filename: sceneExportFileName(title, input.view, input.format),
    hiddenTokenIds,
    visibleTokenIds,
  };
}

/**
 * Разобрать `viewBox` вида `x y w h` (через пробелы/запятые). Только
 * конечные числа, ширина и высота > 0; иначе `null` — вызывающий код решает,
 * можно ли взять размеры из `width`/`height` или сетки.
 */
export function parseSceneExportViewBox(
  value: string | null | undefined,
): SceneExportViewBox | null {
  if (typeof value !== 'string') return null;
  const parts = value
    .trim()
    .split(/[\s,]+/)
    .filter((part) => part !== '');
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((number) => !Number.isFinite(number))) return null;
  const [x, y, width, height] = numbers;
  if (!(width > 0) || !(height > 0)) return null;
  return { x, y, width, height };
}

export interface PngRasterSize {
  /** Итоговые пиксели канваса (≥1, в пределах `maxDimension`/`maxPixels`). */
  width: number;
  height: number;
  /** Фактически применённый масштаб (может быть меньше запрошенного). */
  scale: number;
}

export interface PngRasterSizeOptions {
  /** Желаемый масштаб; по умолчанию 2×. */
  scale?: number;
  /** Потолок стороны; по умолчанию 4096. */
  maxDimension?: number;
  /** Потолок площади; по умолчанию 16 Мп. */
  maxPixels?: number;
}

/**
 * Размер PNG: `viewBox × scale`, но не больше 4096 px по стороне и 16 Мп по
 * площади. Слишком большой viewBox/масштаб не роняет экспорт, а уменьшает
 * растеризацию (масштаб — рекомендация, а не гарантия). `scale` вне
 * диапазона 0.25…8 поджимается; нечисловой/≤0 — `invalid-scale`.
 */
export function pngRasterSize(
  viewBox: SceneExportViewBox,
  options: PngRasterSizeOptions = {},
): PngRasterSize {
  if (
    !Number.isFinite(viewBox.width) ||
    !Number.isFinite(viewBox.height) ||
    viewBox.width <= 0 ||
    viewBox.height <= 0
  ) {
    throw new SceneExportError(
      'invalid-input',
      'viewBox must have positive size',
    );
  }
  const requested =
    options.scale === undefined
      ? SCENE_EXPORT_DEFAULT_PNG_SCALE
      : options.scale;
  if (
    typeof requested !== 'number' ||
    !Number.isFinite(requested) ||
    requested <= 0
  ) {
    throw new SceneExportError(
      'invalid-scale',
      'PNG scale must be a positive number',
    );
  }
  const maxDimension =
    options.maxDimension === undefined
      ? SCENE_EXPORT_MAX_PNG_DIMENSION
      : options.maxDimension;
  const maxPixels =
    options.maxPixels === undefined
      ? SCENE_EXPORT_MAX_PNG_PIXELS
      : options.maxPixels;
  if (
    !Number.isFinite(maxDimension) ||
    maxDimension <= 0 ||
    !Number.isFinite(maxPixels) ||
    maxPixels <= 0
  ) {
    throw new SceneExportError('invalid-input', 'PNG limits must be positive');
  }
  let effective = Math.min(
    SCENE_EXPORT_MAX_PNG_SCALE,
    Math.max(SCENE_EXPORT_MIN_PNG_SCALE, requested),
  );
  effective = Math.min(
    effective,
    maxDimension / viewBox.width,
    maxDimension / viewBox.height,
    Math.sqrt(maxPixels / (viewBox.width * viewBox.height)),
  );
  const sizeOf = (scale: number) => ({
    width: Math.max(1, Math.round(viewBox.width * scale)),
    height: Math.max(1, Math.round(viewBox.height * scale)),
  });
  let { width, height } = sizeOf(effective);
  // Округление может вывести за потолок на 1 px — поджимаем масштаб, пока
  // размеры не войдут в ограничения (цикл ограничен, т.к. 0.98^n → 0).
  for (let guard = 0; guard < 128; guard += 1) {
    if (
      width <= maxDimension &&
      height <= maxDimension &&
      width * height <= maxPixels
    ) {
      break;
    }
    effective *= 0.98;
    ({ width, height } = sizeOf(effective));
  }
  return {
    width: Math.min(width, Math.floor(maxDimension)),
    height: Math.min(height, Math.floor(maxDimension)),
    scale: Math.round(effective * 10000) / 10000,
  };
}

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTION_COLOR_RE = /^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.%,\s/+-]+\)$/i;
const NAMED_COLOR_RE = /^[a-z]{3,20}$/i;

/**
 * Фон PNG. `'scene'` (по умолчанию) — цвет сцены: `paperBase` для бумаги,
 * `mapBase` для камня, `null` (прозрачный) для `background: 'none'`.
 * `'transparent'` — без заливки. Любой другой CSS-цвет (`#hex`, `rgb()`,
 * `hsl()`, именованный) проверяется и заливается; мусор — `invalid-background`.
 *
 * SVG-экспорт фон не добавляет: его рисует сам рендер (карта/подложка), а
 * прозрачность `background: 'none'` сохраняется как есть.
 */
export function resolveExportBackground(
  background: SceneBackground,
  option?: string,
): string | null {
  if (option === undefined || option === SCENE_EXPORT_BACKGROUND_SCENE) {
    if (background === 'none') return null;
    return background === 'paper'
      ? SCENE_PALETTE.paperBase
      : SCENE_PALETTE.mapBase;
  }
  const value = option.trim();
  if (value === SCENE_EXPORT_BACKGROUND_TRANSPARENT) return null;
  if (
    HEX_COLOR_RE.test(value) ||
    FUNCTION_COLOR_RE.test(value) ||
    NAMED_COLOR_RE.test(value)
  ) {
    return value;
  }
  throw new SceneExportError(
    'invalid-background',
    `unsupported PNG background: ${String(option)}`,
  );
}
