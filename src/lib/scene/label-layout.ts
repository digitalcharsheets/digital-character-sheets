import { OCCLUSION } from './occlusion';
import { SCENE_CELL_PX } from './palette';
import { estimateLabelWidth } from './render-model';
import {
  labelBoxAt as boxAt,
  labelBoxInFrame as boxInFrame,
  clearanceShift,
  labelBoxesCollide,
  labelHitsObstacle,
} from './token-obstacles';

export { labelBoxesCollide, labelBoxesOverlap } from './token-obstacles';

/**
 * ─── LANDMARK: SCENE LABEL LAYOUT ─────────────────────────────────────────
 * Общая раскладка подписей плоской карты и диорамы (R-14): перенос по
 * словам/дефисам, ступенчатое уменьшение кегля в диораме до пола
 * читаемости, усечение «…» с полным текстом для `title`/`aria`/инспектора,
 * приоритеты, вертикальная и 2D-разводка с выносками. Модуль чистый: без
 * React/DOM, ширина — консервативная оценка `estimateLabelWidth`, поэтому
 * рендер остаётся SSR-совместимым и детерминированным.
 *
 * Порядок действий для подписи:
 * 1. ширина строки ограничена доступной областью: у flat — шириной кадра
 *    минус поля, у диорамы — ещё и разумным пределом (`DIORAMA_LABEL_MAX_WIDTH`),
 *    чтобы viewBox не распухал от 80-символьного имени;
 * 2. перенос по словам и дефисам до лимита строк (токены — 2, зоны — 2,
 *    метки — 3); длинное неразрывное слово режется по символам;
 * 3. если строк всё равно больше лимита: диорама сначала уменьшает кегль
 *    шагом 0.85× до пола `max(9 px, 0.6·кегль)`, flat кегль не уменьшает;
 * 4. на полу/без уменьшения — усечение «…»; полный текст остаётся в
 *    `fullText` и уходит в `title`/`aria-label`/инспектор;
 * 5. разводка по приоритету (focused → токены → зоны/метки → стены/двери):
 *    сначала вертикальные шаги (как раньше), затем 2D-кандидаты влево/вправо
 *    и по диагоналям в пределах кадра; выноска — от якоря к ближайшей точке
 *    рамки сдвинутой подписи;
 * 6. подписи никогда не скрываются: если места нет, подпись остаётся на
 *    якоре без выноски и помечается `unplaced` (счётчик для тестов).
 */

/** Отступ подписи от края кадра, px viewBox. */
export const LABEL_EDGE_PAD = SCENE_CELL_PX * 0.08;
/** Запас под обводку/сглаживание вокруг оценённой ширины текста. */
export const LABEL_TEXT_PAD = SCENE_CELL_PX * 0.1;
/**
 * Предел ширины подписи в диораме: 9 клеток (360 px). Длинное имя
 * переносится на 2–3 строки, а не растягивает viewBox на сотни пикселей.
 */
export const DIORAMA_LABEL_MAX_WIDTH = SCENE_CELL_PX * 9;
/** Пол читаемости кегля в диораме: абсолютный и относительно базового. */
export const DIORAMA_MIN_FONT_PX = 9;
export const DIORAMA_MIN_FONT_SCALE = 0.6;
/** Шаг ступенчатого уменьшения кегля в диораме. */
export const DIORAMA_FONT_SCALE_STEP = 0.85;
/** Высота строки относительно кегля (как у прежнего деклойтера). */
export const LABEL_LINE_HEIGHT_RATIO = OCCLUSION.labelHeightRatio;
/** Сколько строк допускает вид подписи. */
export const LABEL_MAX_LINES = {
  token: 2,
  zone: 2,
  label: 3,
  wall: 2,
  door: 2,
} as const;
/** Лимит шагов 2D-поиска (детерминированный). */
export const LABEL_SEARCH_2D_STEPS = 8;

