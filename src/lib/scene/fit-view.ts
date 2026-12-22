import { dioramaCurveContours, dioramaWorldContours } from './diorama-curves';
import { LABEL_EDGE_PAD } from './label-layout';
import type { ScenePrimitive, SceneShapePrimitive } from './model';
import { OCCLUSION } from './occlusion';
import { primitiveBounds } from './ops/edit';
import { SCENE_CELL_PX } from './palette';
import {
  estimateLabelWidth,
  type SceneRenderModel,
  type SceneRenderToken,
} from './render-model';
import { skewProjectPoint } from './skew';
import { strokeContentPad } from './surface-style';
import { applyMatrix, decomposeSceneMatrix } from './transform';
import { activeSceneMatrix } from './world-geometry';

/**
 * ─── LANDMARK: SCENE FIT VIEW ──────────────────────────────────────────────
 * Авто-кадр по занятому месту для просмотровых поверхностей (ТВ, просмотр
 * сцены, GM-превью): кадр строится по видимому контенту, а не по всей сетке.
 * Здесь только чистая геометрия: content-bounds статики и токенов, проекция
 * скоса, расчёт `viewBox` с маржой/минимальным кадром/аспектом и ключ сброса
 * гибрида. Состояние гибрида («токены расширяют, но не сжимают») живёт в
 * `useSceneFitFrame`; рендереры и поверхности только передают `fit`.
 *
 * Единицы — пиксели viewBox: 1 клетка = `SCENE_CELL_PX` = 40 px. Маржа —
 * минимум 1 клетка (40 px) с каждой стороны, плюс safety pad 6 px на обводки
 * и округления; у фигур с `width` половина обводки сверх safety pad входит в
 * content-bounds (иначе толстая стена у края кадра обрезалась бы). Токены
 * входят в bounds квадратом клетки, кольцами (HP/ход/скрытость) и подписью:
 * консервативно, чтобы подпись у нижнего края не обрезалась.
 *
 * Пустой контент → `null`: вызывающий код падает обратно на полную сетку.
 * Дефолт рендереров (`fit` не передан = `grid`) этот модуль не задействует.
 */

const CELL = SCENE_CELL_PX;
/**
 * Геометрия плоских подписей и токенов повторяет `scene-svg.tsx` /
 * `scene-token-layer.tsx`: кадр обязан покрывать ровно то, что рисуется, а
 * вынести константы из рендереров в lib можно только вместе с их правкой.
 */
const TOKEN_LABEL_FONT = CELL * 0.26;
const ZONE_LABEL_FONT = CELL * 0.24;
const MARKER_LABEL_FONT = CELL * 0.3;
const MARKER_LETTER_SPACING = CELL * 0.04;
const TOKEN_LABEL_HALO = CELL * 0.03;
/** Внешний радиус HP-кольца: база + 0.12 клетки + половина обводки 0.14. */
const TOKEN_RING_RADIUS_CELLS = 0.19;
/** Внешний радиус пунктирного кольца скрытого токена: 0.26 + 0.12/2. */
const HIDDEN_RING_RADIUS_CELLS = 0.32;
/** Подпись токена по умолчанию стоит под кружком на 0.3 клетки ниже базы. */
const TOKEN_LABEL_DROP_CELLS = 0.3;

export interface FitBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type SceneFitMode = 'grid' | 'content';

export interface SceneFitOptions {
  /** `grid` (дефолт) — прежний полный кадр; `content` — авто-кадр. */
  fit?: SceneFitMode;
  /** Аспект контейнера для вписывания (ТВ — 4/3); без него кадр по контенту. */
  fitAspect?: number;
  /** Маржа вокруг контента; по умолчанию 1 клетка (40 px). */
  marginPx?: number;
  /** Минимальный кадр по каждой стороне; по умолчанию 6 клеток (240 px). */
  minSpanPx?: number;
}

export interface FitViewInput extends SceneFitOptions {
  bounds: FitBounds | null;
}

/** Content-bounds раздельно: статика задаёт базу гибрида, токены расширяют. */
export interface SceneContentBounds {
  static: FitBounds | null;
  dynamic: FitBounds | null;
}

/** Маржа по умолчанию: 1 клетка viewBox с каждой стороны. */
const FIT_MARGIN_PX = CELL;
/** Минимальный кадр: 6×6 клеток, чтобы маленький контент не раздувался. */
const FIT_MIN_SPAN_PX = CELL * 6;
/** Запас под обводки/округления: 0.15 клетки = 6 px. */
const FIT_SAFETY_PAD_PX = CELL * 0.15;

