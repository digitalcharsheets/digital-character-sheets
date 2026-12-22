import {
  DIORAMA_CELL_PX,
  dioramaPrimitivePoints,
  dioramaWallObjects,
  isoProject,
  projectCell,
  type DioramaPoint,
  type DioramaWallObject,
} from './diorama-world';
import {
  fitViewBox,
  unionFitBounds,
  type FitBounds,
  type SceneContentBounds,
  type SceneFitOptions,
} from './fit-view';
import {
  DIORAMA_LABEL_MAX_WIDTH,
  LABEL_LINE_HEIGHT_RATIO,
  LABEL_TEXT_PAD,
  layoutLabels,
  wrapLabelForKind,
  type LabelBox,
  type LabelFrame,
  type LabelRequest,
} from './label-layout';
import type { ScenePrimitive } from './model';
import { primitiveBounds } from './ops/edit';
import { SCENE_PALETTE } from './palette';
import type { SceneRenderModel, SceneRenderToken } from './render-model';
import { strokeContentPad } from './surface-style';
import { applyMatrix, decomposeSceneMatrix } from './transform';
import { activeSceneMatrix } from './world-geometry';

export {
  DIORAMA_CELL_PX,
  DIORAMA_WALL_DASH_STROKE,
  dioramaPrimitiveContours,
  dioramaPrimitivePoints,
  isoProject,
} from './diorama-world';
export type {
  DioramaContour,
  DioramaPoint,
  DioramaWallDash,
  DioramaWallDashEdge,
  DioramaWallFace,
  DioramaWallFaceKind,
  DioramaWallObject,
} from './diorama-world';

/**
 * ─── LANDMARK: DIORAMA PROJECTION ─────────────────────────────────────────
 * Чистая изометрическая проекция сцены для ТВ-диорамы: фиксированная камера
 * 30°, одна высота стен (константа v1; экструдируются все wall-фигуры),
 * координаты — в пикселях viewBox. Мировые контуры/сэмплы и экструзия стен
 * живут в `diorama-world.ts`: здесь — токены, объекты, кадр и подписи.
 * Вход — только `SceneRenderModel` (allowlist-вид), без чтения `SceneRecord`
 * и без состояния; рендер `DioramaSvg` только раскладывает готовые точки по
 * слоям. Детерминизм: порядок примитивов сохраняется, сортировка — по
 * глубине x+y и id, точки округляются при выводе в SVG.
 */
/** Маржа вокруг проекции, чтобы подписи и пол не упирались в край кадра. */
const VIEW_MARGIN = DIORAMA_CELL_PX * 0.35;
/** Запас под подпись объекта: текст может выходить за его проекцию. */
const LABEL_MARGIN = DIORAMA_CELL_PX * 0.9;
const TOKEN_LABEL_FONT = DIORAMA_CELL_PX * 0.42;
const LABEL_FONT = DIORAMA_CELL_PX * 0.3;
const ZONE_LABEL_FONT = DIORAMA_CELL_PX * 0.26;
const LABEL_LETTER_SPACING = DIORAMA_CELL_PX * 0.04;

/** Сетка пола в изометрии: все линии от края до края, один path. */
export function dioramaGridPath(cols: number, rows: number): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const segment = (a: DioramaPoint, b: DioramaPoint) =>
    `M ${round(a.x)} ${round(a.y)} L ${round(b.x)} ${round(b.y)}`;
  const parts: string[] = [];
  for (let x = 0; x <= cols; x += 1) {
    parts.push(segment(isoProject(x, 0), isoProject(x, rows)));
  }
  for (let y = 0; y <= rows; y += 1) {
    parts.push(segment(isoProject(0, y), isoProject(cols, y)));
  }
  return parts.join(' ');
}

export interface DioramaRing {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  strokeWidth: number;
}

/** Геометрия стендика: эллиптическая база, кольца, карточка, подписи. */
export interface DioramaTokenGeometry {
  base: DioramaRing;
  hp: DioramaRing;
  turn: DioramaRing;
  card: {
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
  };
  initials: { x: number; y: number; fontSize: number };
  label: { x: number; y: number; fontSize: number };
}