export type LabelKind = keyof typeof LABEL_MAX_LINES;
export type LabelLayoutMode = 'flat' | 'diorama';
export type LabelBaseline = 'middle' | 'alphabetic';

/** Границы кадра в пикселях viewBox (совместимо с прежним `OcclusionFrame`). */
export interface LabelFrame {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Вход раскладки: одна подпись до переноса/разводки. */
export interface LabelRequest {
  readonly key: string;
  readonly text: string;
  readonly kind: LabelKind;
  /** Меньше — важнее: 0 focused, 1 токен, 2 зона/метка, 3 стена/дверь. */
  readonly priority: number;
  /** Якорь: центр подписи (`middle`) или базовая линия первой строки. */
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly letterSpacing?: number;
  readonly baseline?: LabelBaseline;
  /**
   * Готовая рамка подписи с матрицей (повёрнутый/масштабированный AABB):
   * такие подписи не переносятся и не уменьшаются, а разводятся по рамке.
   */
  readonly boxWidth?: number;
  readonly boxHeight?: number;
  /** Явный предел ширины строки; без него — из кадра/профиля. */
  readonly maxWidth?: number;
}

/** Прежний вход деклойтера: тот же набор полей, что у `LabelRequest`. */
export interface LabelCandidate {
  readonly key: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly letterSpacing?: number;
  readonly boxWidth?: number;
  readonly boxHeight?: number;
  readonly priority: number;
  readonly baseline?: LabelBaseline;
}

export interface LabelLeader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LabelPlacement {
  readonly key: string;
  /** Итоговый якорь подписи (центр блока или базовая линия первой строки). */
  readonly x: number;
  readonly y: number;
  readonly moved: boolean;
  readonly from: { x: number; y: number };
  readonly leader: LabelLeader | null;
  /** Строки после переноса/усечения (для `<tspan>`). */
  readonly lines: readonly string[];
  /** Текст, который рисуется (строки через пробел/перенос дефиса). */
  readonly displayText: string;
  /** Полный текст для `title`/`aria-label`/инспектора. */
  readonly fullText: string;
  /** Итоговый кегль (в диораме мог уменьшиться). */
  readonly fontSize: number;
  readonly letterSpacing?: number;
  readonly lineHeight: number;
  readonly height: number;
  readonly width: number;
  readonly truncated: boolean;
  /** Места в кадре не нашлось: подпись осталась на якоре без выноски. */
  readonly unplaced: boolean;
  readonly box: LabelBox;
}

export interface LabelLayoutOptions {
  readonly mode: LabelLayoutMode;
  readonly frame?: LabelFrame | null;
  /**
   * Габариты токенов (клетка/карточка + кольца), которые обходят подписи зон
   * и меток. Подписи самих токенов (kind `token`) их игнорируют: они
   * привязаны к своему токену и раскладываются первыми (приоритет 0/1).
   */
  readonly obstacles?: readonly LabelBox[];
  /** Включить 2D-разводку после вертикальной (по умолчанию да). */
  readonly twoDimensional?: boolean;
  /** Лимит 2D-шагов; по умолчанию `LABEL_SEARCH_2D_STEPS`. */
  readonly search2dSteps?: number;
  /** Пол кегля диорамы относительно базового (по умолчанию 0.6). */
  readonly minFontScale?: number;
  /** Абсолютный пол кегля диорамы, px (по умолчанию 9). */
  readonly minFontPx?: number;
  /** Шаг уменьшения кегля диорамы (по умолчанию 0.85). */
  readonly fontScaleStep?: number;
  /** Переопределение лимитов строк по видам (для тестов/особых мест). */
  readonly maxLines?: Partial<Record<LabelKind, number>>;
}

export interface WrappedLabelText {
  readonly lines: string[];
  readonly displayText: string;
  readonly truncated: boolean;
  readonly width: number;
}

const MAX_LINES_FALLBACK = 2;

function measure(
  text: string,
  fontSize: number,
  letterSpacing: number,
): number {
  return estimateLabelWidth(text, fontSize, letterSpacing);
}

/**
 * Разбиение неразрывного слова: сначала по дефису (перенос после него),
 * затем по символам. Один графем может оказаться шире предела — его не
 * режем дальше (лучше чуть выйти за рамку, чем потерять символ).
 */
function breakWord(
  word: string,
  fontSize: number,
  letterSpacing: number,
  maxWidth: number,
): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const glyph of [...word]) {
    const candidate = current + glyph;
    if (
      current !== '' &&
      measure(candidate, fontSize, letterSpacing) > maxWidth
    ) {
      const hyphen = current.lastIndexOf('-');
      if (hyphen > 0 && hyphen < current.length - 1) {
        chunks.push(current.slice(0, hyphen + 1));
        current = current.slice(hyphen + 1) + glyph;
      } else {
        chunks.push(current);
        current = glyph;
      }
    } else {
      current = candidate;
    }
  }
  if (current !== '') chunks.push(current);
  return chunks;
}