const LABEL_HEIGHT_RATIO = OCCLUSION.labelHeightRatio;

function emptyBounds(): FitBounds {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
}

function addRect(
  bounds: FitBounds,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): void {
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(maxY)
  ) {
    return;
  }
  bounds.minX = Math.min(bounds.minX, minX);
  bounds.minY = Math.min(bounds.minY, minY);
  bounds.maxX = Math.max(bounds.maxX, maxX);
  bounds.maxY = Math.max(bounds.maxY, maxY);
}

function addPoint(bounds: FitBounds, x: number, y: number): void {
  addRect(bounds, x, y, x, y);
}

function finiteBounds(bounds: FitBounds): FitBounds | null {
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return null;
  }
  return bounds;
}

function addTextRect(
  bounds: FitBounds,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
  pad: number,
): void {
  const halfWidth = width / 2 + pad;
  const halfHeight = height / 2 + pad;
  addRect(
    bounds,
    centerX - halfWidth,
    centerY - halfHeight,
    centerX + halfWidth,
    centerY + halfHeight,
  );
}

/**
 * Зона-подпись рисуется горизонтально в центре мирового AABB фигуры — и у
 * фигуры с матрицей тоже (поворот текста в плоскую карту не переносится).
 */
function addZoneLabelBounds(bounds: FitBounds, primitive: SceneShapePrimitive) {
  if (!primitive.label) return;
  const box = primitiveBounds(primitive);
  const centerX = (box.x + box.w / 2) * CELL;
  const centerY = (box.y + box.h / 2) * CELL;
  const width = estimateLabelWidth(primitive.label, ZONE_LABEL_FONT);
  addTextRect(
    bounds,
    centerX,
    centerY,
    width,
    ZONE_LABEL_FONT * LABEL_HEIGHT_RATIO,
    LABEL_EDGE_PAD,
  );
}