export interface DioramaTokenObject {
  kind: 'token';
  id: string;
  depth: number;
  token: SceneRenderToken;
  geometry: DioramaTokenGeometry;
}

export type DioramaObject = DioramaWallObject | DioramaTokenObject;

function tokenRadius(size: number): number {
  if (size >= 3) return DIORAMA_CELL_PX * 1.15;
  if (size === 2) return DIORAMA_CELL_PX * 0.8;
  return DIORAMA_CELL_PX * 0.4;
}

/**
 * Стендик токена. База и кольца лежат на полу (z=0), карточка приподнята на
 * 0.05 клетки и всегда экранно-вертикальна; подпись — отдельный билборд под
 * базой. Кольцо хода лежит внутри базы, у её обода, а HP — снаружи базы:
 * раньше turn перекрывал 42 % толщины HP-обода и при HP mid сливался с ним.
 * Размеры повторяют макет, но считаются от `DIORAMA_CELL_PX`, а не от
 * константы прототипа.
 */
function dioramaTokenGeometry(token: SceneRenderToken): DioramaTokenGeometry {
  const radius = tokenRadius(token.size);
  const baseRadius = radius + DIORAMA_CELL_PX * 0.12;
  const center = isoProject(token.x + token.size / 2, token.y + token.size / 2);
  const ring = (radiusPx: number, strokeWidth: number): DioramaRing => ({
    cx: center.x,
    cy: center.y,
    rx: radiusPx * Math.SQRT2 * Math.cos(Math.PI / 6),
    ry: radiusPx * Math.SQRT2 * 0.5,
    strokeWidth,
  });
  const cardWidth = radius * 2;
  const cardHeight = radius * 2 * 1.25;
  const cardBottom = center.y - DIORAMA_CELL_PX * 0.05;
  return {
    base: ring(baseRadius, DIORAMA_CELL_PX * 0.03),
    hp: ring(baseRadius + DIORAMA_CELL_PX * 0.08, DIORAMA_CELL_PX * 0.12),
    turn: ring(baseRadius - DIORAMA_CELL_PX * 0.08, DIORAMA_CELL_PX * 0.06),
    card: {
      x: center.x - cardWidth / 2,
      y: cardBottom - cardHeight,
      width: cardWidth,
      height: cardHeight,
      radius: DIORAMA_CELL_PX * 0.1,
    },
    initials: {
      x: center.x,
      y: cardBottom - cardHeight / 2,
      fontSize: Math.min(radius * 1.05, DIORAMA_CELL_PX * 0.8),
    },
    label: {
      x: center.x,
      y: center.y + baseRadius * Math.SQRT2 * 0.5 + DIORAMA_CELL_PX * 0.38,
      fontSize: TOKEN_LABEL_FONT,
    },
  };
}

/**
 * Объекты диорамы в порядке отрисовки: стены (призмы рёбер и кубы вершин,
 * уже мировые и с экструзией) и видимые токены, отсортированные по глубине
 * x+y, при равенстве — по id (детерминизм без зависимости от порядка
 * вставки). Скрытые токены не попадают в объекты и не влияют даже на кадр:
 * allowlist-контракт не должен раскрывать их число.
 */
