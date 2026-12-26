/**
 * ─── LANDMARK: SCENE OCCLUSION ────────────────────────────────────────────
 * Чистая модель перекрытий для обоих рендереров: насколько карточка токена
 * закрыта стенами/другими токенами, какие стены срезать, какие токены
 * показать призраком, поднять наверх или притушить, и какие стены получают
 * радиальную ауру focused-токена. Разводка подписей и выноски — в
 * `occlusion-labels.ts` (чтобы каждый модуль оставался в бюджете строк).
 * Никакого React и DOM: на вход — уже спроецированные объекты диорамы или
 * плоские токены, на выход — множества id и коэффициенты.
 *
 * Правила «Fallout-стиля»:
 * - tactical (по умолчанию): авто-cutaway стен и призраки перекрытых токенов
 *   для НЕ-focused токенов; focused-токен поднимается наверх, а стены,
 *   рисующиеся после него, не срезаются до 0.12 — они остаются почти
 *   цельными и гаснут радиальной аурой вокруг токена (маску рисует
 *   `DioramaSvg`); перекрывающие его передние токены тускнеют;
 * - cinematic: авто-логика выключена; focused-логика (подъём, притухание и
 *   аура) работает, если фокус передан; без фокуса всё цельное;
 * - подписи разводятся в обоих режимах.
 *
 * Перекрытие считается в экранных координатах: карточка токена диорамы —
 * rect `geometry.card`, грани стен — выпуклые quad'ы (Sutherland–Hodgman);
 * плоские токены — квадраты footprint'а в клетках. В площадь всегда идёт
 * доля от площади ЗАДНЕГО токена: «насколько он закрыт», а не «сколько он
 * занимает у переднего».
 */

import {
  boundsOfPoints,
  boundsOfRect,
  boundsOverlap,
  type OcclusionBounds,
  type OcclusionPoint,
  type OcclusionRect,
} from './occlusion-geometry';
import { orderDioramaObjects } from './occlusion-order';
import { SCENE_PALETTE } from './palette';

export type OcclusionMode = 'tactical' | 'cinematic';

/** Ключ localStorage для режима перекрытий: общий для ТВ, редактора и GM-RUN. */
export const OCCLUSION_STORAGE_KEY = 'dcs-diorama-occlusion';

export const DEFAULT_OCCLUSION_MODE: OcclusionMode = 'tactical';

/**
 * Пороги и коэффициенты в одном месте: их видно в отчёте, тестах и
 * визуальной приёмке, а магические числа не расползаются по рендерерам.
 * `autoCutawayFactor` — множитель к `wall.opacity`, а не абсолютная
 * прозрачность: полупрозрачная стена после среза остаётся пропорционально
 * прозрачнее. `wallPartialCoverage` — минимальный вклад стены в авто-cutaway,
 * когда суммарное покрытие токена уже перешло `wallBlockCoverage`.
 */
export const OCCLUSION = {
  wallBlockCoverage: 0.12,
  wallPartialCoverage: 0.02,
  tokenBlockCoverage: 0.12,
  autoCutawayFactor: 0.3,
  ghostOpacity: 0.38,
  dimOpacity: 0.55,
  labelHeightRatio: 1.25,
  labelStepPad: 4,
  labelGap: 4,
  labelSearchSteps: 64,
} as const;

/**
 * Аура focused-токена: радиус в клетках (в экранных px — `DIORAMA_CELL_PX *
 * radiusCells`) и стопы радиальной маски. Маска яркостная: чёрный скрывает
 * стену, белый показывает. До 55% радиуса стена скрыта, затем плавно
 * проявляется и к 100% видна целиком. На каждый focused-токен рендерится
 * свой круг-градиент; пересечения кругов допустимы.
 */
export const DIORAMA_AURA = {
  radiusCells: 2.4,
  stops: [
    { offset: 0, color: SCENE_PALETTE.auraCore },
    { offset: 0.55, color: SCENE_PALETTE.auraCore },
    { offset: 0.78, color: SCENE_PALETTE.auraMid },
    { offset: 1, color: SCENE_PALETTE.auraEdge },
  ],
} as const;

