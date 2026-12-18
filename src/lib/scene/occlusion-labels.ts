import { OCCLUSION, type OcclusionPoint } from './occlusion';
import { SCENE_CELL_PX } from './palette';
import { estimateLabelWidth } from './render-model';

/**
 * ─── LANDMARK: SCENE LABEL DECLUTTER ──────────────────────────────────────
 * Разводка подписей по вертикали и выноски для обоих рендереров (D68).
 * Подписи всегда видны: при коллизии подпись сдвигается шагом
 * `fontSize * 1.25 + 4` (сначала вниз, затем вверх) в пределах кадра, а к её
 * исходному якорю рисуется выноска. Приоритет — focused-токены, затем
 * остальные токены, затем зоны и метки; если места нет, подпись остаётся на
 * месте без `moved`/выноски. Модуль чистый: без React/DOM и без импорта
 * `diorama.ts`, чтобы не было цикла с раскладкой диорамы.
 */

export interface OcclusionFrame {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Границы кадра из строки `viewBox="x y width height"`. */
export function viewBoxToFrame(viewBox: string): OcclusionFrame {
  const [x, y, width, height] = viewBox.split(/\s+/u).map(Number);
  if (![x, y, width, height].every(Number.isFinite)) {
    return {
      minX: -Infinity,
      minY: -Infinity,
      maxX: Infinity,
      maxY: Infinity,
    };
  }
  return { minX: x, minY: y, maxX: x + width, maxY: y + height };
}

/** Отступ подписи от края кадра, пиксели viewBox. */
export const LABEL_EDGE_PAD = SCENE_CELL_PX * 0.08;

/**
 * Прижимает центр подписи по X внутрь карты: длинное имя у левого/правого
 * края иначе обрезается viewBox'ом. Если текст шире самой карты, центрируем
 * его — уменьшать кегль или резать имя рендер не вправе; 80-символьные имена
 * на крошечной сетке остаются известным пределом (см. отчёт/роадмап).
 */
export function fitLabelCenterX(
  centerX: number,
  frameWidth: number,
  text: string,
  fontSize: number,
  letterSpacing = 0,
): number {
  const halfWidth =
    estimateLabelWidth(text, fontSize, letterSpacing) / 2 + LABEL_EDGE_PAD;
  if (halfWidth * 2 >= frameWidth) return frameWidth / 2;
  return Math.min(Math.max(centerX, halfWidth), frameWidth - halfWidth);
}

/** То же по Y для подписей с `dominantBaseline="middle"`. */
export function fitLabelCenterY(
  centerY: number,
  frameHeight: number,
  fontSize: number,
): number {
  const halfHeight = fontSize * 0.6 + LABEL_EDGE_PAD;
  if (halfHeight * 2 >= frameHeight) return frameHeight / 2;
  return Math.min(Math.max(centerY, halfHeight), frameHeight - halfHeight);
}

/** Мировой AABB подписи в клетках (как его отдаёт `primitiveBounds`). */
export interface WorldLabelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Прижимает мировой якорь подписи к краям кадра по её мировому AABB: у
 * повёрнутой/масштабированной подписи стороны рамки уже не совпадают с осями
 * кадра, поэтому сдвиг считается по AABB, а центр при нехватке места
 * ставится в середину кадра. Поля — клетки, кадр — пиксели viewBox.
 */
export function fitLabelAnchor(
  box: WorldLabelBox,
  anchor: OcclusionPoint,
  frameWidth: number,
  frameHeight: number,
): OcclusionPoint {
  const shiftAxis = (min: number, max: number, frame: number): number => {
    const extent = max - min;
    if (extent + LABEL_EDGE_PAD * 2 >= frame)
      return frame / 2 - (min + max) / 2;
    return Math.min(
      Math.max(0, LABEL_EDGE_PAD - min),
      frame - LABEL_EDGE_PAD - max,
    );
  };
  const toCells = (shiftPx: number) => shiftPx / SCENE_CELL_PX;
  return {
    x:
      anchor.x +
      toCells(
        shiftAxis(
          box.x * SCENE_CELL_PX,
          (box.x + box.w) * SCENE_CELL_PX,
          frameWidth,
        ),
      ),
    y:
      anchor.y +
      toCells(
        shiftAxis(
          box.y * SCENE_CELL_PX,
          (box.y + box.h) * SCENE_CELL_PX,
          frameHeight,
        ),
      ),
  };
}

/** Поворот и масштаб подписи с матрицей (shear и отражение сняты). */
export interface LabelTransformParts {
  readonly angle: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

/** Округление метрик подписи до 0.001 px: атрибуты не копят длинные хвосты. */
export function roundLabelMetric(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * SVG-`transform` подписи с матрицей: `rotate` вокруг якоря и масштаб по осям
 * без skew. Кегль и `letter-spacing` уже несут вертикальный масштаб
 * (`scaleY`), а горизонтальный добавляется `scale(scaleX/scaleY, 1)` вокруг
 * якоря: равномерный масштаб обходится одним `rotate`, неравномерный не
 * наклоняет глифы. Отражение снято в `|scaleY|` до вызова.
 */
export function labelTransformValue(
  transform: LabelTransformParts,
  x: number,
  y: number,
): string | undefined {
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const parts: string[] = [];
  if (Math.abs(transform.angle) > 1e-6) {
    parts.push(`rotate(${round(transform.angle)} ${round(x)} ${round(y)})`);
  }
  const ratio = transform.scaleY > 0 ? transform.scaleX / transform.scaleY : 1;
  if (Math.abs(ratio - 1) > 1e-6) {
    parts.push(
      `translate(${round(x)} ${round(y)})`,
      `scale(${round(ratio)} 1)`,
      `translate(${round(-x)} ${round(-y)})`,
    );
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export interface LabelCandidate {
  readonly key: string;
  readonly text: string;
  /** Якорь подписи по X — по центру текста (`textAnchor="middle"`). */
  readonly x: number;
  /** Якорь по Y: середина строки или базовая линия. */
  readonly y: number;
  readonly fontSize: number;
  readonly letterSpacing?: number;
  /**
   * Ширина и высота отрисованной рамки в пикселях кадра. У подписей с
   * матрицей рамка повёрнута и отмасштабирована, поэтому оценка по кеглю
   * разводила бы их по неверному боксу; без полей — прежняя оценка.
   */
  readonly boxWidth?: number;
  readonly boxHeight?: number;
  /** Меньше — важнее: 0 — focused-токен, 1 — токен, 2 — зона/метка. */
  readonly priority: number;
  readonly baseline?: 'middle' | 'alphabetic';
}

export interface LabelLeader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LabelPlacement {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  /** Подпись сдвинута по вертикали; только тогда рисуется выноска. */
  readonly moved: boolean;
  readonly from: OcclusionPoint;
  readonly leader: LabelLeader | null;
}

interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const FRAME_EPSILON = 0.01;

function labelOffsets(candidate: LabelCandidate): {
  height: number;
  top: number;
  bottom: number;
} {
  // У подписи с матрицей рамка уже посчитана как мировой AABB (поворот и
  // масштаб), и её центр совпадает с якорем — делим высоту пополам.
  if (candidate.boxHeight !== undefined) {
    const height = candidate.boxHeight;
    return { height, top: height / 2, bottom: height / 2 };
  }
  const fontSize = candidate.fontSize;
  const height = fontSize * OCCLUSION.labelHeightRatio;
  if ((candidate.baseline ?? 'middle') === 'middle') {
    return { height, top: height / 2, bottom: height / 2 };
  }
  // У базовой линии (`token-label` flat) основной объём текста над якорем,
  // внизу только выносные элементы.
  return { height, top: height - fontSize * 0.3, bottom: fontSize * 0.3 };
}

function labelBoxAt(
  candidate: LabelCandidate,
  y: number,
  width: number,
): LabelBox {
  const offsets = labelOffsets(candidate);
  return {
    left: candidate.x - width / 2,
    right: candidate.x + width / 2,
    top: y - offsets.top,
    bottom: y + offsets.bottom,
  };
}

function boxesCollide(first: LabelBox, second: LabelBox): boolean {
  return (
    first.left < second.right + OCCLUSION.labelGap &&
    second.left < first.right + OCCLUSION.labelGap &&
    first.top < second.bottom &&
    second.top < first.bottom
  );
}

function boxInFrame(box: LabelBox, frame: OcclusionFrame | null): boolean {
  if (!frame) return true;
  return (
    box.left >= frame.minX - FRAME_EPSILON &&
    box.right <= frame.maxX + FRAME_EPSILON &&
    box.top >= frame.minY - FRAME_EPSILON &&
    box.bottom <= frame.maxY + FRAME_EPSILON
  );
}

/**
 * Разводка подписей по вертикали. Подписи обрабатываются по приоритету
 * (focused → токены → зоны); при коллизии подпись ищет ближайшее свободное
 * место шагом `fontSize * 1.25 + 4` сначала вниз, затем вверх, не выходя за
 * кадр. Если места нет — подпись остаётся на исходной позиции (без
 * `moved`/выноски), но её бокс всё равно занимает место, чтобы следующие
 * подписи не наезжали на неё. Возвращает результат в порядке входа.
 */
export function declutterLabels(
  candidates: readonly LabelCandidate[],
  frame: OcclusionFrame | null = null,
): LabelPlacement[] {
  const widths = candidates.map(
    (candidate) =>
      candidate.boxWidth ??
      estimateLabelWidth(
        candidate.text,
        candidate.fontSize,
        candidate.letterSpacing ?? 0,
      ),
  );
  const placementByIndex = new Map<number, LabelPlacement>();
  const placedBoxes: LabelBox[] = [];
  const order = candidates
    .map((_, index) => index)
    .sort(
      (left, right) =>
        candidates[left].priority - candidates[right].priority || left - right,
    );

  for (const index of order) {
    const candidate = candidates[index];
    const width = widths[index];
    // У подписи с матрицей шаг равен высоте её рамки: иначе сдвиг на кегль
    // оставлял бы повёрнутые боксы перекрытыми на десяток шагов.
    const step =
      candidate.boxHeight !== undefined
        ? candidate.boxHeight + OCCLUSION.labelGap
        : candidate.fontSize * OCCLUSION.labelHeightRatio +
          OCCLUSION.labelStepPad;
    const offsets = labelOffsets(candidate);
    const frameHeight = frame ? frame.maxY - frame.minY : 0;
    const maxSteps = frame
      ? Math.min(
          OCCLUSION.labelSearchSteps,
          Math.max(1, Math.floor(frameHeight / Math.max(step, 1)) + 1),
        )
      : OCCLUSION.labelSearchSteps;

    let chosenY: number | null = null;
    let moved = false;
    const tryPlace = (y: number, isMoved: boolean): boolean => {
      const box = labelBoxAt(candidate, y, width);
      if (!boxInFrame(box, frame)) return false;
      if (placedBoxes.some((placed) => boxesCollide(placed, box))) return false;
      chosenY = y;
      moved = isMoved;
      return true;
    };
    if (!tryPlace(candidate.y, false)) {
      for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex += 1) {
        if (tryPlace(candidate.y + stepIndex * step, true)) break;
        if (tryPlace(candidate.y - stepIndex * step, true)) break;
      }
    }
    const y = chosenY ?? candidate.y;
    const box = labelBoxAt(candidate, y, width);
    placedBoxes.push(box);
    const leader: LabelLeader | null = moved
      ? {
          x1: candidate.x,
          y1: candidate.y,
          x2: candidate.x,
          // Линия идёт от исходного якоря к ближнему краю сдвинутой подписи,
          // а не в середину текста.
          y2: y > candidate.y ? y - offsets.top - 1 : y + offsets.bottom + 1,
        }
      : null;
    placementByIndex.set(index, {
      key: candidate.key,
      x: candidate.x,
      y,
      moved,
      from: { x: candidate.x, y: candidate.y },
      leader,
    });
  }

  return candidates.map(
    (_, index) =>
      placementByIndex.get(index) ?? {
        key: candidates[index].key,
        x: candidates[index].x,
        y: candidates[index].y,
        moved: false,
        from: { x: candidates[index].x, y: candidates[index].y },
        leader: null,
      },
  );
}