interface DraftLine {
  text: string;
  /** Строка начинает новое слово (перед ней пробел) или продолжает слово. */
  spaceBefore: boolean;
}

/**
 * Перенос текста по словам/дефисам с жёстким пределом строк. Короткий текст
 * (влезает в одну строку) возвращается байт-в-байт без нормализации
 * пробелов: обычные подписи не должны меняться от раскладки.
 */
export function wrapLabelText(
  text: string,
  fontSize: number,
  letterSpacing: number,
  maxWidth: number,
  maxLines: number,
): WrappedLabelText {
  const limitLines = Math.max(1, Math.floor(maxLines));
  const limitWidth =
    Number.isFinite(maxWidth) && maxWidth > 0
      ? maxWidth
      : Number.POSITIVE_INFINITY;
  const fullWidth = measure(text, fontSize, letterSpacing);
  if (text === '' || fullWidth <= limitWidth) {
    return {
      lines: [text],
      displayText: text,
      truncated: false,
      width: fullWidth,
    };
  }
  const words = text
    .trim()
    .split(/\s+/u)
    .filter((word) => word !== '');
  const units: DraftLine[] = [];
  words.forEach((word, wordIndex) => {
    const chunks =
      measure(word, fontSize, letterSpacing) <= limitWidth
        ? [word]
        : breakWord(word, fontSize, letterSpacing, limitWidth);
    chunks.forEach((chunk, chunkIndex) => {
      units.push({
        text: chunk,
        spaceBefore: chunkIndex === 0 ? wordIndex > 0 : false,
      });
    });
  });
  const drafts: DraftLine[] = [];
  let line = '';
  let lineSpaceBefore = false;
  const flush = () => {
    if (line !== '') {
      drafts.push({ text: line, spaceBefore: lineSpaceBefore });
      line = '';
    }
  };
  for (const unit of units) {
    if (line === '') {
      line = unit.text;
      lineSpaceBefore = unit.spaceBefore;
      continue;
    }
    const separator = unit.spaceBefore ? ' ' : '';
    const candidate = line + separator + unit.text;
    if (measure(candidate, fontSize, letterSpacing) <= limitWidth) {
      line = candidate;
    } else {
      flush();
      line = unit.text;
      lineSpaceBefore = unit.spaceBefore;
    }
  }
  flush();

  let truncated = false;
  let finalDrafts = drafts;
  if (drafts.length > limitLines) {
    truncated = true;
    const kept = drafts.slice(0, limitLines - 1);
    const tail = drafts.slice(limitLines - 1);
    const tailText = tail
      .map(
        (draft, index) =>
          (index > 0 && draft.spaceBefore ? ' ' : '') + draft.text,
      )
      .join('');
    const ellipsis = '…';
    let last = '';
    for (const glyph of [...tailText]) {
      if (
        measure(last + glyph + ellipsis, fontSize, letterSpacing) > limitWidth
      ) {
        break;
      }
      last += glyph;
    }
    last = last.trimEnd();
    finalDrafts = [
      ...kept,
      { text: `${last}${ellipsis}`, spaceBefore: tail[0]?.spaceBefore ?? true },
    ];
  }
  const lines = finalDrafts.map((draft) => draft.text);
  const displayText = finalDrafts
    .map(
      (draft, index) =>
        (index > 0 && draft.spaceBefore ? ' ' : '') + draft.text,
    )
    .join('');
  let width = 0;
  for (const row of lines) {
    width = Math.max(width, measure(row, fontSize, letterSpacing));
  }
  return { lines, displayText, truncated, width };
}