export type {
  OcclusionBounds,
  OcclusionPoint,
  OcclusionRect,
} from './occlusion-geometry';
export {
  boundsOverlap,
  boundsOfPoints,
  boundsOfRect,
} from './occlusion-geometry';

export type OcclusionReason = 'wall' | 'token' | 'wall+token';

const EPSILON = 1e-9;

// ─── Геометрия пересечений ─────────────────────────────────────────────────

function signedArea(points: readonly OcclusionPoint[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return sum / 2;
}

/** Площадь многоугольника по формуле шнуровки; направление обхода не важно. */
export function polygonArea(points: readonly OcclusionPoint[]): number {
  if (points.length < 3) return 0;
  return Math.abs(signedArea(points));
}

export function rectToPolygon(rect: OcclusionRect): OcclusionPoint[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ];
}

/**
 * Пересечение многоугольника с ВЫПУКЛЫМ отсекателем (Sutherland–Hodgman).
 * Отсекатель ориентируется по знаку площади, поэтому порядок обхода его
 * вершин не важен; сам subject может быть невыпуклым. Возвращает вершины
 * пересечения или пустой массив.
 */
export function clipPolygonToConvex(
  subject: readonly OcclusionPoint[],
  convexClip: readonly OcclusionPoint[],
): OcclusionPoint[] {
  if (subject.length < 3 || convexClip.length < 3) return [];
  const orientation = signedArea(convexClip) >= 0 ? 1 : -1;
  let output: OcclusionPoint[] = [...subject];
  const cross = (
    a: OcclusionPoint,
    b: OcclusionPoint,
    point: OcclusionPoint,
  ): number => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
  const intersection = (
    from: OcclusionPoint,
    to: OcclusionPoint,
    a: OcclusionPoint,
    b: OcclusionPoint,
  ): OcclusionPoint => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < EPSILON) return { x: to.x, y: to.y };
    const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / denominator;
    return { x: from.x + t * dx, y: from.y + t * dy };
  };
  for (let edge = 0; edge < convexClip.length && output.length > 0; edge += 1) {
    const a = convexClip[edge];
    const b = convexClip[(edge + 1) % convexClip.length];
    const input = output;
    output = [];
    for (let index = 0; index < input.length; index += 1) {
      const current = input[index];
      const previous = input[(index + input.length - 1) % input.length];
      const currentInside =
        orientation * cross(a, b, current) >= -EPSILON * 1e3;
      const previousInside =
        orientation * cross(a, b, previous) >= -EPSILON * 1e3;
      if (currentInside) {
        if (!previousInside) output.push(intersection(previous, current, a, b));
        output.push(current);
      } else if (previousInside) {
        output.push(intersection(previous, current, a, b));
      }
    }
  }
  return output;
}

/** Площадь пересечения произвольного subject с выпуклым отсекателем. */
export function polygonIntersectionArea(
  subject: readonly OcclusionPoint[],
  convexClip: readonly OcclusionPoint[],
): number {
  if (subject.length < 3 || convexClip.length < 3) return 0;
  if (!boundsOverlap(boundsOfPoints(subject), boundsOfPoints(convexClip))) {
    return 0;
  }
  return polygonArea(clipPolygonToConvex(subject, convexClip));
}

/** Площадь пересечения двух осевых прямоугольников. */
export function rectOverlapArea(
  first: OcclusionRect,
  second: OcclusionRect,
): number {
  const width =
    Math.min(first.x + first.width, second.x + second.width) -
    Math.max(first.x, second.x);
  if (width <= 0) return 0;
  const height =
    Math.min(first.y + first.height, second.y + second.height) -
    Math.max(first.y, second.y);
  if (height <= 0) return 0;
  return width * height;
}

