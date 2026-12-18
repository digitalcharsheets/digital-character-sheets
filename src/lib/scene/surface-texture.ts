import type {
  SceneBackground,
  ScenePrimitiveRole,
  SceneTexture,
} from './model';
import { SCENE_CELL_PX, SCENE_PALETTE } from './palette';

/**
 * ─── LANDMARK: SURFACE TEXTURE ────────────────────────────────────────────
 * Процедурные фактуры поверхностей сцены: чистые данные-описания SVG-паттернов
 * без React и без случайности. Паттерн привязан к клетке (`SCENE_CELL_PX`,
 * `userSpaceOnUse`), поэтому масштаб карты и единицы сетки рисунок не меняют, а
 * повтор детерминирован. Рендереры только подменяют `fill` фигуры на
 * `url(#…-tex-<surface>)`; цвета и обводку по-прежнему задаёт `surfaceStyle`.
 *
 * Фон паттерна — цвет роли/грани/базы из `SCENE_PALETTE`; швы, блики, зерно и
 * штриховка — производные от него (`shadeHex`/`mixHex`), чтобы новая фактура
 * не заводила собственных цветов в обход палитры карты. Грани стен диорамы
 * получают `patternTransform` (изометрия верха и скосы боков), а плоские
 * закрытые стены — диагональный каменный штрих.
 */

/** Поверхности, для которых есть паттерн: роли плоской карты и грани диорамы. */
export type TextureSurface =
  | 'base'
  | 'floor'
  | 'water'
  | 'hazard'
  | 'decor'
  | 'wall'
  | 'wall-top'
  | 'wall-side-x'
  | 'wall-side-y';

/** Роли, которые получают паттерн на замкнутых фигурах. */
export type TextureRoleSurface =
  'floor' | 'water' | 'hazard' | 'decor' | 'wall';

/** Грань экструдированной стены диорамы. */
export type WallFaceKind = 'top' | 'side-x' | 'side-y';

/** Уровень насыщенности рисунка; `off` паттернов не создаёт. */
type TextureLevel = 'soft' | 'strong';

/** Простой дескриптор фигуры внутри паттерна — без JSX и внешних зависимостей. */
export type TextureShape =
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
      opacity?: number;
      rx?: number;
    }
  | {
      kind: 'circle';
      cx: number;
      cy: number;
      r: number;
      fill: string;
      opacity?: number;
    }
  | {
      kind: 'path';
      d: string;
      fill?: string;
      fillOpacity?: number;
      stroke?: string;
      strokeOpacity?: number;
      strokeWidth?: number;
      strokeLinecap?: 'butt' | 'round' | 'square';
      strokeLinejoin?: 'miter' | 'round' | 'bevel';
    };

export interface TexturePatternSpec {
  surface: TextureSurface;
  width: number;
  height: number;
  patternTransform?: string;
  shapes: readonly TextureShape[];
}

export type TextureRenderer = 'flat' | 'diorama';

export interface TexturePatternOptions {
  background: SceneBackground;
  renderer: TextureRenderer;
}

const CELL = SCENE_CELL_PX;
/** Изометрическая плита верха стены: ромб 60° в плоскости пола. */
const ISO_TOP_MATRIX = 'matrix(0.866 0.5 -0.866 0.5 0 0)';
/** Скосы боковых граней: ±30° по вертикали. */
const ISO_SIDE_X_MATRIX = 'matrix(1 0.577 0 1 0 0)';
const ISO_SIDE_Y_MATRIX = 'matrix(1 -0.577 0 1 0 0)';

const WALL_FACE_KINDS: readonly WallFaceKind[] = ['top', 'side-x', 'side-y'];

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Размер в клетках → пиксели viewBox с округлением до сотых. */
function cells(count: number): number {
  return round(count * CELL);
}

/**
 * Затемнение/осветление hex-цвета множителем. Цвет приходит из палитры или
 * presentation и в теории может быть коротким hex (`#fa0`) или не-hex строкой:
 * без нормализации `parseInt` давал NaN и в fill попадал `#fa00NaN`. Для
 * не-hex возвращаем исходную строку — браузер отрисует её как есть.
 */
export function shadeHex(hex: string, factor: number): string {
  const rgb = parseHex(hex);
  if (rgb === null) return hex;
  return formatHex(
    rgb.map((value) => Math.max(0, Math.min(255, Math.round(value * factor)))),
  );
}