/** Число строк для вида подписи. */
export function maxLinesForKind(kind: LabelKind): number {
  return LABEL_MAX_LINES[kind] ?? MAX_LINES_FALLBACK;
}

/** Перенос подписи вида: предел строк берётся из `LABEL_MAX_LINES`. */
export function wrapLabelForKind(
  text: string,
  fontSize: number,
  letterSpacing: number,
  maxWidth: number,
  kind: LabelKind,
): WrappedLabelText {
  return wrapLabelText(
    text,
    fontSize,
    letterSpacing,
    maxWidth,
    maxLinesForKind(kind),
  );
}

/** Предел ширины подписи в диораме с учётом кадра (если он уже 9 клеток). */
export function dioramaLabelMaxWidth(frame: LabelFrame | null = null): number {
  if (!frame || !Number.isFinite(frame.minX) || !Number.isFinite(frame.maxX)) {
    return DIORAMA_LABEL_MAX_WIDTH;
  }
  const frameWidth = frame.maxX - frame.minX;
  return Math.max(
    SCENE_CELL_PX,
    Math.min(DIORAMA_LABEL_MAX_WIDTH, frameWidth - LABEL_EDGE_PAD * 2),
  );
}

/** Ступени кегля для диорамы: от базового вниз до пола читаемости. */
function dioramaFontCandidates(
  fontSize: number,
  options: LabelLayoutOptions,
): number[] {
  const minScale = options.minFontScale ?? DIORAMA_MIN_FONT_SCALE;
  const minPx = options.minFontPx ?? DIORAMA_MIN_FONT_PX;
  const step = options.fontScaleStep ?? DIORAMA_FONT_SCALE_STEP;
  const floor = Math.max(minPx, fontSize * minScale);
  if (!(floor < fontSize) || !(step > 0 && step < 1)) return [fontSize];
  const sizes: number[] = [];
  let size = fontSize;
  // Не больше 32 шагов: защита от патологического шага в опциях.
  for (let guard = 0; guard < 32; guard += 1) {
    if (size <= floor + 1e-9) {
      sizes.push(floor);
      break;
    }
    sizes.push(size);
    size *= step;
  }
  if (sizes[sizes.length - 1] > floor + 1e-9) sizes.push(floor);
  return sizes;
}

interface PreparedLabel {
  request: LabelRequest;
  lines: string[];
  displayText: string;
  fullText: string;
  fontSize: number;
  letterSpacing: number;
  lineHeight: number;
  width: number;
  height: number;
  top: number;
  bottom: number;
  truncated: boolean;
  baseline: LabelBaseline;
  /** Готовая рамка с матрицей: ширина/высота уже заданы. */
  fixedBox: boolean;
}

function resolveMaxWidth(
  request: LabelRequest,
  mode: LabelLayoutMode,
  frame: LabelFrame | null,
): number {
  if (request.maxWidth !== undefined) return request.maxWidth;
  if (mode === 'diorama') return dioramaLabelMaxWidth(frame);
  if (
    frame &&
    Number.isFinite(frame.minX) &&
    Number.isFinite(frame.maxX) &&
    frame.maxX > frame.minX
  ) {
    return Math.max(0, frame.maxX - frame.minX - LABEL_EDGE_PAD * 2);
  }
  return Number.POSITIVE_INFINITY;
}