/** Доля площади заднего плоского токена, накрытая передним (квадраты footprint'а). */
export function footprintOverlap(
  back: { x: number; y: number; size: number },
  front: { x: number; y: number; size: number },
): number {
  const area = back.size * back.size;
  if (area <= 0) return 0;
  const width =
    Math.min(back.x + back.size, front.x + front.size) -
    Math.max(back.x, front.x);
  if (width <= 0) return 0;
  const height =
    Math.min(back.y + back.size, front.y + front.size) -
    Math.max(back.y, front.y);
  if (height <= 0) return 0;
  return Math.min(1, (width * height) / area);
}

// ─── Фокус ─────────────────────────────────────────────────────────────────

/**
 * Эффективный фокус: явный список (выделение/`focusTokenIds`), затем hovered,
 * без дублей и только среди реально нарисованных токенов. Порядок сохраняется:
 * он же уходит в `data-focused-token-ids` и определяет приоритет подписей.
 */
export function resolveFocusTokenIds(
  renderedTokenIds: readonly string[],
  focusTokenIds?: readonly string[] | null,
  hoveredTokenId?: string | null,
): string[] {
  const rendered = new Set(renderedTokenIds);
  const focused: string[] = [];
  for (const id of focusTokenIds ?? []) {
    if (rendered.has(id) && !focused.includes(id)) focused.push(id);
  }
  if (
    hoveredTokenId &&
    rendered.has(hoveredTokenId) &&
    !focused.includes(hoveredTokenId)
  ) {
    focused.push(hoveredTokenId);
  }
  return focused;
}

// ─── Диорама ───────────────────────────────────────────────────────────────

/**
 * Минимальная форма объектов диорамы, нужная для перекрытий. Структурно
 * совместима с `DioramaObject`, но модуль не импортирует `diorama.ts`, чтобы
 * тот мог пользоваться геометрией и раскладкой подписей без цикла.
 */
export interface DioramaOcclusionWall {
  kind: 'wall';
  id: string;
  depth: number;
  opacity: number;
  faces: ReadonlyArray<{
    kind: string;
    points: readonly OcclusionPoint[];
    holes?: readonly (readonly OcclusionPoint[])[];
  }>;
  /** Мировой центр/нормаль стены; у синтетических тестов может отсутствовать. */
  occluder?: {
    x: number;
    y: number;
    nx?: number;
    ny?: number;
    halfWidth?: number;
    area?: ReadonlyArray<{
      points: readonly OcclusionPoint[];
      closed: boolean;
    }>;
  };
}

export interface DioramaOcclusionRing {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly strokeWidth: number;
}

export interface DioramaOcclusionToken {
  kind: 'token';
  id: string;
  depth: number;
  token: {
    readonly id: string;
    readonly x?: number;
    readonly y?: number;
    readonly size?: number;
  };
  geometry: {
    readonly card: OcclusionRect;
    /** Кольца базы/HP: визуальный габарит токена для порядка со стенами. */
    readonly base?: DioramaOcclusionRing;
    readonly hp?: DioramaOcclusionRing;
  };
}

export type DioramaOcclusionObject =
  DioramaOcclusionWall | DioramaOcclusionToken;

export interface DioramaWallOcclusion {
  /** Авто-срез (×0.3) от стен, закрывающих НЕ-focused токены в tactical. */
  readonly cutaway: 'auto' | null;
  /** Стена рисуется после focused-токена и получает ауру-маску. */
  readonly aura: boolean;
  /** focused-токены, перед которыми нарисована стена (для `data-aura-for`). */
  readonly auraFor: readonly string[];
  readonly opacity: number;
}

export interface DioramaTokenOcclusion {
  readonly tokenId: string;
  readonly focused: boolean;
  readonly ghost: boolean;
  /** Причина призрака; `null`, если токен не призрак (focused/cinematic). */
  readonly reason: OcclusionReason | null;
  readonly dimmed: boolean;
  /** Доля карточки, накрытая стенами, рисующимися после токена. */
  readonly wallCoverage: number;
  /** Доля карточки, накрытая токенами, рисующимися после него. */
  readonly tokenCoverage: number;
}

