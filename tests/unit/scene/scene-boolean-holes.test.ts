import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  canBoolean,
  mergePrimitives,
  subtractPrimitives,
} from '@/lib/scene';

import {
  polygonShapeArea,
  rect,
  ringWithHole,
} from '@tests/support/curve-ops-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';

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
    expect(polygonShapeArea(shape)).toBeCloseTo(44, 4);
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
      (sum, primitive) => sum + polygonShapeArea(primitive),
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
