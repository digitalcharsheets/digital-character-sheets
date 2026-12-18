import type {
  TransformDrag,
  TransformHandle,
} from '@/components/scene/scene-editor-types';
import { sameSceneContent } from '@/components/scene/scene-token-drag';
import {
  resizeTarget,
  rotateTarget,
  rotationAngleForDrag,
  type ScenePoint,
  type SceneRecord,
  type TransformFrame,
  type TransformTarget,
} from '@/lib/scene';

export type { TransformDrag, TransformFrame, TransformHandle, TransformTarget };

/**
 * ─── LANDMARK: SCENE CANVAS TRANSFORM ─────────────────────────────────────
 * Жесты поворота и масштаба без DOM: канвас только переводит указатель в
 * мировые клетки и отдаёт сюда точку, а математика остаётся в
 * `ops/transform.ts`. Кандидат всегда считается от сцены на начало жеста:
 * так поворот на 360° возвращает исходную матрицу, а не накапливает
 * погрешность по кадрам.
 *
 * `current` — последний принятый кандидат. Если ход ушёл за границу холста
 * или пределы матрицы, ядро возвращает исходную сцену; жест при этом
 * останавливается на последнем допустимом состоянии, а не откатывается к
 * старту. Возврат указателя к началу жеста, наоборот, сбрасывает `current`
 * и показывает исходную сцену.
 */

/** Шаг поворота по Shift, градусы. */
const ROTATE_SNAP_STEP = 15;

/**
 * Порог «нулевого» хода: ядро не меняет матрицу при |угол| < 1e-6, а
 * возврат указателя в точку нажатия в пределах этого порога означает откат
 * жеста, а не остановку у границы.
 */
const START_EPSILON = 1e-6;

export interface TransformPreviewOptions {
  /** Shift: поворот — шаг 15°, масштаб — равномерный. */
  shift?: boolean;
  /** Разрешить снап 15° по Shift (по умолчанию да); false — свободный угол. */
  snap?: boolean;
}

export interface TransformPreviewResult {
  /** Сцена для превью: кандидат, последний валидный или исходная при откате. */
  preview: SceneRecord;
  /** Дельта угла для индикатора (только поворот). */
  angle?: number;
  /** Применённый шаг снапа (15°), иначе `undefined`. */
  snapDegrees?: number;
  /** Кандидат принят и изменил сцену — можно обновить `drag.current`. */
  accepted: boolean;
  /** Жест вернулся к исходной сцене — `drag.current` сбрасывается. */
  reset: boolean;
}

/**
 * Начать жест трансформации от ручки `handle`: `rotate` или угол рамки.
 * Сцена, цель и рамка фиксируются на старте, чтобы pivot и локальные оси не
 * «плыли» вместе с превью.
 */
export function beginTransformDrag(
  scene: SceneRecord,
  target: TransformTarget,
  frame: TransformFrame,
  point: ScenePoint,
  handle: TransformHandle,
): TransformDrag {
  const base = {
    preview: scene,
    target,
    frame,
    start: point,
    current: null,
  };
  return handle === 'rotate'
    ? { kind: 'rotate', ...base }
    : { kind: 'resize', ...base, corner: handle };
}

/**
 * Следующий кадр жеста по текущей мировой точке указателя. Для масштаба
 * точка ручки ведётся относительно её стартового положения: нажатие рядом с
 * углом (в пределах допуска) не даёт фигуре прыжка, а `resizeTarget` получает
 * ровно ту мировую точку, куда пользователь увёл угол.
 */
export function nextTransformPreview(
  drag: TransformDrag,
  point: ScenePoint,
  options: TransformPreviewOptions = {},
): TransformPreviewResult {
  const shift = options.shift === true;
  if (drag.kind === 'rotate') {
    const snap15 = shift && options.snap !== false;
    const angle = rotationAngleForDrag(
      drag.frame.center,
      drag.start,
      point,
      snap15,
    );
    const candidate = rotateTarget(drag.preview, drag.target, angle);
    const snapDegrees = snap15 ? ROTATE_SNAP_STEP : undefined;
    if (candidate !== drag.preview) {
      return {
        preview: candidate,
        angle,
        snapDegrees,
        accepted: true,
        reset: false,
      };
    }
    if (Math.abs(angle) < START_EPSILON) {
      return {
        preview: drag.preview,
        angle: 0,
        snapDegrees,
        accepted: false,
        reset: true,
      };
    }
    // Угол ненулевой, но ядро вернуло исходную сцену — ход за пределами
    // холста/матрицы: остаёмся на последнем допустимом кадре.
    return {
      preview: drag.current ?? drag.preview,
      angle: drag.angle,
      snapDegrees,
      accepted: false,
      reset: false,
    };
  }

  const corner = drag.frame.corners[drag.corner];
  const worldPoint: ScenePoint = {
    x: corner.x + (point.x - drag.start.x),
    y: corner.y + (point.y - drag.start.y),
  };
  const candidate = resizeTarget(
    drag.preview,
    drag.target,
    drag.corner,
    worldPoint,
    { uniform: shift },
  );
  if (candidate !== drag.preview) {
    return { preview: candidate, accepted: true, reset: false };
  }
  const atStart =
    Math.hypot(point.x - drag.start.x, point.y - drag.start.y) <= START_EPSILON;
  if (atStart) {
    return { preview: drag.preview, accepted: false, reset: true };
  }
  return {
    preview: drag.current ?? drag.preview,
    accepted: false,
    reset: false,
  };
}

/** Новое состояние drag-а после кадра: `current`/`angle` из результата. */
export function advanceTransformDrag(
  drag: TransformDrag,
  result: TransformPreviewResult,
): TransformDrag {
  const next = {
    current: result.accepted
      ? result.preview
      : result.reset
        ? null
        : drag.current,
    angle: result.angle ?? drag.angle,
  };
  return drag.kind === 'rotate'
    ? { ...drag, ...next, kind: 'rotate' }
    : { ...drag, ...next, kind: 'resize' };
}

/** Жест трансформации, а не выбор/перетаскивание/рамка. */
export function isTransformDrag(
  drag: { kind: string } | null | undefined,
): drag is TransformDrag {
  return (
    drag !== null &&
    drag !== undefined &&
    (drag.kind === 'rotate' || drag.kind === 'resize')
  );
}

/** Сцена жеста реально отличается от исходной (сравнение по содержимому). */
function isTransformDragChanged(
  drag: TransformDrag,
  preview: SceneRecord | null,
): boolean {
  return preview !== null && !sameSceneContent(drag.preview, preview);
}

/**
 * Итог жеста для `onChange`: последний кадр, если сцена изменилась, иначе
 * `null` (клик по ручке без сдвига не должен добавлять шаг undo).
 */
export function finishTransformDrag(
  drag: TransformDrag,
  preview: SceneRecord | null,
): SceneRecord | null {
  return isTransformDragChanged(drag, preview) ? preview : null;
}