export interface DioramaOcclusionResult {
  readonly mode: OcclusionMode;
  /** Итоговый painter order объектов (в cinematic — с учётом «перед/за стеной»). */
  readonly order: readonly string[];
  readonly focusedTokenIds: readonly string[];
  readonly tokens: Readonly<Record<string, DioramaTokenOcclusion>>;
  readonly walls: Readonly<Record<string, DioramaWallOcclusion>>;
  /** Стены, рисующиеся после focused-токенов: им нужна аура-маска. */
  readonly auraWallIds: readonly string[];
  /** focused-токены, для которых есть хотя бы одна аура-стена. */
  readonly auraFocusIds: readonly string[];
  readonly ghostedTokenIds: readonly string[];
  readonly raisedTokenIds: readonly string[];
  readonly dimmedTokenIds: readonly string[];
}

function coverageOfCardByWall(
  cardPolygon: readonly OcclusionPoint[],
  cardArea: number,
  cardBounds: OcclusionBounds,
  wall: DioramaOcclusionWall,
  faceBounds: readonly OcclusionBounds[],
): number {
  if (cardArea <= 0) return 0;
  let covered = 0;
  for (let index = 0; index < wall.faces.length; index += 1) {
    if (!boundsOverlap(cardBounds, faceBounds[index])) continue;
    let area = polygonIntersectionArea(cardPolygon, wall.faces[index].points);
    for (const hole of wall.faces[index].holes ?? []) {
      if (!boundsOverlap(cardBounds, boundsOfPoints(hole))) continue;
      area -= polygonIntersectionArea(cardPolygon, hole);
    }
    covered += Math.max(0, area);
  }
  return Math.min(1, covered / cardArea);
}

/**
 * Перекрытия диорамы в painter order: для каждого токена смотрим только на
 * объекты, которые рисуются ПОСЛЕ него (больший depth, при равенстве — id),
 * иначе стена позади токена считалась бы перекрытием. Стены срезаются
 * пообъектно: только те сегменты/кубы, что реально закрывают карточку.
 * В cinematic порядок корректируется по мировому «перед/за стеной»
 * (`orderDioramaObjects`), поэтому стена действительно перекрывает токен за
 * ней, а не наоборот; tactical сохраняет прежний порядок и авто-срез/призраки.
 */