/** Текстовая метка: без матрицы — горизонтально, с матрицей — повёрнута/масштабирована. */
function addMarkerLabelBounds(
  bounds: FitBounds,
  primitive: Extract<ScenePrimitive, { kind: 'label' }>,
): void {
  const size = primitive.size ?? 1;
  const fontSize = MARKER_LABEL_FONT * size;
  const letterSpacing = MARKER_LETTER_SPACING * size;
  const matrix = activeSceneMatrix(primitive);
  // Мировая рамка метки (её использует прижатие к краям и разводка) входит в
  // кадр всегда — даже если реальный текст короче оценки.
  const worldBox = primitiveBounds(primitive);
  addRect(
    bounds,
    worldBox.x * CELL,
    worldBox.y * CELL,
    (worldBox.x + worldBox.w) * CELL,
    (worldBox.y + worldBox.h) * CELL,
  );
  if (!matrix) {
    const width = estimateLabelWidth(primitive.text, fontSize, letterSpacing);
    addTextRect(
      bounds,
      primitive.x * CELL,
      primitive.y * CELL,
      width,
      fontSize * LABEL_HEIGHT_RATIO,
      LABEL_EDGE_PAD,
    );
    return;
  }
  const anchor = applyMatrix(matrix, primitive);
  const parts = decomposeSceneMatrix(matrix);
  const scaleX = Math.abs(parts.scaleX);
  const scaleY = Math.abs(parts.scaleY);
  // Кегль и шаг несут `scaleY`, горизонтальный масштаб — в transform; оценка
  // ширины линейна по кеглю, поэтому итог — ширина при базовом кегле × scaleX.
  const width =
    estimateLabelWidth(primitive.text, fontSize, letterSpacing) * scaleX;
  const height = fontSize * LABEL_HEIGHT_RATIO * scaleY;
  const halfWidth = width / 2 + LABEL_EDGE_PAD;
  const halfHeight = height / 2 + LABEL_EDGE_PAD;
  const angle = (parts.angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const halfX = cos * halfWidth + sin * halfHeight;
  const halfY = sin * halfWidth + cos * halfHeight;
  const anchorX = anchor.x * CELL;
  const anchorY = anchor.y * CELL;
  addRect(
    bounds,
    anchorX - halfX,
    anchorY - halfY,
    anchorX + halfX,
    anchorY + halfY,
  );
}

/** База токена: те же радиусы, что в `scene-token-layer.tsx`. */
function tokenBaseRadius(size: number): number {
  if (size >= 3) return CELL * 1.15;
  if (size === 2) return CELL * 0.8;
  return CELL * 0.4;
}

/**
 * Токен в плоском кадре: квадрат клетки, внешнее кольцо (HP или маркер
 * скрытости) и подпись под кружком. Подпись может переехать над токеном у
 * нижнего края, но кадр сам включает её нижний бокс с маржой, поэтому
 * перенос не срабатывает; на всякий случай бокс берётся с запасом.
 */
function addTokenBounds(
  bounds: FitBounds,
  token: SceneRenderToken,
  tokenLabelFont: number,
): void {
  const x = token.x * CELL;
  const y = token.y * CELL;
  addRect(bounds, x, y, x + token.size * CELL, y + token.size * CELL);
  const cx = (token.x + token.size / 2) * CELL;
  const cy = (token.y + token.size / 2) * CELL;
  const radius = tokenBaseRadius(token.size);
  const outerRadius =
    radius +
    (token.visible ? TOKEN_RING_RADIUS_CELLS : HIDDEN_RING_RADIUS_CELLS) * CELL;
  addRect(
    bounds,
    cx - outerRadius,
    cy - outerRadius,
    cx + outerRadius,
    cy + outerRadius,
  );
  const below = cy + radius + TOKEN_LABEL_DROP_CELLS * CELL;
  const pad = LABEL_EDGE_PAD + TOKEN_LABEL_HALO;
  const width = estimateLabelWidth(token.label, tokenLabelFont);
  addRect(
    bounds,
    cx - width / 2 - pad,
    below - tokenLabelFont * LABEL_HEIGHT_RATIO - pad,
    cx + width / 2 + pad,
    below + tokenLabelFont * 0.3 + pad,
  );
}

function addShapeBounds(
  bounds: FitBounds,
  primitive: SceneShapePrimitive,
): void {
  const box = primitiveBounds(primitive);
  // `strokeContentPad` уже вычитает safety pad: суммарно кадр отступает от
  // геометрии на max(margin + safetyPad, margin + половина обводки).
  const pad = strokeContentPad(primitive);
  addRect(
    bounds,
    box.x * CELL - pad,
    box.y * CELL - pad,
    (box.x + box.w) * CELL + pad,
    (box.y + box.h) * CELL + pad,
  );
}

/**
 * Content-bounds плоской карты в пикселях viewBox, раздельно статика и
 * токены. Статика: фигуры (с учётом матриц и половины обводки `width`-фигур)
 * и все подписи, кроме подписей токенов; динамика: видимые в модели токены.
 *
 * `tokenLabelFont` — кегль подписей токенов в единицах viewBox: по умолчанию
 * 0.26 клетки (редактор, превью, локации); экран игроков передаёт 0.32
 * клетки (D18), и кадр обязан покрывать более крупные подписи.
 */
export function flatContentBounds(
  scene: SceneRenderModel,
  options: { tokenLabelFont?: number } = {},
): SceneContentBounds {
  const tokenLabelFont = options.tokenLabelFont ?? TOKEN_LABEL_FONT;
  const staticBounds = emptyBounds();
  const dynamicBounds = emptyBounds();
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      addMarkerLabelBounds(staticBounds, primitive);
      continue;
    }
    addShapeBounds(staticBounds, primitive);
    addZoneLabelBounds(staticBounds, primitive);
  }
  for (const token of scene.tokens) {
    addTokenBounds(dynamicBounds, token, tokenLabelFont);
  }
  return {
    static: finiteBounds(staticBounds),
    dynamic: finiteBounds(dynamicBounds),
  };
}

/** Максимальное растяжение обводки матрицей скоса: sqrt(2) — с запасом. */
const SKEW_STROKE_SCALE = Math.SQRT2;

/** Углы плоского прямоугольника (px viewBox) в системе скоса. */
function addProjectedRect(bounds: FitBounds, rect: FitBounds): void {
  const corners: ReadonlyArray<[number, number]> = [
    [rect.minX, rect.minY],
    [rect.maxX, rect.minY],
    [rect.maxX, rect.maxY],
    [rect.minX, rect.maxY],
  ];
  for (const [x, y] of corners) {
    const point = skewProjectPoint(x, y);
    addPoint(bounds, point.x, point.y);
  }
}