/** Линейное смешение двух цветов: `amount` 0 — первый, 1 — второй. */
function mixHex(from: string, to: string, amount: number): string {
  const a = parseHex(from);
  const b = parseHex(to);
  if (a === null || b === null) return from;
  return formatHex(
    a.map((value, index) =>
      Math.max(
        0,
        Math.min(255, Math.round(value + (b[index] - value) * amount)),
      ),
    ),
  );
}

function parseHex(hex: string): number[] | null {
  const raw = hex.trim().replace(/^#/u, '');
  const expanded = /^[0-9a-f]{3}$/iu.test(raw)
    ? raw
        .split('')
        .map((char) => char + char)
        .join('')
    : raw;
  if (!/^[0-9a-f]{6}$/iu.test(expanded)) return null;
  return [0, 2, 4].map((offset) =>
    parseInt(expanded.slice(offset, offset + 2), 16),
  );
}

function formatHex(rgb: number[]): string {
  return `#${rgb.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

/** Подмешать белый (или иной светлый тон палитры) — блик/фаска/зерно. */
function tint(hex: string, amount: number): string {
  return mixHex(hex, SCENE_PALETTE.grid, amount);
}

function rect(
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  opacity?: number,
  rx?: number,
): TextureShape {
  return {
    kind: 'rect',
    x: round(x),
    y: round(y),
    width: round(width),
    height: round(height),
    fill,
    ...(opacity === undefined ? {} : { opacity }),
    ...(rx === undefined ? {} : { rx }),
  };
}

function circle(
  cx: number,
  cy: number,
  r: number,
  fill: string,
  opacity?: number,
): TextureShape {
  return {
    kind: 'circle',
    cx: round(cx),
    cy: round(cy),
    r: round(r),
    fill,
    ...(opacity === undefined ? {} : { opacity }),
  };
}

/** Штриховая линия/волна/трещина: `fill` не задаём — SVG-путь остаётся без заливки. */
function stroke(
  d: string,
  color: string,
  width: number,
  opacity: number,
  linecap: 'butt' | 'round' = 'round',
): TextureShape {
  return {
    kind: 'path',
    d,
    fill: 'none',
    stroke: color,
    strokeWidth: round(width),
    strokeOpacity: opacity,
    strokeLinecap: linecap,
    strokeLinejoin: 'round',
  };
}

/**
 * Диагонали 45° для квадратного тайла: отрезки `x + y = c` внутри квадрата.
 * Соседние тайлы продолжают линию на границе, поэтому штриховка бесшовна.
 */
function diagonalHatch(size: number, step: number): string[] {
  const lines: string[] = [];
  for (let c = step; c < size * 2; c += step) {
    const start = c <= size ? `0 ${round(c)}` : `${round(c - size)} ${size}`;
    const end = c <= size ? `${round(c)} 0` : `${size} ${round(c - size)}`;
    lines.push(`M ${start} L ${end}`);
  }
  return lines;
}

function basePattern(
  background: SceneBackground,
  weight: TextureLevel,
): TexturePatternSpec {
  const paper = background === 'paper';
  const fill = paper ? SCENE_PALETTE.paperBase : SCENE_PALETTE.mapBase;
  const light = paper ? tint(fill, 0.5) : tint(fill, 0.2);
  const dark = paper ? shadeHex(fill, 0.74) : shadeHex(fill, 0.55);
  const size = cells(1);
  const strong = weight === 'strong';
  const shapes: TextureShape[] = [
    rect(0, 0, size, size, fill),
    circle(6, 8, 0.9, light, strong ? 0.4 : 0.24),
    circle(23, 5, 0.7, dark, strong ? 0.36 : 0.22),
    circle(35, 14, 1, light, strong ? 0.38 : 0.22),
    circle(14, 27, 0.8, dark, strong ? 0.42 : 0.26),
    circle(30, 33, 0.9, light, strong ? 0.36 : 0.2),
    circle(9, 37, 0.7, dark, strong ? 0.34 : 0.2),
  ];
  if (strong) {
    shapes.push(
      circle(27, 20, 1.1, dark, 0.42),
      circle(20, 35, 0.8, light, 0.34),
      circle(37, 27, 0.7, dark, 0.34),
      circle(32, 9, 0.6, light, 0.32),
      stroke('M 4 18 L 10 16', light, 0.8, 0.34),
      stroke('M 26 28 L 34 26', dark, 0.8, 0.38),
      stroke('M 12 6 L 18 9', dark, 0.8, 0.3),
      stroke('M 34 36 L 39 33', light, 0.8, 0.32),
    );
  }
  return { surface: 'base', width: size, height: size, shapes };
}

function floorPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.floor;
  const seam = shadeHex(fill, 0.62);
  const bevel = tint(fill, 0.24);
  const speckLight = tint(fill, 0.28);
  const speckDark = shadeHex(fill, 0.58);
  const size = cells(2);
  const strong = weight === 'strong';
  const seamWidth = strong ? 2.2 : 1.4;
  const seamOpacity = strong ? 0.6 : 0.42;
  const bevelOffset = round(seamWidth + 0.8);
  const shapes: TextureShape[] = [
    rect(0, 0, size, size, fill),
    stroke(`M 0 0 H ${size}`, seam, seamWidth, seamOpacity, 'butt'),
    stroke(`M 0 0 V ${size}`, seam, seamWidth, seamOpacity, 'butt'),
    stroke(
      `M 0 ${bevelOffset} H ${size}`,
      bevel,
      strong ? 1 : 0.8,
      strong ? 0.36 : 0.24,
      'butt',
    ),
    stroke(
      `M ${bevelOffset} 0 V ${size}`,
      bevel,
      strong ? 1 : 0.8,
      strong ? 0.36 : 0.24,
      'butt',
    ),
    circle(18, 22, 1.7, speckLight, strong ? 0.4 : 0.24),
    circle(52, 14, 1.3, speckDark, strong ? 0.38 : 0.22),
    circle(64, 48, 1.9, speckLight, strong ? 0.36 : 0.22),
    circle(30, 62, 1.5, speckDark, strong ? 0.36 : 0.2),
  ];
  if (strong) {
    shapes.push(
      circle(70, 72, 1.2, speckDark, 0.34),
      circle(10, 70, 1.4, speckLight, 0.34),
      circle(44, 38, 1.1, speckDark, 0.32),
      stroke('M 22 18 L 29 30 L 24 37 L 31 47', seam, 1.4, 0.56),
      stroke('M 29 30 L 36 28', seam, 1, 0.44),
      stroke('M 54 58 L 61 66 L 58 74', seam, 1.3, 0.5),
    );
  }
  return { surface: 'floor', width: size, height: size, shapes };
}

function waterPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.water;
  const light = tint(fill, 0.45);
  const glint = tint(fill, 0.68);
  const dark = shadeHex(fill, 0.62);
  const width = cells(3.5);
  const height = cells(1.8);
  const strong = weight === 'strong';
  // Волна с периодом 35 px: `T` отражает управляющую точку, поэтому на стыке
  // тайлов (0 и 140) наклон совпадает и рисунок не рвётся.
  const wave = (y: number, amp: number): string =>
    `M 0 ${y} Q 17.5 ${round(y - amp)} 35 ${y} T 70 ${y} T 105 ${y} T 140 ${y}`;
  const waveWidth = strong ? 2.2 : 1.6;
  const shapes: TextureShape[] = [
    rect(0, 0, width, height, fill),
    stroke(wave(12, 8), light, waveWidth, strong ? 0.58 : 0.32),
    stroke(wave(36, 8), dark, waveWidth, strong ? 0.5 : 0.26),
    stroke(wave(60, 8), light, waveWidth, strong ? 0.52 : 0.24),
    stroke(
      'M 18 26 Q 28 22 38 26',
      glint,
      strong ? 2.2 : 1.8,
      strong ? 0.72 : 0.38,
    ),
    stroke(
      'M 86 50 Q 98 46 110 50',
      glint,
      strong ? 2.2 : 1.8,
      strong ? 0.68 : 0.34,
    ),
  ];
  if (strong) {
    shapes.push(
      stroke('M 54 8 Q 64 4 74 8', glint, 2, 0.66),
      stroke('M 116 30 Q 126 26 136 30', glint, 2, 0.62),
      stroke('M 40 64 Q 50 60 60 64', glint, 2, 0.6),
      stroke('M 8 44 Q 14 41 20 44', light, 1.8, 0.42),
      circle(70, 22, 1.4, glint, 0.55),
      circle(128, 58, 1.2, glint, 0.5),
    );
  }
  return { surface: 'water', width, height, shapes };
}

function hazardPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.hazard;
  const stripe = mixHex(
    fill,
    SCENE_PALETTE.hazardEdge,
    weight === 'strong' ? 0.9 : 0.6,
  );
  const edge = shadeHex(fill, 0.55);
  const size = cells(0.8);
  const strong = weight === 'strong';
  const hatch = diagonalHatch(size, size / 2);
  const shapes: TextureShape[] = [
    rect(0, 0, size, size, fill),
    // В Strong под яркой полосой проходит тёмный кант: штриховка читается
    // контрастнее, но остаётся тем же диагональным рисунком.
    ...(strong ? hatch.map((d) => stroke(d, edge, 6.8, 0.5, 'butt')) : []),
    ...hatch.map((d) =>
      stroke(d, stripe, strong ? 4.6 : 4.2, strong ? 0.62 : 0.34, 'butt'),
    ),
  ];
  return { surface: 'hazard', width: size, height: size, shapes };
}

function decorPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.decor;
  const seam = shadeHex(fill, 0.58);
  const bevel = tint(fill, 0.24);
  const grain = tint(fill, 0.26);
  const grainDark = shadeHex(fill, 0.64);
  const nail = tint(fill, 0.48);
  const nailHole = shadeHex(fill, 0.45);
  const width = cells(1);
  const height = cells(1.1);
  const plank = height / 2;
  const strong = weight === 'strong';
  const seamWidth = strong ? 2 : 1.4;
  const seamOpacity = strong ? 0.56 : 0.4;
  const shapes: TextureShape[] = [
    rect(0, 0, width, height, fill),
    // Две доски: шов по краю и посередине, торцы вразбежку (верхний — слева,
    // нижний — по центру), чтобы повтор не читался сеткой.
    stroke(`M 0 0 H ${width}`, seam, seamWidth, seamOpacity, 'butt'),
    stroke(`M 0 ${plank} H ${width}`, seam, seamWidth, seamOpacity, 'butt'),
    stroke(`M 0 0 V ${plank}`, seam, seamWidth, seamOpacity - 0.06, 'butt'),
    stroke(
      `M ${width / 2} ${plank} V ${height}`,
      seam,
      seamWidth,
      seamOpacity - 0.06,
      'butt',
    ),
    stroke(`M 6 7 L 16 7`, grain, 1.2, strong ? 0.46 : 0.3),
    stroke(`M 24 15 L 34 15`, grain, 1.2, strong ? 0.46 : 0.3),
    stroke(`M 7 29 L 15 29`, grain, 1.2, strong ? 0.46 : 0.3),
    stroke(`M 26 37 L 36 37`, grain, 1.2, strong ? 0.46 : 0.3),
    circle(5, 11, strong ? 2 : 1.6, nail, strong ? 0.65 : 0.42),
    circle(35, 33, strong ? 2 : 1.6, nail, strong ? 0.65 : 0.42),
  ];
  if (strong) {
    shapes.push(
      stroke(
        `M 0 ${round(plank + seamWidth / 2 + 0.7)} H ${width}`,
        bevel,
        0.8,
        0.26,
        'butt',
      ),
      stroke(
        `M ${round(width / 2 + seamWidth / 2 + 0.7)} ${plank} V ${height}`,
        bevel,
        0.8,
        0.26,
        'butt',
      ),
      stroke('M 13 4 L 21 4', grainDark, 1.2, 0.42),
      stroke('M 6 38 L 15 38', grainDark, 1.2, 0.42),
      circle(35, 11, 2, nail, 0.65),
      circle(5, 33, 2, nail, 0.65),
      circle(5, 11, 0.8, nailHole, 0.6),
      circle(35, 33, 0.8, nailHole, 0.6),
      circle(35, 11, 0.8, nailHole, 0.6),
      circle(5, 33, 0.8, nailHole, 0.6),
    );
  }
  return { surface: 'decor', width, height, shapes };
}

/** Закрытая стена плоской карты: полупрозрачный каменный штрих по фону стены. */
function wallHatchPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.wall;
  const light = tint(fill, 0.26);
  const dark = shadeHex(fill, 0.58);
  const size = cells(0.8);
  const strong = weight === 'strong';
  const shapes: TextureShape[] = [
    rect(0, 0, size, size, fill),
    ...diagonalHatch(size, size / 2).map((d) =>
      stroke(d, light, strong ? 2 : 1.5, strong ? 0.56 : 0.34, 'butt'),
    ),
  ];
  if (strong) {
    shapes.push(
      ...['M 0 0 L 32 32', 'M 0 16 L 16 32', 'M 16 0 L 32 16'].map((d) =>
        stroke(d, dark, 1.6, 0.55, 'butt'),
      ),
    );
  }
  return { surface: 'wall', width: size, height: size, shapes };
}

/** Верх стены диорамы: плиты с фаской и зерном, в Strong — трещина. */
function wallTopPattern(weight: TextureLevel): TexturePatternSpec {
  const fill = SCENE_PALETTE.wallEdge;
  const seam = shadeHex(fill, 0.64);
  const bevel = tint(fill, 0.26);
  const speckLight = tint(fill, 0.34);
  const speckDark = shadeHex(fill, 0.6);
  const size = cells(1);
  const strong = weight === 'strong';
  const seamWidth = strong ? 2 : 1.5;
  const bevelOffset = round(seamWidth + 0.8);
  const shapes: TextureShape[] = [
    rect(0, 0, size, size, fill),
    stroke(`M 0 0 H ${size}`, seam, seamWidth, strong ? 0.62 : 0.42, 'butt'),
    stroke(`M 0 0 V ${size}`, seam, seamWidth, strong ? 0.62 : 0.42, 'butt'),
    stroke(
      `M 0 ${bevelOffset} H ${size}`,
      bevel,
      strong ? 1 : 0.8,
      strong ? 0.38 : 0.24,
      'butt',
    ),
    stroke(
      `M ${bevelOffset} 0 V ${size}`,
      bevel,
      strong ? 1 : 0.8,
      strong ? 0.38 : 0.24,
      'butt',
    ),
    circle(13, 12, 1.4, speckLight, strong ? 0.38 : 0.26),
    circle(29, 28, 1.6, speckDark, strong ? 0.38 : 0.24),
  ];
  if (strong) {
    shapes.push(
      circle(33, 8, 1.1, speckLight, 0.34),
      circle(8, 33, 1.2, speckDark, 0.36),
      circle(23, 19, 1, speckLight, 0.3),
      stroke('M 10 8 L 16 16 L 13 24 L 20 32', seam, 1.3, 0.54),
      stroke('M 16 16 L 23 14', seam, 1, 0.44),
      stroke('M 28 22 L 34 28 L 32 36', seam, 1, 0.42),
    );
  }
  return {
    surface: 'wall-top',
    width: size,
    height: size,
    patternTransform: ISO_TOP_MATRIX,
    shapes,
  };
}

/** Бок стены диорамы: кладка вразбежку, скос грани задаёт `patternTransform`. */
function wallSidePattern(
  kind: 'side-x' | 'side-y',
  weight: TextureLevel,
): TexturePatternSpec {
  const fill = wallFaceBaseColor(kind);
  const mortar = shadeHex(fill, 0.58);
  const bevel = tint(fill, 0.3);
  const speckLight = tint(fill, 0.36);
  const width = cells(0.8);
  const height = cells(0.4);
  const row = height / 2;
  const strong = weight === 'strong';
  const mortarWidth = strong ? 2.2 : 1.6;
  const bevelY = round(mortarWidth / 2 + 0.8);
  const shapes: TextureShape[] = [
    rect(0, 0, width, height, fill),
    // Два ряда кирпича по 0.4 клетки: горизонтальные швы по краю и середине
    // тайла, вертикальные — вразбежку (верхний ряд слева, нижний по центру).
    stroke(
      `M 0 0 H ${width}`,
      mortar,
      mortarWidth,
      strong ? 0.62 : 0.46,
      'butt',
    ),
    stroke(
      `M 0 ${row} H ${width}`,
      mortar,
      mortarWidth,
      strong ? 0.62 : 0.46,
      'butt',
    ),
    stroke(`M 0 0 V ${row}`, mortar, mortarWidth, strong ? 0.6 : 0.44, 'butt'),
    stroke(
      `M ${width / 2} ${row} V ${height}`,
      mortar,
      mortarWidth,
      strong ? 0.6 : 0.44,
      'butt',
    ),
    stroke(`M 0 ${bevelY} H ${width}`, bevel, 0.8, strong ? 0.34 : 0.2, 'butt'),
    stroke(
      `M 0 ${round(row + bevelY)} H ${width}`,
      bevel,
      0.8,
      strong ? 0.34 : 0.2,
      'butt',
    ),
    circle(24, 4, 0.9, speckLight, strong ? 0.36 : 0.26),
    circle(8, 12, 0.8, speckLight, strong ? 0.34 : 0.24),
  ];
  if (strong) {
    shapes.push(
      circle(14, 5, 0.7, speckLight, 0.32),
      circle(27, 13, 0.8, speckLight, 0.3),
      stroke('M 6 10 L 10 13 L 8 16', mortar, 1, 0.5),
      stroke('M 22 2 L 26 5', mortar, 1, 0.44),
      stroke('M 27 10 L 31 12', bevel, 0.9, 0.34),
    );
  }
  return {
    surface: wallFacePatternSurface(kind),
    width,
    height,
    patternTransform: kind === 'side-x' ? ISO_SIDE_X_MATRIX : ISO_SIDE_Y_MATRIX,
    shapes,
  };
}

/** Грани стен диорамы: верх — изометрическая плита, бока — кладка со скосом. */
function wallFacePattern(
  kind: WallFaceKind,
  weight: TextureLevel,
): TexturePatternSpec {
  if (kind === 'top') return wallTopPattern(weight);
  return wallSidePattern(kind, weight);
}

function textureLevel(texture: SceneTexture): TextureLevel | null {
  return texture === 'soft' || texture === 'strong' ? texture : null;
}

/** `id` паттерна: префикс экземпляра + поверхность, валиден как XML id. */
export function texturePatternId(
  prefix: string,
  surface: TextureSurface,
): string {
  return `${prefix}-tex-${surface}`;
}

export function textureFillUrl(
  prefix: string,
  surface: TextureSurface,
): string {
  return `url(#${texturePatternId(prefix, surface)})`;
}

/** Роль поверхности, которую фактура заливает на замкнутой фигуре. */
export function textureRoleSurface(
  role: ScenePrimitiveRole,
): TextureRoleSurface | null {
  if (role === 'door') return null;
  return role;
}

export function wallFacePatternSurface(
  kind: WallFaceKind,
): 'wall-top' | 'wall-side-x' | 'wall-side-y' {
  if (kind === 'top') return 'wall-top';
  return kind === 'side-x' ? 'wall-side-x' : 'wall-side-y';
}

/** Цвет грани стены без фактуры: тот же, что был у `wallFaceFill` диорамы. */
export function wallFaceBaseColor(kind: WallFaceKind): string {
  if (kind === 'top') return SCENE_PALETTE.wallEdge;
  return shadeHex(SCENE_PALETTE.wallEdge, kind === 'side-x' ? 0.56 : 0.7);
}

/**
 * Набор паттернов сцены в порядке defs: `off` — пусто; плоская карта — база
 * (если фон не `none`) и роли; диорама — ещё и грани стен. `prefix` входит в
 * контракт, чтобы рендерер и тесты строили id одним способом; сами спеки
 * описывают только рисунок.
 */
export function texturePatterns(
  texture: SceneTexture,
  _prefix: string,
  options: TexturePatternOptions,
): TexturePatternSpec[] {
  const weight = textureLevel(texture);
  if (weight === null) return [];
  const specs: TexturePatternSpec[] = [];
  if (options.background !== 'none') {
    specs.push(basePattern(options.background, weight));
  }
  specs.push(
    floorPattern(weight),
    waterPattern(weight),
    hazardPattern(weight),
    decorPattern(weight),
  );
  if (options.renderer === 'flat') {
    specs.push(wallHatchPattern(weight));
    return specs;
  }
  for (const kind of WALL_FACE_KINDS) {
    const spec = wallFacePattern(kind, weight);
    if (spec.surface !== wallFacePatternSurface(kind)) {
      throw new Error(`фактура грани ${kind} не совпала с поверхностью`);
    }
    specs.push(spec);
  }
  return specs;
}

/**
 * `fill` для базовой плиты карты: только при включённой фактуре и видимом
 * фоне; у `none` базы нет, поэтому рендерер оставляет прежний `transparent`.
 */
export function textureBaseFillUrl(
  texture: SceneTexture,
  prefix: string,
  background: SceneBackground,
  _renderer: TextureRenderer,
): string | null {
  if (textureLevel(texture) === null || background === 'none') return null;
  return textureFillUrl(prefix, 'base');
}