export function computeDioramaOcclusion(
  inputObjects: readonly DioramaOcclusionObject[],
  options: {
    focusTokenIds?: readonly string[] | null;
    hoveredTokenId?: string | null;
    mode?: OcclusionMode;
  } = {},
): DioramaOcclusionResult {
  const mode = options.mode ?? DEFAULT_OCCLUSION_MODE;
  // X-ray выключен (cinematic): стена — преграда, порядок «перед/за стеной»
  // важнее приблизительной глубины длинных сегментов. Tactical — как раньше.
  const objects =
    mode === 'cinematic' ? orderDioramaObjects(inputObjects) : inputObjects;

  const tokenIndices: number[] = [];
  const tokenIds: string[] = [];
  for (let index = 0; index < objects.length; index += 1) {
    const object = objects[index];
    if (object.kind !== 'token') continue;
    tokenIndices.push(index);
    tokenIds.push(object.id);
  }
  const focusedTokenIds = resolveFocusTokenIds(
    tokenIds,
    options.focusTokenIds,
    options.hoveredTokenId,
  );
  const focusedSet = new Set(focusedTokenIds);

  // Карточки и грани считаются один раз: O(токены × (стены + токены)).
  const cardPolygons = new Map<number, OcclusionPoint[]>();
  const cardAreas = new Map<number, number>();
  const cardBounds = new Map<number, OcclusionBounds>();
  const cardRects = new Map<number, OcclusionRect>();
  const faceBounds = new Map<number, OcclusionBounds[]>();
  for (let index = 0; index < objects.length; index += 1) {
    const object = objects[index];
    if (object.kind === 'token') {
      const card = object.geometry.card;
      const bounds = boundsOfRect(card);
      cardRects.set(index, card);
      cardBounds.set(index, bounds);
      cardPolygons.set(index, rectToPolygon(card));
      cardAreas.set(index, Math.max(0, card.width * card.height));
    } else {
      faceBounds.set(
        index,
        object.faces.map((face) => boundsOfPoints(face.points)),
      );
    }
  }

  const wallCoverage = new Map<string, number>();
  const tokenCoverage = new Map<string, number>();
  const wallPairCoverage = new Map<string, Map<string, number>>();

  for (const tokenIndex of tokenIndices) {
    const tokenObject = objects[tokenIndex] as DioramaOcclusionToken;
    const tokenId = tokenObject.id;
    const card = cardRects.get(tokenIndex)!;
    const polygon = cardPolygons.get(tokenIndex)!;
    const bounds = cardBounds.get(tokenIndex)!;
    const area = cardAreas.get(tokenIndex)!;
    let wallSum = 0;
    let tokenSum = 0;
    const perWall = new Map<string, number>();
    for (let index = tokenIndex + 1; index < objects.length; index += 1) {
      const other = objects[index];
      if (other.kind === 'wall') {
        const coverage = coverageOfCardByWall(
          polygon,
          area,
          bounds,
          other,
          faceBounds.get(index)!,
        );
        if (coverage <= 0) continue;
        wallSum += coverage;
        perWall.set(other.id, coverage);
      } else {
        const otherCard = cardRects.get(index)!;
        const coverage = Math.min(1, rectOverlapArea(card, otherCard) / area);
        if (coverage <= 0) continue;
        tokenSum += coverage;
      }
    }
    if (perWall.size > 0) wallPairCoverage.set(tokenId, perWall);
    wallCoverage.set(tokenId, Math.min(1, wallSum));
    tokenCoverage.set(tokenId, Math.min(1, tokenSum));
  }

  // Притушенные передние токены: перекрывают карточку focused-токена и
  // рисуются после него. Считаем долю от карточки focused — насколько он
  // закрыт этим соседом.
  const dimmedSet = new Set<string>();
  for (const focusId of focusedTokenIds) {
    const focusIndex = tokenIndices.find(
      (index) => objects[index].id === focusId,
    );
    if (focusIndex === undefined) continue;
    const focusCard = cardRects.get(focusIndex)!;
    const focusArea = cardAreas.get(focusIndex)!;
    if (focusArea <= 0) continue;
    for (let index = focusIndex + 1; index < objects.length; index += 1) {
      const other = objects[index];
      if (other.kind !== 'token') continue;
      if (focusedSet.has(other.id)) continue;
      const coverage =
        rectOverlapArea(focusCard, cardRects.get(index)!) / focusArea;
      if (coverage >= OCCLUSION.tokenBlockCoverage) dimmedSet.add(other.id);
    }
  }

  const tokens: Record<string, DioramaTokenOcclusion> = {};
  const ghostedTokenIds: string[] = [];
  const raisedTokenIds: string[] = [];
  const dimmedTokenIds: string[] = [];
  for (const tokenIndex of tokenIndices) {
    const tokenId = objects[tokenIndex].id;
    const walls = wallCoverage.get(tokenId) ?? 0;
    const behindTokens = tokenCoverage.get(tokenId) ?? 0;
    const focused = focusedSet.has(tokenId);
    let reason: OcclusionReason | null = null;
    const hiddenByWall = walls >= OCCLUSION.wallBlockCoverage;
    const hiddenByToken = behindTokens >= OCCLUSION.tokenBlockCoverage;
    if (hiddenByWall && hiddenByToken) reason = 'wall+token';
    else if (hiddenByWall) reason = 'wall';
    else if (hiddenByToken) reason = 'token';
    const ghost = !focused && mode === 'tactical' && reason !== null;
    const dimmed = dimmedSet.has(tokenId);
    tokens[tokenId] = {
      tokenId,
      focused,
      ghost,
      reason: ghost ? reason : null,
      dimmed,
      wallCoverage: walls,
      tokenCoverage: behindTokens,
    };
    if (focused) raisedTokenIds.push(tokenId);
    if (ghost) ghostedTokenIds.push(tokenId);
    if (dimmed) dimmedTokenIds.push(tokenId);
  }

  // Стены: focused-токен больше не режет их до 0.12. Вместо этого каждая
  // стена, нарисованная после focused-токена, получает ауру: остаётся почти
  // цельной (или авто-срезанной ×0.3, если закрывает ещё и не-focused токен)
  // и плавно прорезается радиальной маской вокруг focused-токена. Аура не
  // зависит от покрытия карточки — маска сама гасит только ближнюю к токену
  // часть стены, а дальние стены остаются видны.
  const focusedTokenIndices = new Map<string, number>();
  for (const tokenIndex of tokenIndices) {
    const tokenId = objects[tokenIndex].id;
    if (focusedSet.has(tokenId)) focusedTokenIndices.set(tokenId, tokenIndex);
  }
  const walls: Record<string, DioramaWallOcclusion> = {};
  const auraWallIds: string[] = [];
  const auraFocusSet = new Set<string>();
  for (let index = 0; index < objects.length; index += 1) {
    const object = objects[index];
    if (object.kind !== 'wall') continue;
    let autoHit = false;
    for (const tokenIndex of tokenIndices) {
      const tokenId = objects[tokenIndex].id;
      // Focused-токены не участвуют в авто-срезе: их стены гасит аура.
      if (focusedSet.has(tokenId)) continue;
      const coverage = wallPairCoverage.get(tokenId)?.get(object.id) ?? 0;
      if (coverage <= 0) continue;
      const total = wallCoverage.get(tokenId) ?? 0;
      if (
        coverage >= OCCLUSION.wallBlockCoverage ||
        (total >= OCCLUSION.wallBlockCoverage &&
          coverage >= OCCLUSION.wallPartialCoverage)
      ) {
        autoHit = true;
      }
    }
    const auraFor: string[] = [];
    for (const tokenId of focusedTokenIds) {
      const focusIndex = focusedTokenIndices.get(tokenId);
      if (focusIndex !== undefined && focusIndex < index) auraFor.push(tokenId);
    }
    const aura = auraFor.length > 0;
    if (aura) {
      auraWallIds.push(object.id);
      for (const tokenId of auraFor) auraFocusSet.add(tokenId);
    }
    const cutaway: 'auto' | null =
      mode === 'tactical' && autoHit ? 'auto' : null;
    const opacity =
      cutaway === 'auto'
        ? object.opacity * OCCLUSION.autoCutawayFactor
        : object.opacity;
    walls[object.id] = { cutaway, aura, auraFor, opacity };
  }

  return {
    mode,
    order: objects.map((object) => object.id),
    focusedTokenIds,
    tokens,
    walls,
    auraWallIds,
    auraFocusIds: focusedTokenIds.filter((tokenId) =>
      auraFocusSet.has(tokenId),
    ),
    ghostedTokenIds,
    raisedTokenIds,
    dimmedTokenIds,
  };
}