export function dioramaObjects(scene: SceneRenderModel): DioramaObject[] {
  const objects: DioramaObject[] = dioramaWallObjects(scene);
  for (const token of scene.tokens) {
    if (!token.visible) continue;
    objects.push({
      kind: 'token',
      id: token.id,
      depth: token.x + token.size / 2 + token.y + token.size / 2,
      token,
      geometry: dioramaTokenGeometry(token),
    });
  }
  objects.sort((left, right) => {
    if (left.depth !== right.depth) return left.depth - right.depth;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return objects;
}

/**
 * Габарит стендика для обхода подписей зон и меток: карточка плюс внешние
 * кольца базы и HP (если он показан). Кольцо хода лежит внутри базы и габарит
 * не расширяет; подпись токена разводится отдельно как обычная подпись
 * (приоритет 0/1), поэтому её здесь нет.
 */
export function dioramaTokenObstacle(object: DioramaTokenObject): LabelBox {
  const { base, hp, card } = object.geometry;
  const hasHp = Boolean(object.token.showHp && object.token.presentation.hp);
  let left = card.x;
  let right = card.x + card.width;
  let top = card.y;
  let bottom = card.y + card.height;
  for (const ring of hasHp ? [base, hp] : [base]) {
    left = Math.min(left, ring.cx - ring.rx - ring.strokeWidth / 2);
    right = Math.max(right, ring.cx + ring.rx + ring.strokeWidth / 2);
    top = Math.min(top, ring.cy - ring.ry - ring.strokeWidth / 2);
    bottom = Math.max(bottom, ring.cy + ring.ry + ring.strokeWidth / 2);
  }
  return { left, right, top, bottom };
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function addPoint(bounds: Bounds, point: DioramaPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

/** Блок подписи после переноса/усечения: ширина строки и высота строк. */
interface DioramaTextBlock {
  width: number;
  height: number;
}

/**
 * Рамка подписи для кадра: тот же перенос/лимит строк, что у раскладки, на
 * базовом кегле (без уменьшения). Если раскладка потом уменьшит кегль, её
 * блок будет не больше посчитанного — кадр остаётся консервативным.
 */
function dioramaLabelBlock(
  text: string,
  fontSize: number,
  letterSpacing: number,
  kind: 'label' | 'zone' | 'token',
): DioramaTextBlock {
  const wrapped = wrapLabelForKind(
    text,
    fontSize,
    letterSpacing,
    DIORAMA_LABEL_MAX_WIDTH,
    kind,
  );
  return {
    width: wrapped.width,
    height: wrapped.lines.length * fontSize * LABEL_LINE_HEIGHT_RATIO,
  };
}

function addTextBox(
  bounds: Bounds,
  anchor: DioramaPoint,
  block: DioramaTextBlock,
): void {
  // По вертикали остаётся прежний запас LABEL_MARGIN (одна строка до 36 px в
  // него помещается), по горизонтали он расширяется до половины ширины
  // строки, а по вертикали — до половины блока строк: длинная подпись у края
  // иначе обрезается viewBox'ом. Именно две угловые точки: изменять общий
  // bounds на ±margin на каждой подписи нельзя — поля складывались бы и кадр
  // распухал от числа меток.
  const halfWidth = Math.max(LABEL_MARGIN, block.width / 2 + LABEL_TEXT_PAD);
  const halfHeight = Math.max(LABEL_MARGIN, block.height / 2 + LABEL_TEXT_PAD);
  addPoint(bounds, {
    x: anchor.x - halfWidth,
    y: anchor.y - halfHeight,
  });
  addPoint(bounds, {
    x: anchor.x + halfWidth,
    y: anchor.y + halfHeight,
  });
}

function addPrimitiveBounds(bounds: Bounds, primitive: ScenePrimitive): void {
  // Подписи (метки и зоны) добавляет `dioramaLabels`: им нужна ширина текста,
  // а не фиксированный квадрат. Здесь только геометрия.
  if (primitive.kind === 'label') return;
  // Все wall-фигуры экструдируются: их верх и торцы добавят объекты, а на
  // полу стен нет, поэтому плоские точки контура в кадр не идут.
  if (primitive.role === 'wall') return;
  // У фигуры с матрицей точки уже включают все мировые контуры, дырки тоже;
  // без матрицы дырки полигона обходятся отдельно, чтобы identity-кадр
  // совпадал с прежним до последнего пикселя.
  for (const point of dioramaPrimitivePoints(primitive))
    addPoint(bounds, point);
  if (
    primitive.kind === 'polygon' &&
    primitive.holes &&
    !activeSceneMatrix(primitive)
  ) {
    for (const hole of primitive.holes) {
      for (const point of hole) addPoint(bounds, projectCell(point));
    }
  }
}

function addObjectBounds(bounds: Bounds, object: DioramaObject): void {
  if (object.kind === 'wall') {
    for (const face of object.faces) {
      for (const point of face.points) addPoint(bounds, point);
    }
    return;
  }
  const { base, hp, turn, card, label } = object.geometry;
  for (const ring of [base, hp, turn]) {
    addPoint(bounds, { x: ring.cx - ring.rx, y: ring.cy - ring.ry });
    addPoint(bounds, { x: ring.cx + ring.rx, y: ring.cy + ring.ry });
  }
  addPoint(bounds, { x: card.x, y: card.y });
  addPoint(bounds, { x: card.x + card.width, y: card.y + card.height });
  addTextBox(
    bounds,
    { x: label.x, y: label.y },
    dioramaLabelBlock(object.token.label, label.fontSize, 0, 'token'),
  );
}

/**
 * `viewBox` полной сетки диорамы: сетка, содержимое пола, стены и видимые
 * стендики с подписями плюс маржа. Скрытые токены не влияют на кадр — иначе
 * их наличие угадывалось бы по пустому полю. Это дефолт рендерера и fallback
 * авто-кадра при пустом контенте.
 */
function fullDioramaViewBox(scene: SceneRenderModel): string {
  const bounds: Bounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
  const { cols, rows } = scene.grid;
  for (const [x, y] of [
    [0, 0],
    [cols, 0],
    [cols, rows],
    [0, rows],
  ] as const) {
    addPoint(bounds, isoProject(x, y));
  }
  for (const primitive of scene.primitives) {
    addPrimitiveBounds(bounds, primitive);
  }
  for (const object of dioramaObjects(scene)) {
    addObjectBounds(bounds, object);
  }
  for (const label of dioramaLabels(scene)) {
    addTextBox(
      bounds,
      { x: label.x, y: label.y },
      dioramaLabelBlock(
        label.text,
        label.fontSize,
        label.letterSpacing ?? 0,
        label.kind === 'label' ? 'label' : 'zone',
      ),
    );
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  const x = round(bounds.minX - VIEW_MARGIN);
  const y = round(bounds.minY - VIEW_MARGIN);
  const width = round(bounds.maxX - bounds.minX + VIEW_MARGIN * 2);
  const height = round(bounds.maxY - bounds.minY + VIEW_MARGIN * 2);
  return `${x} ${y} ${width} ${height}`;
}

export interface DioramaContentBoundsOptions {
  /** Готовые объекты рендера: `DioramaSvg` строит их один раз за рендер. */
  objects?: readonly DioramaObject[];
  /** Готовые подписи верхнего слоя (метки/зоны), если уже посчитаны. */
  labels?: readonly DioramaLabel[];
}

export interface DioramaViewBoxOptions extends SceneFitOptions {
  /**
   * Гибридный кадр из `useSceneFitFrame`; `null` — контента нет, нужен
   * fallback на полную сетку. Без поля кадр считается по content-bounds.
   */
  frame?: FitBounds | null;
}

/**
 * `viewBox` диорамы. Без `fit:'content'` возвращает прежний кадр полной
 * сетки байт-в-байт. С `fit:'content'` — авто-кадр по занятому месту: стены,
 * пол, фигуры, подписи и видимые стендики с маржой 1 клетка, минимальным
 * кадром 6×6 клеток и вписыванием в `fitAspect`; пустой контент — fallback
 * на полную сетку.
 */
export function dioramaViewBox(
  scene: SceneRenderModel,
  options: DioramaViewBoxOptions = {},
): string {
  if (options.fit !== 'content') return fullDioramaViewBox(scene);
  if (options.frame === null) return fullDioramaViewBox(scene);
  const content =
    options.frame === undefined ? dioramaContentBounds(scene) : null;
  const bounds =
    options.frame ?? unionFitBounds(content?.static, content?.dynamic);
  if (!bounds) return fullDioramaViewBox(scene);
  return (
    fitViewBox({
      bounds,
      marginPx: options.marginPx,
      minSpanPx: options.minSpanPx,
      fitAspect: options.fitAspect,
    }) ?? fullDioramaViewBox(scene)
  );
}

/**
 * Дуга HP для кольца стендика: начинается сверху и идёт по часовой стрелке
 * на долю `ratio`. Раньше прогресс рисовался `strokeDasharray` + `pathLength`
 * на `<ellipse>`; браузеры по-разному трактуют `pathLength` у эллипса, из-за
 * чего дуга выходила короче и «рогами» вместо кольца. Явный path в экранных
 * координатах даёт одинаковую дугу во всех браузерах; полный круг рисует
 * вызывающий код обычным `<ellipse>`.
 */
export function dioramaHpArcPath(ring: DioramaRing, ratio: number): string {
  const clamped = Math.max(0, Math.min(1, ratio));
  const round = (value: number) => Math.round(value * 100) / 100;
  const steps = Math.max(8, Math.ceil(48 * clamped));
  const commands: string[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = -Math.PI / 2 + Math.PI * 2 * clamped * (index / steps);
    const x = ring.cx + ring.rx * Math.cos(angle);
    const y = ring.cy + ring.ry * Math.sin(angle);
    commands.push(`${index === 0 ? 'M' : 'L'} ${round(x)} ${round(y)}`);
  }
  return commands.join(' ');
}

/**
 * Подпись-«билборд» всегда поверх геометрии (D14). Якорь — центр bounds
 * фигуры в проекции, как у плоской карты; у метки с матрицей — мировой образ
 * её точки (текст остаётся горизонтальным, поворот в диораму не переносится).
 * Это касается и стен с дверями: flat-рендер рисует подпись у любой фигуры,
 * и диорама не должна её терять.
 */
export function dioramaLabelAnchor(
  primitive: ScenePrimitive,
): DioramaPoint | null {
  if (primitive.kind === 'label') {
    const matrix = activeSceneMatrix(primitive);
    return projectCell(matrix ? applyMatrix(matrix, primitive) : primitive);
  }
  if (!primitive.label) return null;
  const box = primitiveBounds(primitive);
  return isoProject(box.x + box.w / 2, box.y + box.h / 2);
}

export interface DioramaLabel {
  key: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: number;
  letterSpacing?: number;
  fill: string;
  /** У подписи токена наследует `token.opacity`; у зон/меток — всегда число. */
  opacity: number | undefined;
  kind: 'label' | 'zone' | 'token';
  /** Приоритет разводки: 2 — зона/метка, 3 — стена/дверь (у токенов 0/1). */
  priority: number;
}

export interface DioramaLabelLeader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Подпись после разводки: сдвиг, выноска к исходному якорю, перенесённые
 * строки, итоговый кегль (в диораме мог уменьшиться), флаги усечения и
 * `unplaced` (места в кадре не нашлось — подпись осталась на якоре).
 */
export interface DioramaPlacedLabel extends DioramaLabel {
  tokenId?: string;
  moved: boolean;
  from: DioramaPoint;
  leader: DioramaLabelLeader | null;
  lines: string[];
  displayText: string;
  fullText: string;
  truncated: boolean;
  unplaced: boolean;
  lineHeight: number;
  /** Итоговая рамка подписи в пикселях кадра (для проверок наложений). */
  box: LabelBox;
}

/**
 * Подписи верхнего слоя: текстовые метки и подписи зон (включая стены и
 * двери). Один список для `DioramaSvg` и `dioramaViewBox`, чтобы кадр и
 * разметка не разошлись в том, какие подписи существуют.
 *
 * Метка с матрицей — билборд: якорь мировой, кегль и межбуквенный шаг
 * умножаются на `scaleX` образа (горизонтальный масштаб), а поворот и наклон
 * на глифы не переносятся — читаемость в изометрии важнее точной проекции
 * базовой линии. Зоновые подписи остаются горизонтальными в центре мирового
 * AABB фигуры (его даёт `primitiveBounds`).
 */
export function dioramaLabels(scene: SceneRenderModel): DioramaLabel[] {
  const labels: DioramaLabel[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      const anchor = dioramaLabelAnchor(primitive);
      if (!anchor) continue;
      const matrix = activeSceneMatrix(primitive);
      const scale = matrix ? decomposeSceneMatrix(matrix).scaleX : 1;
      const size = primitive.size ?? 1;
      labels.push({
        key: `label-${primitive.id}`,
        text: primitive.text,
        x: anchor.x,
        y: anchor.y,
        fontSize: LABEL_FONT * size * scale,
        fontWeight: 700,
        letterSpacing: LABEL_LETTER_SPACING * size * scale,
        fill: SCENE_PALETTE.markerLabel,
        opacity: primitive.opacity,
        kind: 'label',
        priority: 2,
      });
      continue;
    }
    if (!primitive.label) continue;
    const anchor = dioramaLabelAnchor(primitive);
    if (!anchor) continue;
    labels.push({
      key: `zone-${primitive.id}`,
      text: primitive.label,
      x: anchor.x,
      y: anchor.y,
      fontSize: ZONE_LABEL_FONT,
      fontWeight: 600,
      fill: SCENE_PALETTE.zoneLabel,
      opacity: 1,
      kind: 'zone',
      // Подписи стен и дверей уступают зонам и меткам: при равном приоритете
      // порядок сцены сохраняется.
      priority: primitive.role === 'wall' || primitive.role === 'door' ? 3 : 2,
    });
  }
  return labels;
}

function emptyDioramaBounds(): Bounds {
  return {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  };
}

function mergeDioramaBounds(target: Bounds, source: Bounds): void {
  if (!Number.isFinite(source.minX)) return;
  target.minX = Math.min(target.minX, source.minX);
  target.maxX = Math.max(target.maxX, source.maxX);
  target.minY = Math.min(target.minY, source.minY);
  target.maxY = Math.max(target.maxY, source.maxY);
}

function expandDioramaBounds(bounds: Bounds, pad: number): void {
  if (pad <= 0 || !Number.isFinite(bounds.minX)) return;
  bounds.minX -= pad;
  bounds.maxX += pad;
  bounds.minY -= pad;
  bounds.maxY += pad;
}

function finiteDioramaBounds(bounds: Bounds): FitBounds | null {
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return null;
  }
  return {
    minX: bounds.minX,
    minY: bounds.minY,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
  };
}

/**
 * Content-bounds диорамы без углов сетки, раздельно статика и токены.
 * Статика: пол/зоны/кривые (кроме стен), экструдированные стены, подписи
 * меток и зон; динамика: стендики видимых токенов (кольца, карточка,
 * подпись). Скрытые токены в `dioramaObjects` не попадают и кадр не меняют.
 * Толщина стен уже входит в грани объектов; у плоских фигур с `width`
 * половина обводки сверх safety pad добавляется, как в плоском кадре.
 */
export function dioramaContentBounds(
  scene: SceneRenderModel,
  options: DioramaContentBoundsOptions = {},
): SceneContentBounds {
  const staticBounds = emptyDioramaBounds();
  const dynamicBounds = emptyDioramaBounds();
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label' || primitive.role === 'wall') continue;
    const part = emptyDioramaBounds();
    addPrimitiveBounds(part, primitive);
    expandDioramaBounds(part, strokeContentPad(primitive));
    mergeDioramaBounds(staticBounds, part);
  }
  for (const object of options.objects ?? dioramaObjects(scene)) {
    if (object.kind === 'wall') addObjectBounds(staticBounds, object);
    else addObjectBounds(dynamicBounds, object);
  }
  for (const label of options.labels ?? dioramaLabels(scene)) {
    addTextBox(
      staticBounds,
      { x: label.x, y: label.y },
      dioramaLabelBlock(
        label.text,
        label.fontSize,
        label.letterSpacing ?? 0,
        label.kind === 'label' ? 'label' : 'zone',
      ),
    );
  }
  return {
    static: finiteDioramaBounds(staticBounds),
    dynamic: finiteDioramaBounds(dynamicBounds),
  };
}

/**
 * Подписи диорамы после разводки: подписи зон/меток и подписи видимых
 * токенов одним списком. Приоритет — focused-токены, затем остальные токены,
 * затем зоны; если подпись сдвинута, к её исходному якорю рисуется выноска.
 * Кадр (`frame`) — границы `viewBox`: сдвиг не выводит подпись за кадр, а
 * `dioramaViewBox` считает кадр по исходным позициям, поэтому разводка его
 * не меняет.
 */
export function dioramaLabelLayout(
  scene: SceneRenderModel,
  objects: readonly DioramaObject[],
  options: {
    focusedTokenIds?: readonly string[] | null;
    frame?: LabelFrame | null;
  } = {},
): DioramaPlacedLabel[] {
  const focused = new Set(options.focusedTokenIds ?? []);
  const sources: Array<{
    base: DioramaLabel;
    tokenId?: string;
    priority: number;
  }> = [];
  for (const label of dioramaLabels(scene)) {
    sources.push({ base: label, priority: label.priority });
  }
  for (const object of objects) {
    if (object.kind !== 'token') continue;
    sources.push({
      base: {
        key: `token-label-${object.id}`,
        text: object.token.label,
        x: object.geometry.label.x,
        y: object.geometry.label.y,
        fontSize: object.geometry.label.fontSize,
        fontWeight: 600,
        fill: SCENE_PALETTE.tokenLabel,
        opacity: object.token.opacity,
        kind: 'token',
        priority: focused.has(object.id) ? 0 : 1,
      },
      tokenId: object.id,
      priority: focused.has(object.id) ? 0 : 1,
    });
  }
  const requests: LabelRequest[] = sources.map((source) => ({
    key: source.base.key,
    text: source.base.text,
    kind:
      source.base.kind === 'token'
        ? 'token'
        : source.base.kind === 'label'
          ? 'label'
          : 'zone',
    priority: source.priority,
    x: source.base.x,
    y: source.base.y,
    fontSize: source.base.fontSize,
    ...(source.base.letterSpacing === undefined
      ? {}
      : { letterSpacing: source.base.letterSpacing }),
    // Подписи стендиков рисуются с базовой линией (как и раньше), зоны и
    // метки — с `dominantBaseline="middle"`; рамка разводки должна совпадать
    // с тем, как строка реально стоит относительно якоря.
    baseline: source.base.kind === 'token' ? 'alphabetic' : 'middle',
  }));
  // Подписи зон/меток и стен обходят стендики (карточку и кольца), чтобы
  // подпись не ложилась на токен; свои подписи токенов идут первыми и
  // препятствия игнорируют.
  const obstacles = objects.flatMap((object) =>
    object.kind === 'token' ? [dioramaTokenObstacle(object)] : [],
  );
  const placements = layoutLabels(requests, {
    mode: 'diorama',
    frame: options.frame ?? null,
    obstacles,
  });
  return sources.map((source, index) => {
    const placement = placements[index];
    return {
      ...source.base,
      // Кегль мог уменьшиться в диораме: рендер и выноска используют итоговый.
      fontSize: placement.fontSize,
      x: placement.x,
      y: placement.y,
      ...(source.tokenId === undefined ? {} : { tokenId: source.tokenId }),
      moved: placement.moved,
      from: placement.from,
      leader: placement.leader,
      lines: [...placement.lines],
      displayText: placement.displayText,
      fullText: placement.fullText,
      truncated: placement.truncated,
      unplaced: placement.unplaced,
      lineHeight: placement.lineHeight,
      box: placement.box,
    };
  });
}
