import {
  LABEL_EDGE_PAD,
  layoutLabels,
  type LabelCandidate,
  type LabelFrame,
  type LabelPlacement,
} from './label-layout';
import { type OcclusionPoint } from './occlusion';
import { SCENE_CELL_PX } from './palette';
import { estimateLabelWidth } from './render-model';

/**
 * ─── LANDMARK: SCENE LABEL DECLUTTER ──────────────────────────────────────
 * Прижатие подписей к краям кадра и обёртка прежнего API разводки.
 * Сама раскладка (перенос, кегль диорамы, усечение, приоритеты, 2D-разводка,
 * выноски) живёт в `label-layout.ts`; здесь — только геометрия прижатия
 * flat-подписей (ширина/высота кадра, мировой AABB подписи с матрицей) и
 * `declutterLabels` как совместимая обёртка над `layoutLabels`.
 *
 * Модуль чистый: без React/DOM и без импорта `diorama.ts`, чтобы не было
 * цикла с раскладкой диорамы.
 */

/** Границы кадра: прежний публичный тип, совместимый с `LabelFrame`. */
export type OcclusionFrame = LabelFrame;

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

/**
 * Прижимает центр подписи по X внутрь карты: длинное имя у левого/правого
 * края иначе обрезается viewBox'ом. Если текст шире самой карты, центрируем
 * его — перенос/усечение делает `label-layout`, а прижатие лишь выбирает
 * стартовую позицию для базовой строки.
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

/**
 * Совместимая обёртка прежнего вертикального деклойтера: кандидаты
 * раскладываются общим `layoutLabels` (перенос не более 2 строк, приоритеты,
 * вертикальные и 2D-сдвиги, выноски). Для коротких подписей поведение
 * прежнее: шаг `fontSize * 1.25 + 4`, сначала вниз, затем вверх.
 */
export function declutterLabels(
  candidates: readonly LabelCandidate[],
  frame: OcclusionFrame | null = null,
): LabelPlacement[] {
  return layoutLabels(
    candidates.map((candidate) => ({
      key: candidate.key,
      text: candidate.text,
      kind: 'zone' as const,
      priority: candidate.priority,
      x: candidate.x,
      y: candidate.y,
      fontSize: candidate.fontSize,
      ...(candidate.letterSpacing === undefined
        ? {}
        : { letterSpacing: candidate.letterSpacing }),
      ...(candidate.baseline === undefined
        ? {}
        : { baseline: candidate.baseline }),
      ...(candidate.boxWidth === undefined
        ? {}
        : { boxWidth: candidate.boxWidth }),
      ...(candidate.boxHeight === undefined
        ? {}
        : { boxHeight: candidate.boxHeight }),
    })),
    { mode: 'flat', frame },
  );
}
