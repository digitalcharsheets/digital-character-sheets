import {
  primitiveBounds,
  type ResizeCorner,
  type ScenePoint,
  type ScenePrimitive,
} from '@/lib/scene';

/**
 * Угловые ручки масштаба выбранного объекта. Вынесены из `scene-canvas`,
 * чтобы канвас оставался в бюджете строк: это чистая геометрия без DOM.
 */

/**
 * Ровно одна выбранная фигура rect/ellipse/label; иначе ручек нет. Кривую
 * (`path`), дугу (`arc`) и участника группы не масштабируем ручками: у
 * кривых нет прямоугольной рамки (аффинный transform — в v8), у участника
 * группы ручки меняли бы геометрию только одного участника, а группа
 * должна двигаться целиком.
 */
export function singleResizablePrimitive(
  selectedPrimitives: readonly ScenePrimitive[],
): ScenePrimitive | null {
  if (selectedPrimitives.length !== 1) return null;
  const primitive = selectedPrimitives[0];
  if (
    primitive.groupId !== undefined ||
    primitive.kind === 'path' ||
    primitive.kind === 'arc'
  ) {
    return null;
  }
  return primitive.kind === 'rect' ||
    primitive.kind === 'ellipse' ||
    primitive.kind === 'label'
    ? primitive
    : null;
}

/** Точки ручек в клетках сцены; `null` — у примитива нет рамки масштаба. */
export function resizeHandlesFor(
  primitive: ScenePrimitive | null,
): Record<ResizeCorner, ScenePoint> | null {
  if (!primitive) return null;
  const bounds = primitiveBounds(primitive);
  return {
    nw: { x: bounds.x, y: bounds.y },
    ne: { x: bounds.x + bounds.w, y: bounds.y },
    se: { x: bounds.x + bounds.w, y: bounds.y + bounds.h },
    sw: { x: bounds.x, y: bounds.y + bounds.h },
  };
}

/** Ручки в порядке отрисовки; пустой массив — ручек нет. */
export function handlePointList(
  handles: Record<ResizeCorner, ScenePoint> | null,
): ScenePoint[] {
  return handles
    ? (Object.keys(handles) as ResizeCorner[]).map((corner) => handles[corner])
    : [];
}
