import { OCCLUSION, type OcclusionPoint } from './occlusion';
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

export interface LabelCandidate {
  readonly key: string;
  readonly text: string;
  /** Якорь подписи по X — по центру текста (`textAnchor="middle"`). */
  readonly x: number;
  /** Якорь по Y: середина строки или базовая линия. */
  readonly y: number;
  readonly fontSize: number;
  readonly letterSpacing?: number;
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

function labelOffsets(
  fontSize: number,
  baseline: 'middle' | 'alphabetic',
): { height: number; top: number; bottom: number } {
  const height = fontSize * OCCLUSION.labelHeightRatio;
  if (baseline === 'middle') {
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
  const offsets = labelOffsets(
    candidate.fontSize,
    candidate.baseline ?? 'middle',
  );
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
  const widths = candidates.map((candidate) =>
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
    const step =
      candidate.fontSize * OCCLUSION.labelHeightRatio + OCCLUSION.labelStepPad;
    const offsets = labelOffsets(
      candidate.fontSize,
      candidate.baseline ?? 'middle',
    );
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