/** Точки фигуры в плоских клетках (без проекции скоса). */
function flatShapePoints(primitive: SceneShapePrimitive): Array<{
  x: number;
  y: number;
}> {
  switch (primitive.kind) {
    case 'rect':
      return [
        { x: primitive.x, y: primitive.y },
        { x: primitive.x + primitive.w, y: primitive.y },
        { x: primitive.x + primitive.w, y: primitive.y + primitive.h },
        { x: primitive.x, y: primitive.y + primitive.h },
      ];
    case 'ellipse': {
      const points: Array<{ x: number; y: number }> = [];
      const steps = 48;
      for (let index = 0; index < steps; index += 1) {
        const angle = (Math.PI * 2 * index) / steps;
        points.push({
          x: primitive.cx + primitive.rx * Math.cos(angle),
          y: primitive.cy + primitive.ry * Math.sin(angle),
        });
      }
      return points;
    }
    case 'polygon':
    case 'polyline':
      return primitive.points;
    case 'arc':
    case 'path':
      return (dioramaCurveContours(primitive) ?? []).flatMap(
        (contour) => contour.points,
      );
  }
}

/**
 * Точные (не консервативные) content-bounds скоса: проецируются фактические
 * точки геометрии, а не плоский AABB. Раньше кадр брался как проекция
 * плоского прямоугольника — для октогона/круга/диагонали он в 1.4–1.7 раза
 * больше реальной проекции, и скос на ТВ выглядел мельче диорамы. Подписи
 * меток/зон проецируются по своим плоским рамкам (аффинная проекция
 * прямоугольника точна); токены — квадрат клетки, кольцо (сэмплы) и подпись.
 * Толщина обводки добавляется в проекции с запасом `sqrt(2)`.
 */
export function skewContentBounds(
  scene: SceneRenderModel,
  options: { tokenLabelFont?: number } = {},
): SceneContentBounds {
  const tokenLabelFont = options.tokenLabelFont ?? TOKEN_LABEL_FONT;
  const staticBounds = emptyBounds();
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      const box = emptyBounds();
      addMarkerLabelBounds(box, primitive);
      addProjectedRect(staticBounds, box);
      continue;
    }
    const world = dioramaWorldContours(primitive);
    const points = world
      ? world.flatMap((contour) => contour.points)
      : flatShapePoints(primitive);
    const geometry = emptyBounds();
    for (const point of points) {
      const projected = skewProjectPoint(point.x * CELL, point.y * CELL);
      addPoint(geometry, projected.x, projected.y);
    }
    const finite = finiteBounds(geometry);
    if (finite) {
      const pad = strokeContentPad(primitive) * SKEW_STROKE_SCALE;
      addRect(
        staticBounds,
        finite.minX - pad,
        finite.minY - pad,
        finite.maxX + pad,
        finite.maxY + pad,
      );
    }
    if (primitive.label) {
      const labelBox = emptyBounds();
      addZoneLabelBounds(labelBox, primitive);
      addProjectedRect(staticBounds, labelBox);
    }
  }
  const dynamicBounds = emptyBounds();
  for (const token of scene.tokens) {
    const x = token.x * CELL;
    const y = token.y * CELL;
    addProjectedRect(dynamicBounds, {
      minX: x,
      minY: y,
      maxX: x + token.size * CELL,
      maxY: y + token.size * CELL,
    });
    const cx = (token.x + token.size / 2) * CELL;
    const cy = (token.y + token.size / 2) * CELL;
    const radius =
      tokenBaseRadius(token.size) +
      (token.visible ? TOKEN_RING_RADIUS_CELLS : HIDDEN_RING_RADIUS_CELLS) *
        CELL;
    for (let index = 0; index < 24; index += 1) {
      const angle = (Math.PI * 2 * index) / 24;
      const projected = skewProjectPoint(
        cx + radius * Math.cos(angle),
        cy + radius * Math.sin(angle),
      );
      addPoint(dynamicBounds, projected.x, projected.y);
    }
    const below =
      cy + tokenBaseRadius(token.size) + TOKEN_LABEL_DROP_CELLS * CELL;
    const pad = LABEL_EDGE_PAD + TOKEN_LABEL_HALO;
    const width = estimateLabelWidth(token.label, tokenLabelFont);
    addProjectedRect(dynamicBounds, {
      minX: cx - width / 2 - pad,
      minY: below - tokenLabelFont * LABEL_HEIGHT_RATIO - pad,
      maxX: cx + width / 2 + pad,
      maxY: below + tokenLabelFont * 0.3 + pad,
    });
  }
  return {
    static: finiteBounds(staticBounds),
    dynamic: finiteBounds(dynamicBounds),
  };
}

