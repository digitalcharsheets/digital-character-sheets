import { describe, expect, it } from 'vitest';

import {
  canBoolean,
  mergePrimitives,
  subtractPrimitives,
} from '@/lib/parties/scene-boolean';
import {
  addPrimitive,
  makeEllipse,
  makePolygon,
  makeRect,
} from '@/lib/parties/scene-edit';
import type {
  ScenePrimitive,
  SceneShapePrimitive,
} from '@/lib/parties/scene-types';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

function ringArea(points: { x: number; y: number }[]): number {
  let sum = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    sum += current.x * next.y - next.x * current.y;
  }
  return Math.abs(sum) / 2;
}

function shapeArea(primitive: ScenePrimitive): number {
  if (primitive.kind !== 'polygon') throw new Error('expected polygon');
  const holes = primitive.holes ?? [];
  return (
    ringArea(primitive.points) -
    holes.reduce((sum, ring) => sum + ringArea(ring), 0)
  );
}

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  role: 'floor' | 'wall' | 'water' = 'floor',
): SceneShapePrimitive {
  return makeRect(GRID, { x, y }, { x: x + w, y: y + h }, role)!;
}

describe('булевы операции над сценой', () => {
  it('объединяет перекрывающиеся прямоугольники в один полигон', () => {
    const first = rect(2, 2, 2, 2);
    const second = { ...rect(3, 3, 2, 2, 'wall'), opacity: 0.5 };
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const merged = mergePrimitives(source, [first.id, second.id]);
    expect(merged).not.toBeNull();
    expect(merged!.primitives).toHaveLength(1);
    const result = merged!.primitives[0];
    expect(result.kind).toBe('polygon');
    expect(shapeArea(result)).toBeCloseTo(7, 5);
    // Стиль берётся с верхней выбранной фигуры.
    expect(result).toMatchObject({ role: 'wall', opacity: 0.5 });
  });

  it('сливает соседние прямоугольники без перекрытия', () => {
    const first = rect(1, 1, 2, 2);
    const second = rect(3, 1, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), first), second);
    const merged = mergePrimitives(source, [first.id, second.id])!;
    expect(merged.primitives).toHaveLength(1);
    expect(shapeArea(merged.primitives[0])).toBeCloseTo(8, 5);
  });

  it('вычитает внутренний прямоугольник дыркой', () => {
    const base = rect(1, 1, 4, 4);
    const clip = rect(2, 2, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), clip);
    const result = subtractPrimitives(source, [base.id, clip.id])!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape.kind).toBe('polygon');
    if (shape.kind !== 'polygon') return;
    expect(shape.holes).toHaveLength(1);
    expect(shapeArea(shape)).toBeCloseTo(12, 5);

    // Попадание в дырку не выбирает фигуру: это «вырезанная» область.
    expect(shape.holes?.[0].length).toBeGreaterThanOrEqual(3);
  });

  it('вычитание без пересечения оставляет базу, полное — удаляет фигуры', () => {
    const base = rect(1, 1, 3, 3);
    const far = rect(10, 10, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), far);
    const untouched = subtractPrimitives(source, [base.id, far.id])!;
    expect(shapeArea(untouched.primitives[0])).toBeCloseTo(9, 5);

    const cover = rect(1, 1, 3, 3);
    const covered = addPrimitive(addPrimitive(scene(), base), cover);
    const empty = subtractPrimitives(covered, [base.id, cover.id])!;
    expect(empty.primitives).toHaveLength(0);
  });

  it('объединяет эллипс с прямоугольником, укладываясь в лимит точек', () => {
    const ellipse = makeEllipse(GRID, { x: 4, y: 4 }, { x: 8, y: 8 }, 'water')!;
    const square = rect(6, 6, 3, 3);
    const source = addPrimitive(addPrimitive(scene(), ellipse), square);
    const merged = mergePrimitives(source, [ellipse.id, square.id])!;
    expect(merged.primitives).toHaveLength(1);
    const shape = merged.primitives[0];
    if (shape.kind !== 'polygon') throw new Error('expected polygon');
    expect(shape.points.length).toBeLessThanOrEqual(64);
    expect(shapeArea(shape)).toBeGreaterThan(12);
    for (const point of shape.points) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(GRID.cols);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(GRID.rows);
    }
  });

  it('сохраняет остальные фигуры и z-order', () => {
    const bottom = rect(1, 1, 2, 2);
    const unrelated = rect(12, 1, 2, 2, 'water');
    const top = rect(2, 2, 2, 2);
    let source = addPrimitive(scene(), bottom);
    source = addPrimitive(source, unrelated);
    source = addPrimitive(source, top);
    const merged = mergePrimitives(source, [bottom.id, top.id])!;
    expect(merged.primitives).toHaveLength(2);
    expect(merged.primitives[0]).toMatchObject({ role: 'water' });
    expect(merged.primitives[1].kind).toBe('polygon');
  });

  it('не выполняет операции над линиями и при нехватке фигур', () => {
    const line = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: 3 },
      ],
      'wall',
    );
    const source = addPrimitive(scene(), line);
    expect(canBoolean(source, [line.id])).toBe(false);
    expect(mergePrimitives(source, [line.id])).toBeNull();

    const single = rect(1, 1, 2, 2);
    const oneShape = addPrimitive(scene(), single);
    expect(canBoolean(oneShape, [single.id])).toBe(false);

    const polyline = {
      ...line,
      id: 'sp_AAAAAAAAAA',
      kind: 'polyline' as const,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 3 },
      ],
    };
    const other = rect(4, 4, 2, 2);
    const mixed = addPrimitive(addPrimitive(scene(), polyline), other);
    expect(canBoolean(mixed, [polyline.id, other.id])).toBe(false);
    expect(mergePrimitives(mixed, [polyline.id, other.id])).toBeNull();
  });
});