// ─── Плоская карта ─────────────────────────────────────────────────────────

export interface FlatOcclusionToken {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface FlatTokenOcclusion {
  readonly tokenId: string;
  readonly focused: boolean;
  readonly ghost: boolean;
  /** Геометрическое перекрытие последующими токенами (≥ порога). */
  readonly overlapped: boolean;
  readonly dimmed: boolean;
  readonly overlap: number;
}

export interface FlatOcclusionResult {
  readonly mode: OcclusionMode;
  /** Painter order: снизу вверх (база `y+size`, затем `x+size/2`, затем id). */
  readonly order: readonly string[];
  readonly focusedTokenIds: readonly string[];
  readonly ghostedTokenIds: readonly string[];
  readonly raisedTokenIds: readonly string[];
  readonly dimmedTokenIds: readonly string[];
  readonly tokens: Readonly<Record<string, FlatTokenOcclusion>>;
}

/**
 * Порядок отрисовки плоских токенов: по базе (`y+size`), затем по центру по
 * X (`x+size/2`), при равенстве — по id. Тот же порядок задаёт `tokensAtPoint`
 * (top-first = обратный), поэтому клик-цикл и рендер не расходятся.
 */
export function flatTokenOrder<T extends FlatOcclusionToken>(
  tokens: readonly T[],
): T[] {
  return [...tokens].sort((left, right) => {
    const baseLeft = left.y + left.size;
    const baseRight = right.y + right.size;
    if (baseLeft !== baseRight) return baseLeft - baseRight;
    const centerLeft = left.x + left.size / 2;
    const centerRight = right.x + right.size / 2;
    if (centerLeft !== centerRight) return centerLeft - centerRight;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/**
 * Перекрытия плоской карты. Здесь нет стен: `role: wall` — плоские примитивы
 * под токенами, поэтому перекрытие только token-token. Задний токен получает
 * ghost в tactical; focused поднимается наверх и тушит перекрывающих его
 * передних соседей; в cinematic авто-ghost выключен.
 */
export function computeFlatOcclusion(
  tokens: readonly FlatOcclusionToken[],
  options: {
    selectedTokenIds?: readonly string[] | null;
    hoveredTokenId?: string | null;
    mode?: OcclusionMode;
  } = {},
): FlatOcclusionResult {
  const mode = options.mode ?? DEFAULT_OCCLUSION_MODE;
  const ordered = flatTokenOrder(tokens);
  const order = ordered.map((token) => token.id);
  const focusedTokenIds = resolveFocusTokenIds(
    order,
    options.selectedTokenIds,
    options.hoveredTokenId,
  );
  const focusedSet = new Set(focusedTokenIds);
  const indexById = new Map(order.map((id, index) => [id, index]));

  const overlapTotals = new Map<string, number>();
  for (let backIndex = 0; backIndex < ordered.length; backIndex += 1) {
    const back = ordered[backIndex];
    let total = 0;
    for (
      let frontIndex = backIndex + 1;
      frontIndex < ordered.length;
      frontIndex += 1
    ) {
      total += footprintOverlap(back, ordered[frontIndex]);
    }
    if (total > 0) overlapTotals.set(back.id, Math.min(1, total));
  }

  const dimmedSet = new Set<string>();
  for (const focusId of focusedTokenIds) {
    const focusIndex = indexById.get(focusId);
    if (focusIndex === undefined) continue;
    const focus = ordered[focusIndex];
    for (let index = focusIndex + 1; index < ordered.length; index += 1) {
      const front = ordered[index];
      if (focusedSet.has(front.id)) continue;
      if (footprintOverlap(focus, front) >= OCCLUSION.tokenBlockCoverage) {
        dimmedSet.add(front.id);
      }
    }
  }

  const resultTokens: Record<string, FlatTokenOcclusion> = {};
  const ghostedTokenIds: string[] = [];
  const raisedTokenIds: string[] = [];
  const dimmedTokenIds: string[] = [];
  for (const token of ordered) {
    const overlap = overlapTotals.get(token.id) ?? 0;
    const focused = focusedSet.has(token.id);
    const overlapped = overlap >= OCCLUSION.tokenBlockCoverage;
    const ghost = !focused && mode === 'tactical' && overlapped;
    const dimmed = dimmedSet.has(token.id);
    resultTokens[token.id] = {
      tokenId: token.id,
      focused,
      ghost,
      overlapped,
      dimmed,
      overlap,
    };
    if (focused) raisedTokenIds.push(token.id);
    if (ghost) ghostedTokenIds.push(token.id);
    if (dimmed) dimmedTokenIds.push(token.id);
  }

  return {
    mode,
    order,
    focusedTokenIds,
    ghostedTokenIds,
    raisedTokenIds,
    dimmedTokenIds,
    tokens: resultTokens,
  };
}