function prepareLabel(
  request: LabelRequest,
  options: LabelLayoutOptions,
  frame: LabelFrame | null,
): PreparedLabel {
  const letterSpacing = request.letterSpacing ?? 0;
  const baseline = request.baseline ?? 'middle';
  // Подпись с матрицей: рамка уже посчитана как мировой AABB, текст не
  // переносится и не уменьшается — иначе `transform` разъехался бы с рамкой.
  if (request.boxWidth !== undefined || request.boxHeight !== undefined) {
    const width = request.boxWidth ?? request.boxHeight ?? 0;
    const height = request.boxHeight ?? request.boxWidth ?? 0;
    return {
      request,
      lines: [request.text],
      displayText: request.text,
      fullText: request.text,
      fontSize: request.fontSize,
      letterSpacing,
      lineHeight: request.fontSize * LABEL_LINE_HEIGHT_RATIO,
      width,
      height,
      top: height / 2,
      bottom: height / 2,
      truncated: false,
      baseline,
      fixedBox: true,
    };
  }
  const maxWidth = resolveMaxWidth(request, options.mode, frame);
  const maxLines =
    options.maxLines?.[request.kind] ?? maxLinesForKind(request.kind);
  const fonts =
    options.mode === 'diorama'
      ? dioramaFontCandidates(request.fontSize, options)
      : [request.fontSize];
  let fontSize = fonts[0];
  let wrapped = wrapLabelText(
    request.text,
    fontSize,
    letterSpacing,
    maxWidth,
    maxLines,
  );
  for (const candidate of fonts) {
    fontSize = candidate;
    wrapped = wrapLabelText(
      request.text,
      fontSize,
      letterSpacing,
      maxWidth,
      maxLines,
    );
    if (!wrapped.truncated) break;
  }
  const lineHeight = fontSize * LABEL_LINE_HEIGHT_RATIO;
  const height = lineHeight * wrapped.lines.length;
  // У базовой линии основной объём текста над якорем (0.95 кегля), внизу —
  // выносные элементы; у `middle` блок центрирован на якоре.
  const top =
    baseline === 'alphabetic'
      ? height - fontSize * 0.3 - (wrapped.lines.length - 1) * lineHeight
      : height / 2;
  return {
    request,
    lines: wrapped.lines,
    displayText: wrapped.displayText,
    fullText: request.text,
    fontSize,
    letterSpacing,
    lineHeight,
    width: wrapped.width,
    height,
    top,
    bottom: height - top,
    truncated: wrapped.truncated,
    baseline,
    fixedBox: false,
  };
}

/** Выноска от якоря к ближайшей точке рамки сдвинутой подписи (зазор 1 px). */
function leaderFor(
  anchor: { x: number; y: number },
  box: LabelBox,
): LabelLeader {
  const nearestX = Math.min(Math.max(anchor.x, box.left), box.right);
  const nearestY = Math.min(Math.max(anchor.y, box.top), box.bottom);
  if (nearestX !== anchor.x || nearestY !== anchor.y) {
    const dx = anchor.x - nearestX;
    const dy = anchor.y - nearestY;
    const length = Math.hypot(dx, dy) || 1;
    return {
      x1: anchor.x,
      y1: anchor.y,
      x2: nearestX + dx / length,
      y2: nearestY + dy / length,
    };
  }
  // Якорь внутри рамки (совсем малый сдвиг): ведём выноску к ближней
  // вертикальной стороне, как прежний вертикальный деклойтер.
  const centerY = (box.top + box.bottom) / 2;
  return anchor.y <= centerY
    ? { x1: anchor.x, y1: anchor.y, x2: anchor.x, y2: box.top - 1 }
    : { x1: anchor.x, y1: anchor.y, x2: anchor.x, y2: box.bottom + 1 };
}

