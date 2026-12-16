import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  canBoolean,
  makeRect,
  mergePrimitives,
  subtractPrimitives,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * D42: результат Merge/Subtract хранит внутренние кольца в `holes`, поэтому
 * входные отверстия тоже обязаны участвовать в операции. Раньше в
 * `polygon-clipping` уходило только внешнее кольцо, и дырка молча
 * заливалась. Стиль (пунктир и его шаг) переносится с верхней фигуры.
 */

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

/** Квадрат 2…10 с дыркой 4…8: площадь кольца 64 − 16 = 48. */
function ringWithHole(): SceneShapePrimitive {
  return {
    id: 'sp_AAAAAAAAAA',
    kind: 'polygon',
    role: 'floor',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 10, y: 2 },
      { x: 10, y: 10 },
      { x: 2, y: 10 },
    ],
    holes: [
      [
        { x: 4, y: 4 },
        { x: 8, y: 4 },
        { x: 8, y: 8 },
        { x: 4, y: 8 },
      ],
    ],
  };
}

describe('булевы операции сохраняют входные дырки', () => {
  it('вычитание из полигона с дыркой не заливает её', () => {
    const base = ringWithHole();
    const clip = rect(8, 8, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), clip);
    const result = subtractPrimitives(source, [base.id, clip.id])!;
    expect(result.primitives).toHaveLength(1);
    const shape = result.primitives[0];
    expect(shape.kind).toBe('polygon');
    if (shape.kind !== 'polygon') return;
    expect(shape.holes?.length).toBeGreaterThanOrEqual(1);
    // Без входной дырки площадь была бы 64 − 4 = 60, с дыркой — 64 − 16 − 4.
    expect(shapeArea(shape)).toBeCloseTo(44, 4);
  });

  it('объединение полигона с дыркой и отдельной фигуры сохраняет дырку', () => {
    const base = ringWithHole();
    const extra = rect(12, 1, 2, 2, 'water');
    const source = addPrimitive(addPrimitive(scene(), base), extra);
    const result = mergePrimitives(source, [base.id, extra.id])!;
    expect(result.primitives).toHaveLength(2);
    const withHole = result.primitives.find(
      (primitive) => primitive.kind === 'polygon' && primitive.holes?.length,
    );
    expect(withHole).toBeDefined();
    const total = result.primitives.reduce(
      (sum, primitive) => sum + shapeArea(primitive),
      0,
    );
    // Кольцо 48 + отдельный квадрат 4; без дырки было бы 68.
    expect(total).toBeCloseTo(52, 4);
  });

  it('canBoolean считает полигон с дыркой замкнутой фигурой', () => {
    const base = ringWithHole();
    const clip = rect(12, 1, 2, 2);
    const source = addPrimitive(addPrimitive(scene(), base), clip);
    expect(canBoolean(source, [base.id, clip.id])).toBe(true);
  });
});

describe('булевы операции переносят стиль верхней фигуры', () => {
  it('сохраняет пунктир и его шаг у результата', () => {
    const base = rect(1, 1, 4, 4);
    const top = {
      ...rect(3, 3, 4, 4, 'wall'),
      dash: true,
      dashSpacing: 3.5,
      opacity: 0.6,
    };
    const source = addPrimitive(addPrimitive(scene(), base), top);
    const merged = mergePrimitives(source, [base.id, top.id])!;
    expect(merged.primitives[0]).toMatchObject({
      kind: 'polygon',
      role: 'wall',
      opacity: 0.6,
      dash: true,
      dashSpacing: 3.5,
    });

    const subtracted = subtractPrimitives(source, [base.id, top.id])!;
    expect(subtracted.primitives[0]).toMatchObject({
      dash: true,
      dashSpacing: 3.5,
    });
  });
});