/**
 * Объединение bounds; `null`-элементы и пустые рамки игнорируются. Если
 * первый аргумент уже покрывает остальные, возвращается он же: гибридный хук
 * сравнивает кадр по ссылке и не перезапускает эффект, пока токены внутри.
 */
export function unionFitBounds(
  ...bounds: Array<FitBounds | null | undefined>
): FitBounds | null {
  const union = emptyBounds();
  let first: FitBounds | null = null;
  for (const item of bounds) {
    if (!item) continue;
    if (first === null) first = item;
    addRect(union, item.minX, item.minY, item.maxX, item.maxY);
  }
  const result = finiteBounds(union);
  if (!result) return null;
  if (
    first !== null &&
    first.minX === result.minX &&
    first.minY === result.minY &&
    first.maxX === result.maxX &&
    first.maxY === result.maxY
  ) {
    return first;
  }
  return result;
}

/**
 * Ключ сброса гибрида: id сцены, вид (кадр разный у flat/skew/diorama) и
 * подпись статических bounds (не `rev`). Вид в ключе обязателен: при
 * переключении flat↔skew на одном экземпляре гибрид иначе сохранил бы
 * старый кадр для сцены только с токенами (`static: none`).
 */
export function fitFrameKey(
  sceneId: string,
  staticBounds: FitBounds | null,
  view: 'flat' | 'skew' | 'diorama' = 'flat',
): string {
  if (!staticBounds) return `${sceneId}|${view}|static:none`;
  const round = (value: number) => Math.round(value * 100) / 100;
  return `${sceneId}|${view}|static:${round(staticBounds.minX)},${round(
    staticBounds.minY,
  )},${round(staticBounds.maxX)},${round(staticBounds.maxY)}`;
}

interface FittedFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Кадр вокруг bounds: маржа 1 клетка + safety pad, минимум 6×6 клеток,
 * затем вписывание в `fitAspect`. Расширение до аспекта/минимума идёт от
 * центра контента, поэтому запас вокруг контента не уменьшается.
 */
function fittedFrame({
  bounds,
  marginPx = FIT_MARGIN_PX,
  minSpanPx = FIT_MIN_SPAN_PX,
  fitAspect,
}: FitViewInput): FittedFrame | null {
  if (!bounds) return null;
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return null;
  }
  const margin = Number.isFinite(marginPx)
    ? Math.max(0, marginPx)
    : FIT_MARGIN_PX;
  const minSpan = Number.isFinite(minSpanPx)
    ? Math.max(0, minSpanPx)
    : FIT_MIN_SPAN_PX;
  const spanX = Math.max(0, bounds.maxX - bounds.minX);
  const spanY = Math.max(0, bounds.maxY - bounds.minY);
  let width = Math.max(spanX + 2 * (margin + FIT_SAFETY_PAD_PX), minSpan);
  let height = Math.max(spanY + 2 * (margin + FIT_SAFETY_PAD_PX), minSpan);
  const aspect =
    fitAspect !== undefined && Number.isFinite(fitAspect) && fitAspect > 0
      ? fitAspect
      : null;
  if (aspect !== null) {
    if (width / height < aspect) width = height * aspect;
    else if (width / height > aspect) height = width / aspect;
  }
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * `viewBox` авто-кадра строкой `"x y w h"` с округлением до сотых; `null` —
 * контента нет, вызывающий падает обратно на полную сетку.
 */
export function fitViewBox(input: FitViewInput): string | null {
  const frame = fittedFrame(input);
  if (!frame) return null;
  return `${round2(frame.x)} ${round2(frame.y)} ${round2(frame.width)} ${round2(
    frame.height,
  )}`;
}

/**
 * Аспект кадра `ширина/высота` (для рамки просмотрщика). Считается по тому же
 * кадру, что и `fitViewBox`: минимальный кадр и `fitAspect` уже учтены.
 */
export function fitFrameAspect(input: FitViewInput): number | null {
  const frame = fittedFrame(input);
  if (!frame) return null;
  return frame.width / frame.height;
}