function placementFor(
  item: PreparedLabel,
  anchor: { x: number; y: number },
  x: number,
  y: number,
  moved: boolean,
  leader: LabelLeader | null,
  unplaced: boolean,
  box: LabelBox,
): LabelPlacement {
  return {
    key: item.request.key,
    x,
    y,
    moved,
    from: anchor,
    leader,
    lines: item.lines,
    displayText: item.displayText,
    fullText: item.fullText,
    fontSize: item.fontSize,
    ...(item.letterSpacing === 0 ? {} : { letterSpacing: item.letterSpacing }),
    lineHeight: item.lineHeight,
    height: item.height,
    width: item.width,
    truncated: item.truncated,
    unplaced,
    box,
  };
}

/**
 * Раскладка подписей: перенос/кегль/усечение + разводка по приоритету.
 * Возвращает результат в порядке входа (как и прежний деклойтер).
 */
export function layoutLabels(
  requests: readonly LabelRequest[],
  options: LabelLayoutOptions = { mode: 'flat' },
): LabelPlacement[] {
  const frame = options.frame ?? null;
  const gap = OCCLUSION.labelGap;
  const obstacles = options.obstacles ?? [];
  const twoDimensional = options.twoDimensional !== false;
  const search2d = Math.max(
    1,
    Math.floor(options.search2dSteps ?? LABEL_SEARCH_2D_STEPS),
  );
  const frameWidth =
    frame && Number.isFinite(frame.minX) && Number.isFinite(frame.maxX)
      ? Math.max(0, frame.maxX - frame.minX)
      : 0;
  const frameHeight =
    frame && Number.isFinite(frame.minY) && Number.isFinite(frame.maxY)
      ? Math.max(0, frame.maxY - frame.minY)
      : 0;
  const prepared = requests.map((request) =>
    prepareLabel(request, options, frame),
  );
  const placedBoxes: LabelBox[] = [];
  // Вход-заглушка: если по какой-то причине индекс не обработан (не должно
  // случаться), подпись всё равно остаётся на якоре и помечена unplaced.
  const placements: LabelPlacement[] = requests.map((request, index) => {
    const item = prepared[index];
    const anchor = { x: request.x, y: request.y };
    return placementFor(
      item,
      anchor,
      request.x,
      request.y,
      false,
      null,
      true,
      boxAt(item, request.x, request.y),
    );
  });
  const order = requests
    .map((_, index) => index)
    .sort(
      (left, right) =>
        requests[left].priority - requests[right].priority || left - right,
    );

  for (const index of order) {
    const item = prepared[index];
    const { request } = item;
    const anchor = { x: request.x, y: request.y };
    const stepY = item.height + gap;
    // Горизонтальный шаг — ширина подписи плюс зазор, чтобы один шаг вправо
    // или влево освобождал её от соседа на той же высоте; у узкого кадра
    // шаг ограничен половиной кадра, иначе соседние кандидаты вылетали бы
    // за край одним прыжком.
    const stepX = Math.max(
      item.fontSize * 1.5 + gap,
      Math.min(
        item.width + gap,
        frameWidth > 0 ? frameWidth * 0.5 : item.width + gap,
      ),
    );
    const maxStepsY = frame
      ? Math.min(
          OCCLUSION.labelSearchSteps,
          Math.max(1, Math.floor(frameHeight / Math.max(stepY, 1)) + 1),
        )
      : OCCLUSION.labelSearchSteps;
    const maxStepsX = frame
      ? Math.min(
          OCCLUSION.labelSearchSteps,
          Math.max(1, Math.floor(frameWidth / Math.max(stepX, 1)) + 1),
        )
      : OCCLUSION.labelSearchSteps;
    let chosen: { x: number; y: number; moved: boolean; box: LabelBox } | null =
      null;
    const avoidObstacles = request.kind !== 'token' && obstacles.length > 0;
    const tryPlace = (x: number, y: number, moved: boolean): boolean => {
      const box = boxAt(item, x, y);
      if (!boxInFrame(box, frame)) return false;
      if (placedBoxes.some((placed) => labelBoxesCollide(placed, box, gap))) {
        return false;
      }
      // Подпись зоны/метки не ложится на токен (клетку/карточку и кольца):
      // «Gallery wall» на paper-сцене наезжала на токен GW и его кольцо HP.
      if (
        avoidObstacles &&
        obstacles.some((obstacle) => labelHitsObstacle(obstacle, box))
      ) {
        return false;
      }
      chosen = { x, y, moved, box };
      return true;
    };
    // 1. Базовая позиция.
    if (!tryPlace(anchor.x, anchor.y, false)) {
      // 1a. Якорь зоны/метки на токене: минимальный сдвиг в первую свободную
      // сторону (вверх, вниз, вправо, влево), не шагами разводки — иначе
      // подпись уезжала на строку-две и выноска шла через чужой текст.
      if (
        avoidObstacles &&
        obstacles.some((obstacle) =>
          labelHitsObstacle(obstacle, boxAt(item, anchor.x, anchor.y)),
        )
      ) {
        const blockers = [...placedBoxes, ...obstacles];
        for (const direction of ['up', 'down', 'right', 'left'] as const) {
          const shifted = clearanceShift(
            item,
            anchor,
            blockers,
            gap,
            direction,
          );
          if (shifted && tryPlace(shifted.x, shifted.y, true)) break;
        }
      }
      // 2. Вертикальные сдвиги (прежний порядок: вниз, затем вверх).
      for (let k = 1; k <= maxStepsY && chosen === null; k += 1) {
        if (tryPlace(anchor.x, anchor.y + k * stepY, true)) break;
        if (tryPlace(anchor.x, anchor.y - k * stepY, true)) break;
      }
      // 3. Горизонтальные сдвиги на той же высоте.
      if (chosen === null && twoDimensional) {
        const maxHorizontal = Math.min(maxStepsX, search2d);
        for (let k = 1; k <= maxHorizontal && chosen === null; k += 1) {
          if (tryPlace(anchor.x + k * stepX, anchor.y, true)) break;
          if (tryPlace(anchor.x - k * stepX, anchor.y, true)) break;
        }
      }
      // 4. Диагонали: вниз-вправо, вниз-влево, вверх-вправо, вверх-влево.
      if (chosen === null && twoDimensional) {
        const diagonal = [
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ] as const;
        for (let k = 1; k <= search2d && chosen === null; k += 1) {
          for (const [sx, sy] of diagonal) {
            if (
              tryPlace(
                anchor.x + sx * k * stepX,
                anchor.y + sy * k * stepY,
                true,
              )
            ) {
              break;
            }
          }
        }
      }
    }
    const placed = chosen as {
      x: number;
      y: number;
      moved: boolean;
      box: LabelBox;
    } | null;
    if (placed !== null) {
      placedBoxes.push(placed.box);
      placements[index] = placementFor(
        item,
        anchor,
        placed.x,
        placed.y,
        placed.moved,
        placed.moved ? leaderFor(anchor, placed.box) : null,
        false,
        placed.box,
      );
      continue;
    }
    // 5. Fallback: подпись не скрывается и остаётся на якоре без выноски;
    // её рамка всё равно занимает место, чтобы следующие не наезжали.
    const fallbackBox = boxAt(item, anchor.x, anchor.y);
    placedBoxes.push(fallbackBox);
    placements[index] = placementFor(
      item,
      anchor,
      anchor.x,
      anchor.y,
      false,
      null,
      true,
      fallbackBox,
    );
  }

  return placements;
}

/** Сколько подписей не нашло места в кадре (фиксируется в тестах/отчёте). */
export function countUnplaced(
  placements: readonly { unplaced?: boolean }[],
): number {
  let count = 0;
  for (const placement of placements) {
    if (placement.unplaced) count += 1;
  }
  return count;
}
