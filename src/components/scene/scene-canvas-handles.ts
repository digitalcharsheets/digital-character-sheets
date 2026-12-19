import type {
  SceneTool,
  TransformHandle,
} from '@/components/scene/scene-editor-types';
import {
  describeVertexHandles,
  transformFrame,
  transformTarget,
  type ResizeCorner,
  type ScenePoint,
  type SceneRecord,
  type SceneSelection,
  type TransformFrame,
  type TransformTarget,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CANVAS HANDLES ───────────────────────────────────────
 * Рамка и ручки трансформации: чистая геометрия без DOM. Рамку и pivot
 * считает ядро (`transformFrame`/`transformTarget`), здесь только попадание
 * указателя в ручку и сборка состояния оверлея для канваса.
 *
 * Ручки есть только в инструменте «Выбор» и только у одиночной фигуры вне
 * группы либо у полной группы: одиночный участник группы, множественное и
 * смешанное выделение остаются без ручек (move для них работает как раньше).
 */

/**
 * Допуск попадания в ручку в клетках сцены. Мышь бьёт точно, палец — шире,
 * поэтому тач получает увеличенную зону: иначе ручка 0.22 клетки на планшете
 * почти не нажимается.
 */
const HANDLE_TOLERANCE = 0.45;
const TOUCH_HANDLE_TOLERANCE = 0.6;

/** Углы рамки в порядке обхода по часовой стрелке от `nw`. */
export const TRANSFORM_CORNERS: readonly ResizeCorner[] = [
  'nw',
  'ne',
  'se',
  'sw',
];

/** Допуск по типу указателя: touch/pen — увеличенная зона нажатия. */
export function handleToleranceFor(pointerType?: string): number {
  return pointerType === 'touch' || pointerType === 'pen'
    ? TOUCH_HANDLE_TOLERANCE
    : HANDLE_TOLERANCE;
}

function distance(left: ScenePoint, right: ScenePoint): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}

/**
 * Какая ручка под точкой. Поворот проверяется раньше углов: его круг висит
 * над верхней стороной рамки и не должен проигрывать ближнему углу.
 */
export function hitTransformHandle(
  frame: TransformFrame,
  point: ScenePoint,
  tolerance = HANDLE_TOLERANCE,
): TransformHandle | null {
  if (distance(point, frame.rotateHandle) <= tolerance) return 'rotate';
  for (const corner of TRANSFORM_CORNERS) {
    if (distance(point, frame.corners[corner]) <= tolerance) return corner;
  }
  return null;
}

/** Углы для рендера: угол и его мировая точка. */
export function resizeHandleList(
  frame: TransformFrame,
): { corner: ResizeCorner; point: ScenePoint }[] {
  return TRANSFORM_CORNERS.map((corner) => ({
    corner,
    point: frame.corners[corner],
  }));
}

export interface TransformOverlayState {
  target: TransformTarget;
  frame: TransformFrame;
  /** id примитивов цели: их `primitive-selection` заменяет оверлей. */
  ids: string[];
}

/**
 * Состояние оверлея трансформации для канваса либо `null`, если ручек быть
 * не должно: инструмент не «Выбор», read-only/run, токен, смешанное или
 * множественное выделение, одиночный участник группы, а также одиночный
 * `polygon`/`polyline`/`path`/`arc` — у них ручки вершин вместо рамки
 * (числовой поворот/масштаб/наклон остаётся в инспекторе, перенос — телом).
 * Цель и рамка считаются из переданной сцены, поэтому во время жеста оверлей
 * идёт за превью, а на старте жеста — от исходной сцены.
 */
export function transformOverlayFor(
  scene: SceneRecord,
  selection: SceneSelection,
  options: { tool: SceneTool; readOnly?: boolean; runMode?: boolean },
): TransformOverlayState | null {
  if (options.readOnly || options.runMode || options.tool !== 'select') {
    return null;
  }
  const target = transformTarget(scene, selection);
  if (!target) return null;
  if (
    target.kind === 'single' &&
    describeVertexHandles(target.primitive).editable
  ) {
    return null;
  }
  return {
    target,
    frame: transformFrame(target),
    ids:
      target.kind === 'single'
        ? [target.primitive.id]
        : target.primitives.map((primitive) => primitive.id),
  };
}
